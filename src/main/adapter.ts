// Figma-адаптер (main): СТРУКТУРНАЯ детекция цели по анатомии (desktop ИЛИ
// mobile), сбор анатомии (полоски + слой-изображение + фон), чтение/запись
// gradientStops/SOLID в формат ядра.
//
// Детекция (структурная, без имени/key самой ноды):
//   - каждая выделенная нода ЛЮБОГО типа (INSTANCE, FRAME-после-detach и т.п.)
//     детектируется отдельно (detectSelection → detectNode), внутрь не ищем;
//   - detectNode пробует ДЕСКТОПНУЮ анатомию (collectAnatomyDesktop), при
//     неуспехе — МОБИЛЬНУЮ (collectAnatomyMobile). Тип определяется НАЛИЧИЕМ
//     анатомии, тегируется `kind: 'desktop' | 'mobile'`.
//   - DESKTOP: слой «Branding foreground» с ровно 11 прямыми детьми-полосками
//     `_z1…_z11` (видимый GRADIENT_* fill, упорядочены по `_z<N>`) + «Image
//     content» (IMAGE fill, imageHash !== null) + опц. фон-градиент корня.
//   - MOBILE: контейнер «Branding»/«Branding foreground» → группа «BG» → gradient-fill
//     ноды (ровно 6, по порядку детей; маски диммеров вне «BG», исключаются) +
//     «Image content» (тот же) + SOLID-фон-таргеты (корень + «Branding» + ребёнок
//     «Color» ВСЕХ диммер-контейнеров поддерева — структурно по детям «Mask»+«Color»,
//     обычно 3: 1 под «Image», 2 в «Branding»).
//   - имя/key самой ноды и её мастер-компонента НЕ участвуют в матчинге.
//   - Провал ОБЕИХ веток → обобщённая reason «не похоже ни на desktop-, ни на
//     mobile-обложку». noImage пробрасывается из той ветки, что нашла изображение.
//   - Детекция СИНХРОННАЯ: без await.
//
// Модель стопа ядра (src/core/harmonies/_rotational.ts): Stop = { position, rgb 0..255, a }.
// Figma ColorStop.color = { r,g,b,a } в 0..1 → конвертируем ×255 при чтении, ÷255 при записи.

import type { StripeEntry, Stop } from '../core/harmonies/index.js';

/** Цвет SOLID-заливки Figma: каналы 0..1. */
export interface SolidColor {
    r: number;
    g: number;
    b: number;
}

// Анкеры (значение-в-значение). Имена ВНУТРИ ноды — стабильны.
const BRANDING_FG_NAME = 'Branding foreground'; // десктоп
const IMAGE_CONTENT_NAME = 'Image content'; // оба kind (источник палитры)
const EXPECTED_STRIPES = 11; // десктоп

// Мобильные анкеры (анатомия инстанса `4287:2440`). Имена ВНУТРИ ноды — стабильны.
const MOBILE_BRANDING_NAMES = ['Branding', 'Branding foreground']; // устойчивый детект контейнера
const MOBILE_BG_NAME = 'BG'; // группа с ровно 6 перекрашиваемыми градиентами (стопы)
// Диммер детектится СТРУКТУРНО (не по имени): контейнер с прямыми детьми «Mask»
// И «Color». Имена самих диммеров разошлись мастер↔инстанс (`Mask group`,
// `Dimmer`, `Dimmer`) — поиск по имени пропускал бы диммер над фото. Таргет
// перекраски — ребёнок «Color» (SOLID).
const MOBILE_DIMMER_MASK_NAME = 'Mask'; // прямой ребёнок диммера (альфа-фейд, НЕ таргет)
const MOBILE_DIMMER_COLOR_NAME = 'Color'; // прямой ребёнок диммера (SOLID — таргет перекраски)
const EXPECTED_LINES = 6; // мобильные стопы-градиенты в «BG»

// Человекочитаемая подсказка-якорь в текстах отказа (НЕ участвует в матчинге).
// Дословно совпадает с COMPONENT_LABEL в src/ui/ui.ts — UI подменяет этот токен
// на ссылку на компоненты Granit UI (desktop + mobile на одной странице).
const TARGET_HINT = 'обложку Ticketland (desktop или mobile)';

// Любая нода с читаемым массивом детей (корень для обхода анатомии).
type ContainerNode = SceneNode & ChildrenMixin;

