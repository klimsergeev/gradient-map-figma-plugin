// Figma-адаптер (main): СТРУКТУРНАЯ детекция цели по анатомии (desktop ИЛИ
// mobile), сбор анатомии (полоски + слой-изображение + фон), чтение/запись
// gradientStops/SOLID в формат ядра.
//
// Детекция (структурная, без имени/key самой ноды):
//   - selection = ровно 1 нода ЛЮБОГО типа (INSTANCE, FRAME-после-detach и т.п.);
//   - detectTarget пробует ДЕСКТОПНУЮ анатомию (collectAnatomyDesktop), при
//     неуспехе — МОБИЛЬНУЮ (collectAnatomyMobile). Тип определяется НАЛИЧИЕМ
//     анатомии, тегируется `kind: 'desktop' | 'mobile'`.
//   - DESKTOP: слой «Branding foreground» с ровно 11 прямыми детьми-полосками
//     `_z1…_z11` (видимый GRADIENT_* fill, упорядочены по `_z<N>`) + «Image
//     content» (IMAGE fill, imageHash !== null) + опц. фон-градиент корня.
//   - MOBILE: контейнер «Branding»/«Branding foreground» → gradient-fill ноды
//     (ровно 6, по порядку детей) + «Image content» (тот же) + SOLID-фон-таргеты
//     (корень + «Image» + «Color»).
//   - имя/key самой ноды и её мастер-компонента НЕ участвуют в матчинге.
//   - Провал ОБЕИХ веток → обобщённая reason «не похоже ни на desktop-, ни на
//     mobile-обложку». noImage пробрасывается как раньше.
//   - Детекция СИНХРОННАЯ (инвариант CLAUDE.md): без await.
//
// Модель стопа ядра (src/core/harmonies/_rotational.ts): Stop = { position, rgb 0..255, a }.
// Figma ColorStop.color = { r,g,b,a } в 0..1 → конвертируем ×255 при чтении, ÷255 при записи.

import type { StripeEntry, Stop } from '../core/harmonies/index.js';
import type { SolidColor } from '../core/solid.js';

// Анкеры (значение-в-значение). Имена ВНУТРИ ноды — стабильны.
const BRANDING_FG_NAME = 'Branding foreground'; // десктоп
const IMAGE_CONTENT_NAME = 'Image content'; // оба kind (источник палитры)
const EXPECTED_STRIPES = 11; // десктоп

// Мобильные анкеры (discovery 2026-06-15, см. plan-mobile-cover-anatomy.md).
const MOBILE_BRANDING_NAMES = ['Branding', 'Branding foreground']; // устойчивый детект контейнера
const MOBILE_IMAGE_FRAME_NAME = 'Image'; // SOLID-фон-таргет
const MOBILE_COLOR_NAME = 'Color'; // SOLID-фейд-таргет
const EXPECTED_LINES = 6; // мобильные полоски `Line`

// Человекочитаемая подсказка-якорь в текстах notify (НЕ участвует в матчинге).
// Дословно совпадает с COMPONENT_LABEL в src/ui/ui.ts — UI подменяет этот токен
// на ссылку на компоненты Granit UI (desktop + mobile на одной странице).
const TARGET_HINT = 'обложку Ticketland (desktop или mobile)';

// Любая нода с читаемым массивом детей (корень для обхода анатомии).
type ContainerNode = SceneNode & ChildrenMixin;

// ── Результаты с явной причиной отказа (для figma.notify + ранний выход) ───────

/**
 * Градиентный фон корневой ноды (десктоп; опционально, best-effort).
 * `node` — корень, но с гарантированно читаемым fills (заполняется только под
 * guard'ом hasReadableFills), поэтому тип сужен до SceneNode & GeometryMixin.
 */
export interface BackgroundTarget {
    node: SceneNode & GeometryMixin;
    fillIndex: number;
}

/** SOLID-таргет фона (мобайл): нода + индекс её видимого SOLID fill. */
export interface SolidTarget {
    node: SceneNode & GeometryMixin;
    fillIndex: number;
}

/**
 * План перекраски фона: либо один градиент (десктоп), либо список SOLID-таргетов
 * (мобайл). Десктоп-градиент опционален (может отсутствовать) — отражаем как
 * пустой/отсутствующий target. Мобайл — best-effort список (может быть пустым).
 */
export type BackgroundPlan =
    | { kind: 'gradient'; target: BackgroundTarget }
    | { kind: 'solid'; targets: SolidTarget[] };

export type AnatomyResult =
    | {
          ok: true;
          kind: 'desktop' | 'mobile';
          stripes: StripeNode[];
          imageNode: SceneNode & GeometryMixin;
          background?: BackgroundPlan;
      }
    | { ok: false; reason: string; noImage?: boolean };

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

/**
 * Валидация selection: ровно 1 нода ЛЮБОГО типа, внутри которой есть искомая
 * анатомия. Пробуем desktop → mobile. Тип ноды (INSTANCE/FRAME/…) НЕ проверяется.
 * Имя/key самой ноды и мастер-компонента в детекции не участвуют. Синхронно.
 */
