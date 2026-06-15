// Unit на чистую логику маппинга мобильной обложки: 6 полосок `Line`
// (порядковый index 0..5) → baseMap `[0,1,2,3,4,0]` → цвет палитры по индексу.
//
// baseMap мобайла зафиксирован в src/main/code.ts (BASE_MAP_MOBILE). Здесь
// дублируем его значение как контракт и проверяем механику маппинга через ядро
// (applyHarmony принимает 6-элементный baseMap; index полоски → baseMap[index]).
// monochromatic не вращает hue (только L-jitter) → hue стопа == hue выбранного
// цвета палитры, что доказывает корректность выбора цвета по индексу.

import { describe, it, expect } from 'vitest';
import { hashPalette, mulberry32, hexToHsl, rgbToHsl } from './color-utils.js';
import { applyHarmony } from './harmonies/index.js';
import type { Stop, StripeEntry } from './harmonies/index.js';

// Контракт baseMap мобайла (значение-в-значение из src/main/code.ts).
const BASE_MAP_MOBILE: readonly number[] = [0, 1, 2, 3, 4, 0];
const EXPECTED_LINES = 6;

// 5 заведомо различимых по hue цветов (чтобы маппинг index→цвет был наблюдаем).
const PALETTE = ['#e63946', '#457b9d', '#2a9d8f', '#f4a261', '#8d99ae'];

function mkStop(position: number, a = 1): Stop {
    return { position, rgb: { r: 7, g: 7, b: 7 }, a };
}

// 6 полосок с порядковым index 0..5 (как собирает collectAnatomyMobile).
function mkMobileStripeMap(): StripeEntry[] {
    const map: StripeEntry[] = [];
    for (let i = 0; i < EXPECTED_LINES; i++) {
        map.push({ index: i, stops: [mkStop(0), mkStop(1)] });
    }
    return map;
}

function rngFor(palette: string[]): () => number {
    return mulberry32(hashPalette(palette));
}

function hueDiff(a: number, b: number): number {
    return Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
}

describe('мобильный baseMap [0,1,2,3,4,0]', () => {
    it('состоит из 6 элементов в диапазоне индексов палитры 0..4', () => {
        expect(BASE_MAP_MOBILE.length).toBe(EXPECTED_LINES);
        for (const idx of BASE_MAP_MOBILE) {
            expect(idx).toBeGreaterThanOrEqual(0);
            expect(idx).toBeLessThanOrEqual(4);
        }
    });

    it('полоска index i красится в цвет palette[baseMap[i]] (hue совпадает)', () => {
        // monochromatic: hue базы не вращается → hue стопа ≈ hue выбранного цвета.
        const out = applyHarmony('monochromatic', PALETTE, mkMobileStripeMap(), rngFor(PALETTE), {
            baseMap: BASE_MAP_MOBILE,
        });
        expect(out.length).toBe(EXPECTED_LINES);
        out.forEach((stripe) => {
            const baseIdx = BASE_MAP_MOBILE[stripe.index];
            const baseH = hexToHsl(PALETTE[baseIdx]).h;
            stripe.stops.forEach((stop) => {
                const { h } = rgbToHsl(stop.rgb.r, stop.rgb.g, stop.rgb.b);
                // Допуск на round-trip hsl→rgb→hsl + L-jitter.
                expect(hueDiff(h, baseH)).toBeLessThan(4);
            });
        });
    });

    it('первая и последняя полоски (baseMap=0) красятся в один цвет palette[0]', () => {
        const out = applyHarmony('monochromatic', PALETTE, mkMobileStripeMap(), rngFor(PALETTE), {
            baseMap: BASE_MAP_MOBILE,
        });
        const dom = hexToHsl(PALETTE[0]).h;
        const first = rgbToHsl(out[0].stops[0].rgb.r, out[0].stops[0].rgb.g, out[0].stops[0].rgb.b).h;
        const last = rgbToHsl(out[5].stops[0].rgb.r, out[5].stops[0].rgb.g, out[5].stops[0].rgb.b).h;
        expect(hueDiff(first, dom)).toBeLessThan(4);
        expect(hueDiff(last, dom)).toBeLessThan(4);
    });

    it('детерминизм: одна палитра → идентичный результат', () => {
        const a = applyHarmony('analogous', PALETTE, mkMobileStripeMap(), rngFor(PALETTE), {
            baseMap: BASE_MAP_MOBILE,
        });
        const b = applyHarmony('analogous', PALETTE, mkMobileStripeMap(), rngFor(PALETTE), {
            baseMap: BASE_MAP_MOBILE,
        });
        expect(a).toEqual(b);
    });
});
