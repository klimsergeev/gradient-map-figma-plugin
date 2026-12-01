// Main thread (sandbox): доступ к Figma API, без DOM.
// Детекция обложки, exportAsync(PNG) → UI, приём/кеш палитры, перекраска
// полосок и фона по выбранной гармонии (анатомия пересобирается на момент клика).

import type { MainToUI, UIToMain, HarmonyId } from '../shared/types.js';
import { applyHarmony } from '../core/harmonies/index.js';
import { hashPalette, mulberry32, DISTRIBUTIONS } from '../core/color-utils.js';
import { retintBackground } from '../core/background.js';
import { darkestStopColor } from '../core/dark-tint.js';
import {
    detectTarget,
    buildStripeMap,
    writeStops,
    readGradientStops,
    writeGradientStops,
    writeSolidColor,
} from './adapter.js';

// baseMap по типу обложки.
// Десктоп — `mix` (11 элементов).
const BASE_MAP_DESKTOP = DISTRIBUTIONS.mix.map;
// Мобайл — `[0,1,2,3,4,0]` (6 элементов, раскладка цвет→стоп «BG»).
const BASE_MAP_MOBILE: readonly number[] = [0, 1, 2, 3, 4, 0];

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

// ── Состояние сессии (main хранит только палитру) ─────────────────────────────
// Палитру кешируем в main: UI шлёт только { harmony } на RECOLOR.
// Анатомию НЕ кешируем: ноды могут быть удалены/заменены до клика, поэтому
// перекраска заново детектирует выделение (детекция синхронная и дешёвая).
let cachedPalette: string[] | null = null;
// Номер последней детекции. Экспорт и извлечение палитры асинхронны: результат
// для устаревшего выделения (номер ≠ текущему) отбрасывается.
let requestId = 0;

// ── Детекция + сбор анатомии + экспорт пикселей ───────────────────────────────
/**
 * Структурная детекция цели (по анатомии), экспорт изображения в PNG и
 * отправка байтов в UI. Любой отказ — сообщение только в UI-панель (postToUI
 * ERROR/NO_IMAGE), без тоста figma.notify, + ранний выход.
 * Детекция синхронная, async только у экспорта.
 */
async function detectAndExport(): Promise<void> {
    cachedPalette = null;
    const myRequest = ++requestId;

    const det = detectTarget();
    if (!det.ok) {
        // Отсутствие изображения — отдельное состояние UI (NO_IMAGE).
        postToUI(det.noImage ? { type: 'NO_IMAGE' } : { type: 'ERROR', message: det.reason });
        return;
    }

    const anatomy = det.anatomy;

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
        bytes = await anatomy.imageNode.exportAsync(exportSettings);
    } catch (err) {
        if (myRequest !== requestId) return; // выделение уже сменилось
        const reason = `Не удалось экспортировать изображение: ${err instanceof Error ? err.message : String(err)}`;
        postToUI({ type: 'ERROR', message: reason });
        return;
    }
    if (myRequest !== requestId) return; // выделение уже сменилось

    postToUI({ type: 'IMAGE_BYTES', bytes, requestId: myRequest });
}

// ── Перекраска ─────────────────────────────────────────────────────────────────
/** Применяет гармонию к анатомии выделения на момент клика по закешированной палитре. */
function recolor(harmony: HarmonyId): void {
    if (!cachedPalette) {
        const reason = 'Палитра ещё не извлечена. Дождитесь её готовности и повторите';
        figma.notify(reason);
        return;
    }

    // Анатомия на момент клика: ноды могли быть удалены/заменены после детекции.
    // Отказ — в UI-панель, как при выделении.
    const det = detectTarget();
    if (!det.ok) {
        postToUI(det.noImage ? { type: 'NO_IMAGE' } : { type: 'ERROR', message: det.reason });
        return;
    }
    const { stripes, kind, background } = det.anatomy;

    const seed = hashPalette(cachedPalette);
    const rng = mulberry32(seed);

    // baseMap по типу обложки (desktop: 11 элементов `mix`; mobile: 6 элементов).
    const baseMap = kind === 'mobile' ? BASE_MAP_MOBILE : BASE_MAP_DESKTOP;

    // Читаем актуальные стопы на момент перекраски и строим модель ядра.
    const stripeMap = buildStripeMap(stripes);
    const recolored = applyHarmony(harmony, cachedPalette, stripeMap, rng, { baseMap });

    writeStops(stripes, recolored);

    // Ретинт фона. Best-effort: если фона нет — молча пропускаем (полоски уже
    // перекрашены).
    if (background) {
        if (background.kind === 'gradient') {
            // Десктоп: один градиентный фон корня — ретинт под доминанту палитры
            // (palette[0]). Требует непустую палитру (для dominant).
            if (cachedPalette.length > 0) {
                const dominant = cachedPalette[0];
                const bg = background.target;
                const bgStops = readGradientStops(bg.node, bg.fillIndex);
                const retinted = retintBackground(dominant, bgStops);
                writeGradientStops(bg.node, bg.fillIndex, retinted);
            }
        } else {
            // Мобайл: все 5 SOLID-таргетов (корень + «Branding» + 3 солида диммеров)
            // красим в ОДИН цвет — самый тёмный стоп уже перекрашенных градиентов
            // «BG». Так все зоны фона получают единый тёмный тон (= тёмный край
            // заливки), а не каждый свою светлоту. dark — rgb 0..255 → /255 → 0..1.
            const dark = darkestStopColor(recolored);
            const darkSolid = { r: dark.r / 255, g: dark.g / 255, b: dark.b / 255 };

            for (const t of background.targets) {
                writeSolidColor(t.node, t.fillIndex, darkSolid);
            }
        }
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
            // main кеширует палитру только последней детекции.
            if (msg.requestId === requestId) cachedPalette = msg.palette;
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