// ── Результаты с явной причиной отказа (текст для UI-панели + ранний выход) ────

/**
 * Таргет перекраски фона: нода + индекс её fill (GRADIENT_* у десктопного фона
 * корня, SOLID у мобильных зон). Заполняется только под guard'ом
 * hasReadableFills, поэтому тип сужен до SceneNode & GeometryMixin.
 */
export interface FillTarget {
    node: SceneNode & GeometryMixin;
    fillIndex: number;
}

/**
 * План перекраски фона: либо один градиент (десктоп), либо список SOLID-таргетов
 * (мобайл). Десктоп-градиент опционален (может отсутствовать) — отражаем как
 * пустой/отсутствующий target. Мобайл — best-effort список (может быть пустым).
 */
export type BackgroundPlan =
    | { kind: 'gradient'; target: FillTarget }
    | { kind: 'solid'; targets: FillTarget[] };

export type AnatomyResult =
    | {
          ok: true;
          kind: 'desktop' | 'mobile';
          stripes: StripeNode[];
          imageNode: SceneNode & GeometryMixin;
          background?: BackgroundPlan;
      }
    // recognized: анатомия опознана, но не поддерживается — причина конкретная,
    // detectNode не подменяет её обобщённой.
    | { ok: false; reason: string; noImage?: boolean; recognized?: boolean };

export type DetectResult =
    | { ok: true; target: ContainerNode; anatomy: Extract<AnatomyResult, { ok: true }> }
    | { ok: false; reason: string; noImage?: boolean };

/** Полоска: нода + индекс её градиентного fill + порядковый z-index. */
export interface StripeNode {
    node: SceneNode & GeometryMixin;
    fillIndex: number; // индекс первого GRADIENT_* fill в node.fills
    zIndex: number; // десктоп: 0..10 (из `_z<N>`); мобайл: 0..5 (порядок детей)
}

// ── Структурная детекция цели ─────────────────────────────────────────────────

export type DetectedCover = Extract<DetectResult, { ok: true }>;

/** Пропущенные ноды выделения по категориям. */
export interface SkippedCounts {
    notCover: number;
    noImage: number;
}

export type SelectionResult =
    | { ok: true; covers: DetectedCover[]; skipped: SkippedCounts }
    | { ok: false; reason: string; noImage?: boolean };

/**
 * Детекция выделения: каждая выделенная нода, которая сама является обложкой,
 * — цель. Внутрь выделенных секций/фреймов за обложками не заходим. Одна
 * выделенная нода — отказ с её конкретной причиной (как при одиночной обложке);
 * при нескольких не-обложки и обложки без изображения пропускаются и считаются.
 * Синхронно.
 */
export function detectSelection(sel: readonly SceneNode[]): SelectionResult {
    if (sel.length === 0) {
        return {
            ok: false,
            reason: `Ничего не выделено. Выделите ${TARGET_HINT}`,
        };
    }
    if (sel.length === 1) {
        const det = detectNode(sel[0]);
        return det.ok ? { ok: true, covers: [det], skipped: { notCover: 0, noImage: 0 } } : det;
    }

    const covers: DetectedCover[] = [];
    const skipped: SkippedCounts = { notCover: 0, noImage: 0 };
    for (const node of sel) {
        const det = detectNode(node);
        if (det.ok) covers.push(det);
        else if (det.noImage) skipped.noImage++;
        else skipped.notCover++;
    }
    if (covers.length === 0) {
        return {
            ok: false,
            reason: `Среди выделенных нод нет обложек с изображением (${formatSkipped(skipped)}). Выделите ${TARGET_HINT}`,
        };
    }
    return { ok: true, covers, skipped };
}

/** «пропущено 3: не обложки» / «пропущено 5: не обложки — 3, без изображения — 2»; пусто, если пропусков нет. */
export function formatSkipped(s: SkippedCounts): string {
    const total = s.notCover + s.noImage;
    if (total === 0) return '';
    if (s.noImage === 0) return `пропущено ${total}: не обложки`;
    if (s.notCover === 0) return `пропущено ${total}: без изображения`;
    return `пропущено ${total}: не обложки — ${s.notCover}, без изображения — ${s.noImage}`;
}

