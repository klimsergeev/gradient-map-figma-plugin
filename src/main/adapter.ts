// Figma-адаптер (main, задача 5): СТРУКТУРНАЯ детекция цели по анатомии,
// сбор анатомии (11 полосок + слой-изображение), чтение/запись gradientStops
// в формат ядра.
//
// Детекция (решение 2026-06-09 — структурная, без имени/key):
//   - selection = ровно 1 нода ЛЮБОГО типа (INSTANCE, FRAME-после-detach и т.п.);
//   - цель = нода, внутри которой collectAnatomy находит анатомию:
//       * слой «Branding foreground» с ровно 11 прямыми детьми-полосками `_z1…_z11`
//         (видимый GRADIENT_* fill), упорядоченными по `_z<N>` (z1→0 … z11→10);
//       * слой «Image content» с IMAGE fill, imageHash !== null.
//   - имя/key самой ноды и её мастер-компонента НЕ участвуют в матчинге;
//     getMainComponentAsync/проверка типа INSTANCE удалены.
//   - имена ВНУТРИ («Branding foreground», «Image content», `_z`) — стабильны,
//     на них опираемся. ≠11 полосок → «не тот объект» (отказ из collectAnatomy).
//
// Модель стопа ядра (src/core/harmonies/_rotational.ts): Stop = { position, rgb 0..255, a }.
// Figma ColorStop.color = { r,g,b,a } в 0..1 → конвертируем ×255 при чтении, ÷255 при записи.

import type { StripeEntry, Stop } from '../core/harmonies/index.js';

// Анкеры из CLAUDE.md (значение-в-значение). Имена ВНУТРИ ноды — стабильны.
const BRANDING_FG_NAME = 'Branding foreground';
const IMAGE_CONTENT_NAME = 'Image content';
const EXPECTED_STRIPES = 11;

// Человекочитаемая подсказка в текстах notify (НЕ участвует в матчинге).
const TARGET_HINT = 'Cover / Desktop cover';

// Любая нода с читаемым массивом детей (корень для обхода анатомии).
type ContainerNode = SceneNode & ChildrenMixin;

// ── Результаты с явной причиной отказа (для figma.notify + ранний выход) ───────

/**
 * Фоновый градиент корневой ноды (опционально; best-effort).
 * `node` — корень (ContainerNode), но с гарантированно читаемым fills
 * (заполняется только под guard'ом hasReadableFills), поэтому тип сужен
 * до SceneNode & GeometryMixin для read/writeGradientStops.
 */
export interface BackgroundTarget {
    node: SceneNode & GeometryMixin;
    fillIndex: number;
}

export type AnatomyResult =
    | {
          ok: true;
          stripes: StripeNode[];
          imageNode: SceneNode & GeometryMixin;
          background?: BackgroundTarget;
      }
    | { ok: false; reason: string; noImage?: boolean };

export type DetectResult =
    | { ok: true; target: ContainerNode; anatomy: Extract<AnatomyResult, { ok: true }> }
    | { ok: false; reason: string; noImage?: boolean };

/** Полоска: нода + индекс её градиентного fill + порядковый z-index (0..10). */
export interface StripeNode {
    node: SceneNode & GeometryMixin;
    fillIndex: number; // индекс первого GRADIENT_* fill в node.fills
    zIndex: number; // 0..10 (из `_z<N>`)
}

// ── Структурная детекция цели ─────────────────────────────────────────────────

/**
 * Валидация selection: ровно 1 нода ЛЮБОГО типа, внутри которой есть искомая
 * анатомия (collectAnatomy). Тип ноды (INSTANCE/FRAME/…) НЕ проверяется —
 * поддерживаются инстансы, detached-фреймы, копии, форки другого мастера.
 * Имя/key самой ноды и мастер-компонента в детекции не участвуют.
 */
