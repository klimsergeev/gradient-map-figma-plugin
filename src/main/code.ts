// Main thread (sandbox): доступ к Figma API, без DOM.
// Задача 5 — Figma-адаптер: детекция инстанса, exportAsync(PNG) → UI,
// приём/кеш палитры, перекраска gradientStops по выбранной гармонии.

import type { MainToUI, UIToMain, HarmonyId } from '../shared/types.js';
import { applyHarmony } from '../core/harmonies/index.js';
import { hashPalette, mulberry32, DISTRIBUTIONS } from '../core/color-utils.js';
import { retintBackground } from '../core/background.js';
import {
    detectTarget,
    buildStripeMap,
    writeStops,
    readGradientStops,
    writeGradientStops,
    type StripeNode,
    type BackgroundTarget,
} from './adapter.js';

// baseMap MVP — хардкод `mix` (CLAUDE.md «Distribution убран»).
const BASE_MAP = DISTRIBUTIONS.mix.map;

/** Типобезопасная отправка сообщения в UI. */
function postToUI(msg: MainToUI): void {
    figma.ui.postMessage(msg);
}

// Размер окна по редизайну (хендофф 2026-06-13): фиксированная ширина 380.
// Кастомная шапка убрана — заголовок/иконку/крестик даёт нативная рамка окна Figma.
// Высота под контент: body padding 16×2 + палитра (label 10 + 52) + секция-gap 20
// + гармония (label 10 + чипы ~54) + кнопка-gap 20 + кнопка 40 + футер-gap 13
// + футер (~2 строки ~34) ≈ 310. Фон панели — светлый (ui.html).
figma.showUI(__html__, { width: 380, height: 310 });

// ── Состояние сессии (main хранит палитру и собранную анатомию) ───────────────
// Палитру кешируем в main (решение MVP): UI шлёт только { harmony } на RECOLOR.
// Полоски кешируем, чтобы не пересобирать дерево на каждый запрос (и читать
// gradientStops на момент перекраски).
let cachedPalette: string[] | null = null;
let cachedStripes: StripeNode[] | null = null;
// Фоновый градиент корневой ноды (опционально; может отсутствовать).
let cachedBackground: BackgroundTarget | null = null;

/** Сброс кеша (новая попытка детекции). */
function resetCache(): void {
    cachedPalette = null;
    cachedStripes = null;
    cachedBackground = null;
}

// ── Детекция + сбор анатомии + экспорт пикселей ───────────────────────────────
/**
 * Структурная детекция цели (по анатомии), экспорт изображения в PNG и
 * отправка байтов в UI. Любой отказ — figma.notify + сообщение в UI + ранний выход.
 * Детекция синхронная: getMainComponentAsync удалён, async-ожиданий нет.
 */
async function detectAndExport(): Promise<void> {
    resetCache();

    const det = detectTarget();
    if (!det.ok) {
        figma.notify(det.reason);
        // Отсутствие изображения — отдельное состояние UI (NO_IMAGE).
        postToUI(det.noImage ? { type: 'NO_IMAGE' } : { type: 'ERROR', message: det.reason });
        return;
    }

    const anatomy = det.anatomy;
    cachedStripes = anatomy.stripes;
    // Фон опционален: anatomy.background может быть undefined.
    cachedBackground = anatomy.background ? anatomy.background : null;

    // Экспорт отрисованного изображения (с кропом/трансформом) в PNG.
    let bytes: Uint8Array;
    try {
        bytes = await anatomy.imageNode.exportAsync({ format: 'PNG' });
    } catch (err) {
        const reason = `Не удалось экспортировать изображение: ${err instanceof Error ? err.message : String(err)}`;
        figma.notify(reason);
        postToUI({ type: 'ERROR', message: reason });
        return;
    }

    postToUI({ type: 'IMAGE_BYTES', bytes });
}

// ── Перекраска ─────────────────────────────────────────────────────────────────
/** Применяет гармонию к закешированным полоскам по закешированной палитре. */
function recolor(harmony: HarmonyId): void {
    if (!cachedPalette) {
        const reason = 'Палитра ещё не извлечена. Дождитесь её готовности и повторите';
        figma.notify(reason);
        return;
    }
    if (!cachedStripes) {
        const reason = 'Полоски не собраны. Перевыделите баннер с нужной анатомией';
        figma.notify(reason);
        return;
    }

    const seed = hashPalette(cachedPalette);
    const rng = mulberry32(seed);

    // Читаем актуальные стопы на момент перекраски и строим модель ядра.
    const stripeMap = buildStripeMap(cachedStripes);
    const recolored = applyHarmony(harmony, cachedPalette, stripeMap, rng, { baseMap: BASE_MAP });

    writeStops(cachedStripes, recolored);

    // Ретинт фонового градиента под доминанту палитры (palette[0]).
    // Best-effort: если фона нет — молча пропускаем (полоски уже перекрашены).
    if (cachedBackground && cachedPalette.length > 0) {
        const dominant = cachedPalette[0];
        const bgStops = readGradientStops(cachedBackground.node, cachedBackground.fillIndex);
        const retinted = retintBackground(dominant, bgStops);
        writeGradientStops(cachedBackground.node, cachedBackground.fillIndex, retinted);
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
        case 'PALETTE':
            // main кеширует палитру (решение MVP).
            cachedPalette = msg.palette;
            break;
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