/**
 * Детекция одной ноды ЛЮБОГО типа, внутри которой есть искомая анатомия.
 * Пробуем desktop → mobile. Тип ноды (INSTANCE/FRAME/…) НЕ проверяется.
 * Имя/key самой ноды и мастер-компонента в детекции не участвуют. Синхронно.
 */
export function detectNode(node: SceneNode): DetectResult {
    if (!('children' in node)) {
        return {
            ok: false,
            reason: `Выделена нода типа ${node.type} без вложенных слоёв. Выделите ${TARGET_HINT}`,
        };
    }

    // Цель определяется НАЛИЧИЕМ анатомии, а не типом/именем ноды.
    // Пробуем десктоп, затем мобайл.
    const desktop = collectAnatomyDesktop(node);
    if (desktop.ok) {
        return { ok: true, target: node, anatomy: desktop };
    }
    // Десктоп нашёл изображение, но без картинки (No image) → это валидная
    // desktop-обложка в состоянии NO_IMAGE; не маскируем её мобильной попыткой.
    if (desktop.noImage) {
        return { ok: false, reason: desktop.reason, noImage: true };
    }
    if (desktop.recognized) {
        return { ok: false, reason: desktop.reason };
    }

    const mobile = collectAnatomyMobile(node);
    if (mobile.ok) {
        return { ok: true, target: node, anatomy: mobile };
    }
    if (mobile.noImage) {
        return { ok: false, reason: mobile.reason, noImage: true };
    }
    if (mobile.recognized) {
        return { ok: false, reason: mobile.reason };
    }

    // Обе ветки не сошлись по структуре — обобщённая причина.
    return {
        ok: false,
        reason: `Объект не похож на ${TARGET_HINT}. Проверьте, что выделена обложка с нужной анатомией`,
    };
}

// ── Сбор анатомии ──────────────────────────────────────────────────────────────

/** Нода с читаемым массивом fills (не figma.mixed). */
function hasReadableFills(node: SceneNode): node is SceneNode & GeometryMixin & { fills: readonly Paint[] } {
    return 'fills' in node && Array.isArray((node as GeometryMixin).fills);
}

/** Индекс первого видимого GRADIENT_* fill, либо -1. */
function firstGradientFillIndex(fills: readonly Paint[]): number {
    for (let i = 0; i < fills.length; i++) {
        const p = fills[i];
        if (p.type.startsWith('GRADIENT_') && p.visible !== false) return i;
    }
    return -1;
}

/** Рекурсивный поиск первой ноды по имени (в поддереве, включая корень). */
function findByName(root: SceneNode, name: string): SceneNode | null {
    if (root.name === name) return root;
    if ('children' in root) {
        for (const child of root.children) {
            const found = findByName(child, name);
            if (found) return found;
        }
    }
    return null;
}

/** Первый прямой ребёнок ноды с данным именем, либо null. */
function directChildByName(node: SceneNode, name: string): SceneNode | null {
    if (!('children' in node)) return null;
    for (const child of node.children) {
        if (child.name === name) return child;
    }
    return null;
}

/**
 * Диммер-контейнеры поддерева — СТРУКТУРНО (без имени самого диммера): контейнер,
 * среди прямых детей которого есть нода «Mask» И нода «Color». Имена диммеров
 * разошлись мастер↔инстанс (`Mask group`, `Dimmer`, `Dimmer`), поэтому набор имён
 * ненадёжен — детектим по анатомии. Делегирует нативному `findAll` (обходит только
 * потомков; корень-обложка диммером не бывает).
 */
export function findDimmerContainers(root: ContainerNode): SceneNode[] {
    return root.findAll(
        (n) =>
            'children' in n &&
            directChildByName(n, MOBILE_DIMMER_MASK_NAME) !== null &&
            directChildByName(n, MOBILE_DIMMER_COLOR_NAME) !== null,
    );
}

/**
 * Ядро гармоний умеет только 2- и 3-стоповые градиенты. Возвращает причину отказа
 * для первой полоски с другим числом стопов, либо null.
 */
function stopCountError(stripes: StripeNode[]): string | null {
    for (const stripe of stripes) {
        const count = ((stripe.node.fills as readonly Paint[])[stripe.fillIndex] as GradientPaint).gradientStops.length;
        if (count !== 2 && count !== 3) {
            return `У полоски «${stripe.node.name}» ${count} стопов градиента, поддерживаются только 2 или 3. Структура обложки не та`;
        }
    }
    return null;
}

