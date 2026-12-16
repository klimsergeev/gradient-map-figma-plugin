// Main thread (sandbox): доступ к Figma API, без DOM.
// Детекция обложек выделения, exportAsync(PNG) → UI по одной, приём/кеш палитр,
// перекраска полосок и фона каждой обложки по выбранной гармонии (анатомия
// пересобирается на момент клика).

import type { MainToUI, UIToMain, HarmonyId } from '../shared/types.js';
import { applyHarmony } from '../core/harmonies/index.js';
import { hashPalette, mulberry32, DISTRIBUTIONS } from '../core/color-utils.js';
import { retintBackground, mobileBackgroundTint } from '../core/background.js';
import {
    detectSelection,
    formatSkipped,
    buildStripeMap,
    writeStops,
    readGradientStops,
    writeGradientStops,
    writeSolidColor,
} from './adapter.js';
import type { DetectedCover } from './adapter.js';

// baseMap по типу обложки.
// Десктоп — `mix` (11 элементов).
const BASE_MAP_DESKTOP = DISTRIBUTIONS.mix.map;
// Мобайл — `[1,2,3,4,2,3]` (6 полосок «BG»): palette[0] остаётся только фону
// (SOLID-зоны), широкая z1 берёт palette[1], остальные — palette[2..4] по кругу.
const BASE_MAP_MOBILE: readonly number[] = [1, 2, 3, 4, 2, 3];

/** Типобезопасная отправка сообщения в UI. */
function postToUI(msg: MainToUI): void {
    figma.ui.postMessage(msg);
}

// Размер окна: фиксированная ширина 380.
// Кастомной шапки нет — заголовок/иконку/крестик даёт нативная рамка окна Figma.
// Высота под контент: body padding 16×2 + палитра (label 10 + 52) + секция-gap 20
// + гармония (label 10 + чипы ~54) + кнопка-gap 20 + кнопка 40 + футер-gap 13
// + футер (~2 строки ~34) ≈ 310. Фон панели — светлый (ui.html).
figma.showUI(__html__, { width: 380, height: 310 });

// ── Состояние сессии (main хранит только палитры) ────────────────────────────
// Палитры кешируем в main по id обложки: UI шлёт только { harmony } на RECOLOR.
// Анатомию НЕ кешируем: ноды могут быть удалены/заменены до клика, поэтому
// перекраска заново детектирует выделение (детекция синхронная и дешёвая).
let palettes = new Map<string, string[]>();
// Очередь обложек последней детекции: экспорт и извлечение палитры идут по одной,
// чтобы не держать в памяти PNG всех обложек сразу.
let queue: { id: string; imageNode: SceneNode & GeometryMixin }[] = [];
let skippedNote = '';
// Номер последней детекции. Экспорт и извлечение палитры асинхронны: результат
// для устаревшего выделения (номер ≠ текущему) отбрасывается.
let requestId = 0;

/** Отказ детекции — сообщение только в UI-панель (NO_IMAGE/ERROR), без тоста. */
function postFailure(det: { reason: string; noImage?: boolean }): void {
    postToUI(det.noImage ? { type: 'NO_IMAGE' } : { type: 'ERROR', message: det.reason });
}

// ── Детекция + сбор анатомии + экспорт пикселей ───────────────────────────────
/**
 * Структурная детекция обложек выделения (по анатомии) и запуск экспорта первой.
 * Детекция синхронная, async только у экспорта.
 */
async function detectAndExport(): Promise<void> {
    palettes = new Map();
    queue = [];
    const myRequest = ++requestId;

    const det = detectSelection(figma.currentPage.selection);
    if (!det.ok) {
        postFailure(det);
        return;
    }
    queue = det.covers.map((c) => ({ id: c.target.id, imageNode: c.anatomy.imageNode }));
    skippedNote = formatSkipped(det.skipped);
    await exportCover(myRequest, 0);
}

/** Экспорт изображения обложки queue[index] в PNG и отправка байтов в UI. */
async function exportCover(myRequest: number, index: number): Promise<void> {
    const cover = queue[index];
    // Экспорт отрисованного изображения (с кропом/трансформом) в PNG.
    // Нормализуем ширину до 1024 (constraint WIDTH): у десктопной и мобильной
    // обложек тот же imageHash и identity-трансформ — различалось лишь разрешение
    // экспорта (desktop ~1026px vs mobile ~360px), из-за чего ColorThief квантовал
    // палитру по-разному. Фиксированная ширина → консистентная палитра для обоих
    // kind (общий путь экспорта, kind не различаем).
    const exportSettings: ExportSettingsImage = {
        format: 'PNG',
        constraint: { type: 'WIDTH', value: 1024 },
    };
    let bytes: Uint8Array;
    try {
        bytes = await cover.imageNode.exportAsync(exportSettings);
    } catch (err) {
        if (myRequest !== requestId) return; // выделение уже сменилось
        const reason = `Не удалось экспортировать изображение: ${err instanceof Error ? err.message : String(err)}`;
        postToUI({ type: 'ERROR', message: reason });
        return;
    }
    if (myRequest !== requestId) return; // выделение уже сменилось

    postToUI({
        type: 'IMAGE_BYTES',
        bytes,
        requestId: myRequest,
        nodeId: cover.id,
        index,
        total: queue.length,
        skipped: skippedNote,
    });
}

