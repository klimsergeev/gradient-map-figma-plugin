// Реестр гармоний: 6 гармоний (Analogous, Complementary, Triadic, Tetradic,
// Split-Complementary, Monochromatic). Конфиги портированы из исходника
// js/harmonies/*.js значение-в-значение. Brand (восстановление оригинала) —
// вне скоупа, не переносим (см. CLAUDE.md «Гармонии MVP»).

import { applyAnalogous } from './analogous.js';
import { applyComplementary } from './complementary.js';
import { applyTriadic } from './triadic.js';
import { applyTetradic } from './tetradic.js';
import { applySplitComplementary } from './splitComplementary.js';
import { applyMonochromatic } from './monochromatic.js';
import { StripeEntry } from './_rotational.js';

export type HarmonyId =
    | 'analogous'
    | 'complementary'
    | 'triadic'
    | 'tetradic'
    | 'splitComplementary'
    | 'monochromatic';

export type HarmonyApply = (
    palette: string[],
    stripeMap: StripeEntry[],
    rng: () => number,
    options?: { baseMap?: readonly number[] },
) => StripeEntry[];

export const HARMONIES: Record<HarmonyId, { label: string; apply: HarmonyApply }> = {
    analogous: { label: 'Analogous', apply: applyAnalogous },
    complementary: { label: 'Complementary', apply: applyComplementary },
    triadic: { label: 'Triadic', apply: applyTriadic },
    tetradic: { label: 'Tetradic', apply: applyTetradic },
    splitComplementary: { label: 'Split-Complementary', apply: applySplitComplementary },
    monochromatic: { label: 'Monochromatic', apply: applyMonochromatic },
};

/**
 * Фасад: применить гармонию по id. Чистая функция — возвращает новые полоски.
 */
export function applyHarmony(
    id: HarmonyId,
    palette: string[],
    stripeMap: StripeEntry[],
    rng: () => number,
    options?: { baseMap?: readonly number[] },
): StripeEntry[] {
    const harmony = HARMONIES[id];
    if (!harmony) throw new Error(`Unknown harmony: ${id}`);
    return harmony.apply(palette, stripeMap, rng, options);
}

export {
    applyAnalogous,
    applyComplementary,
    applyTriadic,
    applyTetradic,
    applySplitComplementary,
    applyMonochromatic,
};
export type { StripeEntry, Stop } from './_rotational.js';