export function detectTarget(): DetectResult {
    const sel = figma.currentPage.selection;

    if (sel.length === 0) {
        return {
            ok: false,
            reason: `Ничего не выделено. Выделите ${TARGET_HINT}`,
        };
    }
    if (sel.length > 1) {
        return {
            ok: false,
            reason: `Выделено ${sel.length} нод. Нужна ровно одна — обложка с нужной анатомией`,
        };
    }

    const node = sel[0];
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

    const mobile = collectAnatomyMobile(node);
    if (mobile.ok) {
        return { ok: true, target: node, anatomy: mobile };
    }
    if (mobile.noImage) {
        return { ok: false, reason: mobile.reason, noImage: true };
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
 * Общий поиск слоя-изображения «Image content» (IMAGE fill, imageHash !== null).
 * Используется обоими kind — источник палитры один. Возвращает ноду или причину
 * отказа с флагом noImage (контракт NO_IMAGE одинаков для desktop/mobile).
 */
function findImageNode(
    root: ContainerNode,
):
    | { ok: true; imageNode: SceneNode & GeometryMixin }
    | { ok: false; reason: string; noImage: true } {
    const imageNode = findByName(root, IMAGE_CONTENT_NAME);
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
 * Тело без изменений (чистое переименование из collectAnatomy + тег kind/обёртка фона).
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
 * МОБАЙЛ: контейнер «Branding»/«Branding foreground» → gradient-fill ноды (ровно
 * 6, в порядке детей; маска фейда исключается т.к. она вне «Branding») + слой
 * «Image content» + SOLID-фон-таргеты (корень + «Image» + «Color», best-effort).
 *
 * Порядок полосок — по обходу дерева внутри «Branding» (НЕ по `_z`); zIndex
 * получает порядковый 0..5 (поле переиспользуется buildStripeMap/writeStops).
 */
export function collectAnatomyMobile(root: ContainerNode): AnatomyResult {
    // 1) Контейнер полосок (устойчиво по нескольким именам).
    let branding: SceneNode | null = null;
    for (const name of MOBILE_BRANDING_NAMES) {
        branding = findByName(root, name);
        if (branding) break;
    }
    if (!branding) {
        return { ok: false, reason: `Не найден контейнер полосок «${MOBILE_BRANDING_NAMES[0]}» внутри выделенной ноды. Структура обложки не та` };
    }
    if (!('children' in branding)) {
        return { ok: false, reason: `Нода «${branding.name}» не содержит дочерних слоёв-полосок` };
    }

    // 2) Gradient-fill ноды в поддереве «Branding», в порядке обхода.
    //    Поиск ограничен поддеревом «Branding» → маска фейда (в «Image») исключается.
    const stripes: StripeNode[] = [];
    collectGradientStripes(branding, stripes);

    if (stripes.length !== EXPECTED_LINES) {
        return {
            ok: false,
            reason: `Найдено ${stripes.length} полосок (с GRADIENT-фоном) вместо ${EXPECTED_LINES} внутри «${branding.name}». Структура мобильной обложки не та`,
        };
    }

    // 3) Слой-изображение (тот же контракт, что десктоп).
    const img = findImageNode(root);
    if (!img.ok) return img;
    const imageNode = img.imageNode;

    // 4) SOLID-фон-таргеты: корень + «Image» + «Color» (детект по идентичности нод,
    //    НЕ по цвету). Best-effort: нет видимого SOLID fill — пропускаем таргет.
    const targets: SolidTarget[] = [];
    pushSolidTarget(root, targets);
    const imageFrame = findByName(root, MOBILE_IMAGE_FRAME_NAME);
    if (imageFrame) pushSolidTarget(imageFrame, targets);
    const colorNode = findByName(root, MOBILE_COLOR_NAME);
    if (colorNode) pushSolidTarget(colorNode, targets);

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
function pushSolidTarget(node: SceneNode, out: SolidTarget[]): void {
    if (!hasReadableFills(node)) return;
    const fillIndex = firstSolidFillIndex(node.fills);
    if (fillIndex >= 0) {
        out.push({ node, fillIndex });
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

// ── Чтение/запись SOLID fill (мобильный фон) ──────────────────────────────────

/** Читает цвет SOLID fill ноды по индексу (Figma 0..1, без opacity). */
export function readSolidColor(node: SceneNode & GeometryMixin, fillIndex: number): SolidColor {
    const paint = (node.fills as readonly Paint[])[fillIndex] as SolidPaint;
    return { r: paint.color.r, g: paint.color.g, b: paint.color.b };
}

/**
 * Иммутабельная запись нового цвета в SOLID fill ноды по индексу:
 *   клон fills → собираем НОВЫЙ SolidPaint (color = rgb), сохраняя
 *   opacity/visible/blendMode исходного paint → присваиваем node.fills целиком
 *   (массив fills иммутабелен — не мутируем на месте).
 *
 * ВАЖНО (фикс «фон не красится»): SOLID-фон мобильной обложки привязан к
 * библиотечной цветовой переменной (`boundVariables.color`, в дизайн-контексте
 * `var(--constant/darkest-garnet, #6e140f)`). При наличии привязки Figma
 * рендерит ЗНАЧЕНИЕ ПЕРЕМЕННОЙ и игнорирует «сырой» `paint.color`. Прежний
 * спред `{ ...paint, color }` копировал `boundVariables` → привязка сохранялась
 * → цвет визуально не менялся. Поэтому новый paint собираем ЯВНЫМ литералом БЕЗ
 * `boundVariables` — привязка цвета снимается. ИМПЛИКАЦИЯ: после перекраски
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
