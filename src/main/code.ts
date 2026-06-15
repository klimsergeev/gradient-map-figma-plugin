// Main thread (sandbox): доступ к Figma API, без DOM.
// Задача 5 — Figma-адаптер: детекция инстанса, exportAsync(PNG) → UI,
// приём/кеш палитры, перекраска gradientStops по выбранной гармонии.

import type { MainToUI, UIToMain, HarmonyId } from '../shared/types.js';
import { applyHarmony } from '../core/harmonies/index.js';
import { hashPalette, mulberry32, DISTRIBUTIONS } from '../core/color-utils.js';
import { retintBackground } from '../core/background.js';
import { retintSolid } from '../core/solid.js';
import {
    detectTarget,
    buildStripeMap,
    writeStops,
    readGradientStops,
    writeGradientStops,
    readSolidColor,
    writeSolidColor,
    type StripeNode,
    type BackgroundPlan,
} from './adapter.js';

// baseMap по типу обложки.
// Десктоп — `mix` (11 элементов, CLAUDE.md «Distribution убран»).
const BASE_MAP_DESKTOP = DISTRIBUTIONS.mix.map;
// Мобайл — дефолт `[0,1,2,3,4,0]` (6 элементов; раскладку цвет→полоска
// дизайнер может уточнить позже, см. plan-mobile-cover-anatomy.md).
const BASE_MAP_MOBILE: readonly number[] = [0, 1, 2, 3, 4, 0];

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
// Тип обложки (определяет baseMap полосок и тип ретинта фона).
let cachedKind: 'desktop' | 'mobile' | null = null;
// План перекраски фона (gradient — десктоп; solid-таргеты — мобайл; может отсутствовать).
let cachedBackground: BackgroundPlan | null = null;

/** Сброс кеша (новая попытка детекции). */
function resetCache(): void {
    cachedPalette = null;
    cachedStripes = null;
    cachedKind = null;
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
    cachedKind = anatomy.kind;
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
    if (!cachedStripes || !cachedKind) {
        const reason = 'Полоски не собраны. Перевыделите обложку с нужной анатомией';
        figma.notify(reason);
        return;
    }

    const seed = hashPalette(cachedPalette);
    const rng = mulberry32(seed);

    // baseMap по типу обложки (desktop: 11 элементов `mix`; mobile: 6 элементов).
    const baseMap = cachedKind === 'mobile' ? BASE_MAP_MOBILE : BASE_MAP_DESKTOP;

    // Читаем актуальные стопы на момент перекраски и строим модель ядра.
    const stripeMap = buildStripeMap(cachedStripes);
    const recolored = applyHarmony(harmony, cachedPalette, stripeMap, rng, { baseMap });

    writeStops(cachedStripes, recolored);

    // Ретинт фона под доминанту палитры (palette[0]).
    // Best-effort: если фона нет — молча пропускаем (полоски уже перекрашены).
    if (cachedBackground && cachedPalette.length > 0) {
        const dominant = cachedPalette[0];
        if (cachedBackground.kind === 'gradient') {
            // Десктоп: один градиентный фон корня.
            const bg = cachedBackground.target;
            const bgStops = readGradientStops(bg.node, bg.fillIndex);
            const retinted = retintBackground(dominant, bgStops);
            writeGradientStops(bg.node, bg.fillIndex, retinted);
        } else {
            // Мобайл: список SOLID-таргетов (корень + Image + Color).
            for (const t of cachedBackground.targets) {
                const solid = readSolidColor(t.node, t.fillIndex);
                const retinted = retintSolid(dominant, solid);
                writeSolidColor(t.node, t.fillIndex, retinted);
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
