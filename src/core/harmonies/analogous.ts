// Analogous harmony: base ±25° (3-stop) / ±15° (2-stop) + jitter ±10° на полоску.
// Порт из исходника js/harmonies/analogous.js значение-в-значение.

import { applyRotationalHarmony, StripeEntry, RotationalOptions } from './_rotational.js';

const ANGLE_3 = 25;
const ANGLE_2 = 15;

export function applyAnalogous(
    palette: string[],
    stripeMap: StripeEntry[],
    rng: () => number,
    options: { baseMap?: readonly number[] } = {},
): StripeEntry[] {
    const opts: RotationalOptions = {
        offsets3Variants: [[-ANGLE_3, 0, +ANGLE_3]],
        offsets2: [-ANGLE_2, +ANGLE_2],
        lDeltas3: [0, -5, 0],
        lDeltas2: [0, 0],
        baseMap: options.baseMap,
    };
    return applyRotationalHarmony(palette, stripeMap, rng, opts);
}