/** Парсит z-индекс из имени вида "279_scale_z1" → 0 (z1→0 … z11→10). null если нет. */
function parseZIndex(name: string): number | null {
    const m = /_z(\d+)\b/.exec(name);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    if (!Number.isFinite(n) || n < 1) return null;
    return n - 1;
}

/**
 * Индекс первого видимого SOLID fill, либо -1.
 */
function firstSolidFillIndex(fills: readonly Paint[]): number {
    for (let i = 0; i < fills.length; i++) {
        const p = fills[i];
        if (p.type === 'SOLID' && p.visible !== false) return i;
    }
    return -1;
}

/**
 * Слой-источник палитры: первый «Image content» без видимого LAYER_BLUR. В fallback-
 * варианте десктопа первым идёт размытая подложка того же фото — её блюр усредняет
 * цвета, и палитра расходится с обычным вариантом. Если размыты все — первый по имени.
 */
export function findImageContent(root: SceneNode): SceneNode | null {
    const all: SceneNode[] = [];
    const visit = (n: SceneNode) => {
        if (n.name === IMAGE_CONTENT_NAME) all.push(n);
        if ('children' in n) n.children.forEach(visit);
    };
    visit(root);
    const sharp = all.find(
        (n) => !('effects' in n && n.effects.some((e) => e.type === 'LAYER_BLUR' && e.visible)),
    );
    return sharp ?? all[0] ?? null;
}

/**
 * Общий поиск слоя-изображения «Image content» (IMAGE fill, imageHash !== null).
 * Используется обоими kind — источник палитры один. Возвращает ноду или причину
 * отказа с флагом noImage (контракт NO_IMAGE одинаков для desktop/mobile).
 */
function findImageNode(
    root: ContainerNode,
):
    | { ok: true; imageNode: SceneNode & GeometryMixin }
    | { ok: false; reason: string; noImage: true } {
    const imageNode = findImageContent(root);
    if (!imageNode || !hasReadableFills(imageNode)) {
        return { ok: false, reason: `Не найден слой-изображение «${IMAGE_CONTENT_NAME}». Возможно, вариант без изображения`, noImage: true };
    }
    const imageFill = imageNode.fills.find(
        (p): p is ImagePaint => p.type === 'IMAGE' && p.visible !== false,
    );
    if (!imageFill) {
        return { ok: false, reason: `У слоя «${IMAGE_CONTENT_NAME}» нет видимого изображения (IMAGE fill скрыт или отсутствует)`, noImage: true };
    }
    if (imageFill.imageHash === null) {
        return { ok: false, reason: `В слое «${IMAGE_CONTENT_NAME}» нет изображения (imageHash === null). Выберите инстанс с картинкой`, noImage: true };
    }
    return { ok: true, imageNode };
}

/**
 * ДЕСКТОП: 11 полосок (прямые дети «Branding foreground» с видимым GRADIENT_* fill,
 * упорядочены по `_z<N>`) + слой-изображение «Image content» + опц. фон-градиент корня.
 */
