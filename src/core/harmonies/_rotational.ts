// Общий движок для «поворотных» гармоний (analogous, complementary).
// Порт из исходника
// `/Users/sergeiklimenko/Cursor Projects/gradient-map/js/harmonies/_rotational.js`
// значение-в-значение по всем порогам/амплитудам.
//
// Главное отличие от исходника: вместо SVG `<stop>` работаем с абстрактной
// моделью стопа `Stop = { position, rgb, a }`. Алгоритм на входе читает из
// стопа только прозрачность `a` (как исходник читал только `stop-opacity`);
// цвет стопа исходник перезаписывал целиком из палитры, поэтому входной `rgb`
// в расчёте не участвует. На выходе возвращаем НОВЫЕ стопы: `position` и `a`
// сохраняем как у входного, `rgb` — пересчитанный (0..255). Вход не мутируем.
//
// Правило прозрачности (CLAUDE.md / исходник _rotational.js:122-138):
//   стоп с `a === 0` наследует hue ближайшего непрозрачного соседа;
//   полупрозрачные (0 < a < 1) считаются непрозрачными (строгое `!== 0`).

import { DISTRIBUTIONS, hexToHsl, hslToRgb, clampSL, RGB } from '../color-utils.js';

const DEFAULT_BASE_MAP = DISTRIBUTIONS.mix.map;
const JITTER_DEFAULT = 10;
const JITTER_NEIGHBOR_MIN_HUE = 5;
const JITTER_NEIGHBOR_MIN_LIGHTNESS = 1.5;
const JITTER_MAX_RETRIES = 5;

// Абстрактная модель стопа (замена SVGStopElement).
export interface Stop {
    position: number; // 0..1, сохраняется без изменений
    rgb: RGB; // 0..255; на входе игнорируется алгоритмом, на выходе пересчитан
    a: number; // 0..1, прозрачность; сохраняется без изменений
}

// Полоска = упорядоченный массив стопов + её индекс (для baseMap).
export interface StripeEntry {
    index: number;
    stops: Stop[];
}

export interface RotationalOptions {
    offsets3Variants?: number[] | number[][];
    offsets2?: number[] | number[][];
    offsets2Variants?: number[][];
    lDeltas3?: number[] | number[][];
    lDeltas2?: number[] | number[][];
    sDeltas3?: number[] | number[][];
    sDeltas2?: number[] | number[][];
    baseMap?: readonly number[];
    jitter?: number;
    jitterMode?: 'hue' | 'lightness';
}

// Обёртка «плоский массив → массив из одного варианта». Если уже multi-variant
// (массив массивов), возвращаем как есть.
function toVariants(
    value: number[] | number[][] | undefined | null,
    fallback: number[][],
): number[][] {
    if (value === undefined || value === null) return fallback;
    if (Array.isArray(value) && value.length > 0 && Array.isArray(value[0])) {
        return value as number[][];
    }
    return [value as number[]];
}

/**
 * Чистая функция: на вход палитра(5) + массив полосок (каждая = массив стопов)
 * + seeded RNG + опции гармонии. На выход — НОВЫЙ массив полосок с новыми
 * стопами (вход не мутируется). Адаптер (задача 5) сам применит к Figma-нодам.
 */
