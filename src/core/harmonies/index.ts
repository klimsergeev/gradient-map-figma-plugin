// Реестр гармоний (MVP: только Analogous + Complementary).
// Исходник js/harmonies/index.js дополнительно регистрировал brand,
// monochromatic, triadic, tetradic, splitComplementary — НЕ переносим
// (вне скоупа MVP, см. CLAUDE.md «Гармонии MVP»).

import { applyAnalogous } from './analogous.js';
import { applyComplementary } from './complementary.js';
import { StripeEntry } from './_rotational.js';

export type HarmonyId = 'analogous' | 'complementary';

export type HarmonyApply = (
    palette: string[],
    stripeMap: StripeEntry[],
    rng: () => number,
    options?: { baseMap?: readonly number[] },
) => StripeEntry[];

export const HARMONIES: Record<HarmonyId, { label: string; apply: HarmonyApply }> = {
    analogous: { label: 'Analogous', apply: applyAnalogous },
    complementary: { label: 'Complementary', apply: applyComplementary },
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

export { applyAnalogous, applyComplementary };
export type { StripeEntry, Stop } from './_rotational.js';