export function collectAnatomyDesktop(root: ContainerNode): AnatomyResult {
    // 1) Branding foreground.
    const brandingFg = findByName(root, BRANDING_FG_NAME);
    if (!brandingFg) {
        return { ok: false, reason: `Не найдена нода «${BRANDING_FG_NAME}» внутри выделенной ноды. Структура обложки не та` };
    }
    if (!('children' in brandingFg)) {
        return { ok: false, reason: `Нода «${BRANDING_FG_NAME}» не содержит дочерних слоёв-полосок` };
    }

    // 2) Прямые дети с видимым GRADIENT_* fill + zIndex из имени.
    const stripes: StripeNode[] = [];
    for (const child of brandingFg.children) {
        if (!hasReadableFills(child)) continue;
        const fillIndex = firstGradientFillIndex(child.fills);
        if (fillIndex < 0) continue;
        const zIndex = parseZIndex(child.name);
        if (zIndex === null) {
            return {
                ok: false,
                reason: `У полоски «${child.name}» нет суффикса _z<N> для упорядочивания. Структура ассета изменилась`,
            };
        }
        stripes.push({ node: child, fillIndex, zIndex });
    }

    if (stripes.length !== EXPECTED_STRIPES) {
        return {
            ok: false,
            reason: `Найдено ${stripes.length} полосок (с GRADIENT-фоном) вместо ${EXPECTED_STRIPES}. Проверьте слой «${BRANDING_FG_NAME}»`,
        };
    }

    // Упорядочить по zIndex (0..10) и проверить уникальность/полноту.
    stripes.sort((a, b) => a.zIndex - b.zIndex);
    for (let i = 0; i < stripes.length; i++) {
        if (stripes[i].zIndex !== i) {
            return {
                ok: false,
                reason: `z-индексы полосок не образуют непрерывный ряд z1..z11 (на позиции ${i} индекс ${stripes[i].zIndex})`,
            };
        }
    }
    const stopsReason = stopCountError(stripes);
    if (stopsReason) return { ok: false, reason: stopsReason, recognized: true };

    // 3) Слой-изображение.
    const img = findImageNode(root);
    if (!img.ok) return img;
    const imageNode = img.imageNode;

    // 4) Фон корневой ноды — опционально (best-effort): первый видимый GRADIENT_*
    //    fill самой выделенной ноды. Нет читаемых fills или нет GRADIENT — фон
    //    остаётся undefined, перекраска фона пропускается (НЕ падаем).
    let background: BackgroundPlan | undefined = undefined;
    if (hasReadableFills(root)) {
        const bgIdx = firstGradientFillIndex(root.fills);
        if (bgIdx >= 0) {
            background = { kind: 'gradient', target: { node: root, fillIndex: bgIdx } };
        }
    }

    return { ok: true, kind: 'desktop', stripes, imageNode, background };
}

/**
 * МОБАЙЛ (инстанс `4287:2440`): контейнер «Branding»/«Branding
 * foreground» → группа «BG» → gradient-fill ноды (ровно 6, в порядке детей «BG»;
 * маски диммеров — вне «BG», поэтому естественно исключены) + слой «Image content»
 * + 5 SOLID-фон-таргетов.
 *
 * SOLID-таргеты собираются СТРУКТУРНО (не по цвету — после перекраски бордовый
 * исчезает; и не по имени диммера — оно разошлось мастер↔инстанс). Диммер =
 * контейнер с прямыми детьми «Mask» И «Color» (рантайм-дамп `4287:2440`: 3 шт. —
 * `Mask group` под «Image» + 2× `Dimmer` в «Branding»); таргет каждого — его
 * ребёнок «Color» (SOLID). Поэтому:
 *   1) корень (свой SOLID fill);
 *   2) «Branding» (свой SOLID fill);
 *   3) ВСЕ диммер-контейнеры поддерева → их ребёнок «Color» (обычно 3 шт.).
 * Все — best-effort: нет таргета → пропуск, детекция не падает. Если диммеров
 * найдено не 3 — НЕ падаем (красим столько, сколько есть).
 *
 * Порядок стопов — по обходу детей «BG» (НЕ по `_z`); zIndex получает порядковый
 * 0..5 (поле переиспользуется buildStripeMap/writeStops).
 */