export function applyRotationalHarmony(
    palette: string[],
    stripeMap: StripeEntry[],
    rng: () => number,
    options: RotationalOptions,
): StripeEntry[] {
    const {
        offsets3Variants,
        offsets2,
        offsets2Variants,
        lDeltas3,
        lDeltas2,
        sDeltas3,
        sDeltas2,
        baseMap = DEFAULT_BASE_MAP,
        jitter: jitterAmp = JITTER_DEFAULT,
        jitterMode = 'hue',
    } = options;

    const offs3V = toVariants(offsets3Variants, [[0, 0, 0]]);
    const offs2V = toVariants(offsets2Variants ?? offsets2, [[0, 0]]);
    const l3V = toVariants(lDeltas3, [[0, -5, 0]]);
    const l2V = toVariants(lDeltas2, [[0, 0]]);
    const s3V = toVariants(sDeltas3, [[0, 0, 0]]);
    const s2V = toVariants(sDeltas2, [[0, 0]]);

    const neighborMin =
        jitterMode === 'lightness'
            ? JITTER_NEIGHBOR_MIN_LIGHTNESS
            : JITTER_NEIGHBOR_MIN_HUE;

    const prevJitterByBase = new Map<number, number>();

    return stripeMap.map((entry) => {
        const baseIdx = baseMap[entry.index] ?? 0;
        const baseHex = palette[baseIdx] || palette[0];
        const { h: baseH, s: baseS, l: baseL } = hexToHsl(baseHex);

        // jitter: избегаем близости с соседним той же base (max 5 попыток)
        let jitter = 0;
        for (let attempt = 0; attempt < JITTER_MAX_RETRIES; attempt++) {
            jitter = (rng() * 2 - 1) * jitterAmp;
            const prev = prevJitterByBase.get(baseIdx);
            if (prev === undefined || Math.abs(jitter - prev) >= neighborMin) break;
        }
        prevJitterByBase.set(baseIdx, jitter);

        const stops = entry.stops;
        const count = stops.length;

        // Выбор варианта — один и тот же индекс для hue/L/S, чтобы синхронизировать
        // (важно для mono: тёмные стопы должны быть менее насыщенными).
        let hueOffsets: number[];
        let lDeltas: number[];
        let sDeltas: number[];
        if (count === 3) {
            const variantIdx = offs3V.length > 1 ? Math.floor(rng() * offs3V.length) : 0;
            hueOffsets = offs3V[variantIdx];
            lDeltas = l3V[variantIdx % l3V.length];
            sDeltas = s3V[variantIdx % s3V.length];
        } else {
            const variantIdx = offs2V.length > 1 ? Math.floor(rng() * offs2V.length) : 0;
            hueOffsets = offs2V[variantIdx];
            lDeltas = l2V[variantIdx % l2V.length];
            sDeltas = s2V[variantIdx % s2V.length];
        }

        // Jitter mode: hue — добавляется к H, lightness — к baseL целиком.
        const hueJitter = jitterMode === 'hue' ? jitter : 0;
        const lJitter = jitterMode === 'lightness' ? jitter : 0;

        const isGray = baseS < 5;
        const targets: HSLTarget[] = hueOffsets.map((off, i) => {
            if (isGray) {
                const l = Math.max(15, Math.min(85, baseL + lDeltas[i] + lJitter));
                return { h: 0, s: 0, l };
            }
            const h = baseH + off + hueJitter;
            const { s, l } = clampSL(baseS + sDeltas[i], baseL + lDeltas[i] + lJitter);
            return { h, s, l };
        });

        // Прозрачные стопы наследуют hue от ближайшего непрозрачного.
        // Прозрачность = a (исходник читал stop-opacity). Строгое `!== 0`:
        // полупрозрачные (0 < a < 1) трактуются как непрозрачные.
        const opacities = stops.map((s) => s.a);

        for (let i = 0; i < count; i++) {
            if (opacities[i] !== 0) continue;
            let donor = -1;
            for (let d = 1; d < count; d++) {
                if (i - d >= 0 && opacities[i - d] !== 0) {
                    donor = i - d;
                    break;
                }
                if (i + d < count && opacities[i + d] !== 0) {
                    donor = i + d;
                    break;
                }
            }
            if (donor >= 0) targets[i].h = targets[donor].h;
        }

        // Сборка новых стопов: position/a сохраняем, rgb пересчитываем.
        const newStops: Stop[] = stops.map((stop, i) => {
            const { h, s, l } = targets[i];
            const rgb = hslToRgb(h, s, l);
            return { position: stop.position, rgb, a: stop.a };
        });

        return { index: entry.index, stops: newStops };
    });
}

interface HSLTarget {
    h: number;
    s: number;
    l: number;
}