// ── Перекраска ─────────────────────────────────────────────────────────────────
/** Применяет гармонию к анатомии одной обложки по её палитре. */
function recolorCover(anatomy: DetectedCover['anatomy'], palette: string[], harmony: HarmonyId): void {
    const { stripes, kind, background } = anatomy;

    const seed = hashPalette(palette);
    const rng = mulberry32(seed);

    // baseMap по типу обложки (desktop: 11 элементов `mix`; mobile: 6 элементов).
    const baseMap = kind === 'mobile' ? BASE_MAP_MOBILE : BASE_MAP_DESKTOP;

    // Читаем актуальные стопы на момент перекраски и строим модель ядра.
    const stripeMap = buildStripeMap(stripes);
    const recolored = applyHarmony(harmony, palette, stripeMap, rng, { baseMap });

    writeStops(stripes, recolored);

    // Ретинт фона. Best-effort: если фона нет — молча пропускаем (полоски уже
    // перекрашены).
    if (background) {
        if (background.kind === 'gradient') {
            // Десктоп: один градиентный фон корня — ретинт под доминанту палитры
            // (palette[0]). Требует непустую палитру (для dominant).
            if (palette.length > 0) {
                const dominant = palette[0];
                const bg = background.target;
                const bgStops = readGradientStops(bg.node, bg.fillIndex);
                const retinted = retintBackground(dominant, bgStops);
                writeGradientStops(bg.node, bg.fillIndex, retinted);
            }
        } else {
            // Мобайл: все 5 SOLID-таргетов (корень + «Branding» + 3 солида диммеров)
            // красим в ОДИН цвет — фон десктопной пары (ramp от доминанты)
            // в точке MOBILE_TINT_POS. rgb 0..255 → /255 → 0..1.
            const tint = mobileBackgroundTint(palette[0]);
            const solid = { r: tint.r / 255, g: tint.g / 255, b: tint.b / 255 };

            for (const t of background.targets) {
                writeSolidColor(t.node, t.fillIndex, solid);
            }
        }
    }
}

/** Перекрашивает обложки выделения на момент клика, каждую — по её палитре. */
function recolor(harmony: HarmonyId): void {
    if (queue.length === 0 || palettes.size < queue.length) {
        const reason = 'Палитра ещё не извлечена. Дождитесь её готовности и повторите';
        figma.notify(reason);
        return;
    }

    // Анатомия на момент клика: ноды могли быть удалены/заменены после детекции.
    // Отказ — в UI-панель, как при выделении.
    const sel = figma.currentPage.selection;
    const det = detectSelection(sel);
    if (!det.ok) {
        postFailure(det);
        return;
    }

    let recolored = 0;
    for (const cover of det.covers) {
        const palette = palettes.get(cover.target.id);
        if (!palette) {
            // Обложка без палитры (не было в детекции): считаем пропущенной.
            det.skipped.notCover++;
            continue;
        }
        recolorCover(cover.anatomy, palette, harmony);
        recolored++;
    }

    if (sel.length > 1) {
        postToUI({ type: 'RECOLOR_DONE', recolored, skipped: formatSkipped(det.skipped) });
    }
    figma.notify('Готово');
}

// ── Мост ─────────────────────────────────────────────────────────────────────
figma.ui.onmessage = (msg: UIToMain) => {
    switch (msg.type) {
        case 'UI_READY':
            // UI готов — запускаем детекцию текущего выделения.
            void detectAndExport();
            break;
        case 'PALETTE': {
            // main кеширует палитру только последней детекции и только ожидаемой
            // обложки; затем экспортирует следующую.
            const next = palettes.size;
            if (msg.requestId !== requestId || queue[next]?.id !== msg.nodeId) break;
            palettes.set(msg.nodeId, msg.palette);
            if (palettes.size < queue.length) void exportCover(requestId, palettes.size);
            break;
        }
        case 'RECOLOR_REQUEST':
            recolor(msg.harmony);
            break;
        default: {
            // Полнота union: при добавлении типа компилятор укажет на пропуск.
            const _exhaustive: never = msg;
            return _exhaustive;
        }
    }
};

// Перезапуск детекции при смене выделения (удобство: не нужно переоткрывать плагин).
figma.on('selectionchange', () => {
    void detectAndExport();
});