export function collectAnatomyMobile(root: ContainerNode): AnatomyResult {
    // 1) Контейнер «Branding» (устойчиво по нескольким именам).
    let branding: SceneNode | null = null;
    for (const name of MOBILE_BRANDING_NAMES) {
        branding = findByName(root, name);
        if (branding) break;
    }
    if (!branding) {
        return { ok: false, reason: `Не найден контейнер «${MOBILE_BRANDING_NAMES[0]}» внутри выделенной ноды. Структура обложки не та` };
    }
    if (!('children' in branding)) {
        return { ok: false, reason: `Нода «${branding.name}» не содержит дочерних слоёв` };
    }

    // 2) Группа «BG» внутри «Branding» — носитель ровно 6 стопов-градиентов.
    //    Сбор ограничен «BG» → маски диммеров (вне «BG») исключаются.
    const bg = findByName(branding, MOBILE_BG_NAME);
    if (!bg) {
        return { ok: false, reason: `Не найдена группа «${MOBILE_BG_NAME}» внутри «${branding.name}». Структура мобильной обложки не та` };
    }
    if (!('children' in bg)) {
        return { ok: false, reason: `Группа «${MOBILE_BG_NAME}» не содержит дочерних слоёв-градиентов` };
    }

    const stripes: StripeNode[] = [];
    collectGradientStripes(bg, stripes);

    if (stripes.length !== EXPECTED_LINES) {
        return {
            ok: false,
            reason: `Найдено ${stripes.length} полосок (с GRADIENT-фоном) вместо ${EXPECTED_LINES} внутри группы «${MOBILE_BG_NAME}». Структура мобильной обложки не та`,
        };
    }
    const stopsReason = stopCountError(stripes);
    if (stopsReason) return { ok: false, reason: stopsReason, recognized: true };

    // 3) Слой-изображение (тот же контракт, что десктоп).
    const img = findImageNode(root);
    if (!img.ok) return img;
    const imageNode = img.imageNode;

    // 4) SOLID-фон-таргеты (структурная навигация, best-effort).
    const targets: FillTarget[] = [];
    pushSolidTarget(root, targets); // 1) корень
    pushSolidTarget(branding, targets); // 2) «Branding»
    // 3) ВСЕ диммер-контейнеры поддерева (Mask+Color; 1 под «Image», 2 в
    //    «Branding») → их ребёнок «Color» (SOLID). Детект структурный — имена
    //    диммеров разошлись мастер↔инстанс. Собираем все, не падаем при ≠3.
    for (const dimmer of findDimmerContainers(root)) {
        pushDimmerColor(dimmer, targets);
    }

    const background: BackgroundPlan = { kind: 'solid', targets };

    return { ok: true, kind: 'mobile', stripes, imageNode, background };
}

/**
 * Рекурсивно собирает gradient-fill ноды (первый видимый GRADIENT_* fill) в
 * порядке обхода дерева, присваивая порядковый zIndex 0,1,2,…. Мутирует out.
 */
function collectGradientStripes(node: SceneNode, out: StripeNode[]): void {
    if (hasReadableFills(node)) {
        const fillIndex = firstGradientFillIndex(node.fills);
        if (fillIndex >= 0) {
            out.push({ node, fillIndex, zIndex: out.length });
        }
    }
    if ('children' in node) {
        for (const child of node.children) {
            collectGradientStripes(child, out);
        }
    }
}

/** Добавляет SOLID-таргет, если у ноды есть читаемый видимый SOLID fill. */
function pushSolidTarget(node: SceneNode, out: FillTarget[]): void {
    if (!hasReadableFills(node)) return;
    const fillIndex = firstSolidFillIndex(node.fills);
    if (fillIndex >= 0) {
        out.push({ node, fillIndex });
    }
}

/**
 * Добавляет SOLID-таргет ребёнка «Color» диммер-контейнера. Диммер — FRAME/GROUP
 * (свой SOLID не несёт), цвет лежит на его SOLID-ребёнке «Color» (у соседа «Mask»
 * — GRADIENT-альфа, его не трогаем). Целимся по имени «Color» надёжнее, чем
 * «первый SOLID вслепую». Best-effort: нет «Color» с видимым SOLID — молча
 * пропускаем (детекция не падает).
 */
export function pushDimmerColor(dimmer: SceneNode, out: FillTarget[]): void {
    const color = directChildByName(dimmer, MOBILE_DIMMER_COLOR_NAME);
    if (!color || !hasReadableFills(color)) return;
    const fillIndex = firstSolidFillIndex(color.fills);
    if (fillIndex >= 0) {
        out.push({ node: color, fillIndex });
    }
}

// ── Чтение стопов: Figma gradientStops → модель ядра ───────────────────────────

/** Читает GRADIENT_* fill ноды по индексу в Stop[] (rgb 0..255, position/a как есть). */
export function readGradientStops(
    node: SceneNode & GeometryMixin,
    fillIndex: number,
): Stop[] {
    const paint = (node.fills as readonly Paint[])[fillIndex] as GradientPaint;
    return paint.gradientStops.map((s) => ({
        position: s.position,
        rgb: {
            r: s.color.r * 255,
            g: s.color.g * 255,
            b: s.color.b * 255,
        },
        a: s.color.a,
    }));
}

/** Читает первый GRADIENT_* fill полоски в Stop[] (rgb 0..255, position/a как есть). */
function readStops(stripe: StripeNode): Stop[] {
    return readGradientStops(stripe.node, stripe.fillIndex);
}

