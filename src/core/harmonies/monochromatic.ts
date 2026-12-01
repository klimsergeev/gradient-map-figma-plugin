// Monochromatic: hue фиксирован, варьируются L (+20/+15 светлый край, −8 тёмный)
// и синхронно S (±10/±5). Тёмные стопы менее насыщенные (естественная тень).
// Jitter ±3% по L на полоску.
// Порт из исходника js/harmonies/monochromatic.js; отличие — затемнение
// ограничено −8 (в исходнике −20/−15), светлая сторона без изменений.

import { applyRotationalHarmony, StripeEntry, RotationalOptions } from './_rotational.js';

const L_VARIANTS_3 = [
    [-8,   0,  20],
    [20,   0,  -8],
];
const S_VARIANTS_3 = [
    [-10,   0,  10],
    [ 10,   0, -10],
];
const L_VARIANTS_2 = [
    [-8,  15],
    [15,  -8],
];
const S_VARIANTS_2 = [
    [-5,  5],
    [ 5, -5],
];

export function applyMonochromatic(
    palette: string[],
    stripeMap: StripeEntry[],
    rng: () => number,
    options: { baseMap?: readonly number[] } = {},
): StripeEntry[] {
    const opts: RotationalOptions = {
        offsets3Variants: [[0, 0, 0]],
        offsets2: [0, 0],
        lDeltas3: L_VARIANTS_3,
        lDeltas2: L_VARIANTS_2,
        sDeltas3: S_VARIANTS_3,
        sDeltas2: S_VARIANTS_2,
        baseMap: options.baseMap,
        jitter: 3,
        jitterMode: 'lightness',
    };
    return applyRotationalHarmony(palette, stripeMap, rng, opts);
}