export function detectTarget(): DetectResult {
    const sel = figma.currentPage.selection;

    if (sel.length === 0) {
        return {
            ok: false,
            reason: `Ничего не выделено. Выделите баннер (инстанс или фрейм с анатомией «${TARGET_HINT}»).`,
        };
    }
    if (sel.length > 1) {
        return {
            ok: false,
            reason: `Выделено ${sel.length} нод. Нужна ровно одна — баннер с нужной анатомией.`,
        };
    }

    const node = sel[0];
    if (!('children' in node)) {
        return {
            ok: false,
            reason: `Выделена нода типа ${node.type} без вложенных слоёв. Нужен баннер с анатомией «${TARGET_HINT}».`,
        };
    }

    // Цель определяется НАЛИЧИЕМ анатомии, а не типом/именем ноды.
    // Причина отказа из collectAnatomy и есть сигнал «не тот объект».
    const anatomy = collectAnatomy(node);
    if (!anatomy.ok) {
        // noImage пробрасываем — отдельное состояние UI (NO_IMAGE), как раньше.
        return { ok: false, reason: anatomy.reason, noImage: anatomy.noImage };
    }

    return { ok: true, target: node, anatomy };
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
 * Собирает 11 полосок (прямые дети «Branding foreground» с видимым GRADIENT_* fill,
 * упорядоченные по `_z<N>`) и слой-изображение «Image content» (IMAGE fill, imageHash !== null).
 */
export function collectAnatomy(root: ContainerNode): AnatomyResult {
    // 1) Branding foreground.
    const brandingFg = findByName(root, BRANDING_FG_NAME);
    if (!brandingFg) {
        return { ok: false, reason: `Не найдена нода «${BRANDING_FG_NAME}» внутри выделенной ноды. Структура баннера не та.` };
    }
    if (!('children' in brandingFg)) {
        return { ok: false, reason: `Нода «${BRANDING_FG_NAME}» не содержит дочерних слоёв-полосок.` };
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
                reason: `У полоски «${child.name}» нет суффикса _z<N> для упорядочивания. Структура ассета изменилась.`,
            };
        }
        stripes.push({ node: child, fillIndex, zIndex });
    }

    if (stripes.length !== EXPECTED_STRIPES) {
        return {
            ok: false,
            reason: `Найдено ${stripes.length} полосок (с GRADIENT-фоном) вместо ${EXPECTED_STRIPES}. Проверьте слой «${BRANDING_FG_NAME}».`,
        };
    }

    // Упорядочить по zIndex (0..10) и проверить уникальность/полноту.
    stripes.sort((a, b) => a.zIndex - b.zIndex);
    for (let i = 0; i < stripes.length; i++) {
        if (stripes[i].zIndex !== i) {
            return {
                ok: false,
                reason: `z-индексы полосок не образуют непрерывный ряд z1..z11 (на позиции ${i} индекс ${stripes[i].zIndex}).`,
            };
        }
    }

    // 3) Слой-изображение.
    const imageNode = findByName(root, IMAGE_CONTENT_NAME);
    if (!imageNode || !hasReadableFills(imageNode)) {
        return { ok: false, reason: `Не найден слой-изображение «${IMAGE_CONTENT_NAME}». Возможно, вариант без изображения.`, noImage: true };
    }
    const imageFill = imageNode.fills.find(
        (p): p is ImagePaint => p.type === 'IMAGE' && p.visible !== false,
    );
    if (!imageFill) {
        return { ok: false, reason: `У слоя «${IMAGE_CONTENT_NAME}» нет видимого изображения (IMAGE fill скрыт или отсутствует).`, noImage: true };
    }
    if (imageFill.imageHash === null) {
        return { ok: false, reason: `В слое «${IMAGE_CONTENT_NAME}» нет изображения (imageHash === null). Выберите инстанс с картинкой.`, noImage: true };
    }

    // 4) Фон корневой ноды — опционально (best-effort): первый видимый GRADIENT_*
    //    fill самой выделенной ноды. Нет читаемых fills или нет GRADIENT — фон
    //    остаётся undefined, перекраска фона пропускается (НЕ падаем).
    let background: BackgroundTarget | undefined = undefined;
    if (hasReadableFills(root)) {
        const bgIdx = firstGradientFillIndex(root.fills);
        if (bgIdx >= 0) {
            background = { node: root, fillIndex: bgIdx };
        }
    }

    return { ok: true, stripes, imageNode, background };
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