/** Собирает входную модель ядра: index = zIndex (для baseMap), stops из Figma. */
export function buildStripeMap(stripes: StripeNode[]): StripeEntry[] {
    return stripes.map((stripe) => ({
        index: stripe.zIndex,
        stops: readStops(stripe),
    }));
}

// ── Запись стопов: модель ядра → Figma (иммутабельно) ──────────────────────────

/** rgb 0..255 → канал 0..1 c клампом. */
function ch01(v: number): number {
    const x = v / 255;
    return x < 0 ? 0 : x > 1 ? 1 : x;
}

/**
 * Иммутабельная запись новых RGB в GRADIENT_* fill ноды по индексу:
 *   клон fills → клон нужного paint → новый gradientStops (индекс-в-индекс:
 *   меняем только RGB, сохраняем исходные position и a исходного ColorStop) →
 *   присваиваем node.fills целиком (массив fills иммутабелен — не мутируем на месте).
 * `recoloredStops` упорядочены так же, как gradientStops fill'а; сопоставляем по позиции.
 */
export function writeGradientStops(
    node: SceneNode & GeometryMixin,
    fillIndex: number,
    recoloredStops: Stop[],
): void {
    const newFills = (node.fills as readonly Paint[]).map((p) => p);
    const paint = newFills[fillIndex] as GradientPaint;

    const newStops: ColorStop[] = paint.gradientStops.map((orig, j) => {
        const rgb = recoloredStops[j].rgb;
        return {
            position: orig.position, // сохраняем
            color: {
                r: ch01(rgb.r),
                g: ch01(rgb.g),
                b: ch01(rgb.b),
                a: orig.color.a, // сохраняем
            },
        };
    });

    const newPaint: GradientPaint = { ...paint, gradientStops: newStops };
    newFills[fillIndex] = newPaint;
    node.fills = newFills; // присваиваем массив целиком
}

/**
 * Иммутабельная запись результата гармонии в полоски (см. writeGradientStops).
 * stripes и recolored упорядочены одинаково (по zIndex); сопоставляем по позиции.
 */
export function writeStops(stripes: StripeNode[], recolored: StripeEntry[]): void {
    for (let i = 0; i < stripes.length; i++) {
        writeGradientStops(stripes[i].node, stripes[i].fillIndex, recolored[i].stops);
    }
}

// ── Запись SOLID fill (мобильный фон) ─────────────────────────────────────────

/**
 * Иммутабельная запись нового цвета в SOLID fill ноды по индексу:
 *   клон fills → собираем НОВЫЙ SolidPaint (color = rgb), сохраняя
 *   opacity/visible/blendMode исходного paint → присваиваем node.fills целиком
 *   (массив fills иммутабелен — не мутируем на месте).
 *
 * ВАЖНО: SOLID-фон мобильной обложки бывает привязан к библиотечной цветовой
 * переменной (`boundVariables.color`). При наличии привязки Figma рендерит
 * ЗНАЧЕНИЕ ПЕРЕМЕННОЙ и игнорирует «сырой» `paint.color`; спред
 * `{ ...paint, color }` скопировал бы привязку, и цвет визуально не менялся бы.
 * Поэтому новый paint собираем ЯВНЫМ литералом БЕЗ `boundVariables` — привязка
 * цвета снимается. ИМПЛИКАЦИЯ: после перекраски
 * SOLID-фон перестаёт следовать библиотечной переменной (это НАМЕРЕННО — фон
 * теперь следует палитре). Касается ТОЛЬКО SOLID-фона; полоски (gradientStops)
 * и десктопный градиент-фон не затрагиваются.
 */
export function writeSolidColor(
    node: SceneNode & GeometryMixin,
    fillIndex: number,
    rgb: SolidColor,
): void {
    const newFills = (node.fills as readonly Paint[]).map((p) => p);
    const paint = newFills[fillIndex] as SolidPaint;
    // Явный литерал без boundVariables: переносим только видимые свойства paint,
    // привязку цвета к переменной НЕ копируем (снимаем).
    const newPaint: SolidPaint = {
        type: 'SOLID',
        color: { r: rgb.r, g: rgb.g, b: rgb.b },
        opacity: paint.opacity,
        visible: paint.visible,
        blendMode: paint.blendMode,
    };
    newFills[fillIndex] = newPaint;
    node.fills = newFills; // присваиваем массив целиком
}
