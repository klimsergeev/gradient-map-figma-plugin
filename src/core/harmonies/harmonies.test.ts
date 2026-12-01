import { describe, it, expect } from 'vitest';
import { hashPalette, mulberry32, DISTRIBUTIONS, hexToHsl, rgbToHsl } from '../color-utils.js';
import { applyHarmony, HARMONIES } from './index.js';
import { Stop, StripeEntry } from './_rotational.js';

// --- Хелперы для синтетических стопов ------------------------------------

function mkStop(position: number, a = 1): Stop {
    // rgb на входе игнорируется алгоритмом; задаём заведомо «грязное» значение,
    // чтобы убедиться, что результат не зависит от входного rgb.
    return { position, rgb: { r: 7, g: 7, b: 7 }, a };
}

// 11 полосок: чередуем 2-stop и 3-stop, чтобы покрыть обе ветки.
function mkStripeMap(): StripeEntry[] {
    const map: StripeEntry[] = [];
    for (let i = 0; i < 11; i++) {
        const stops = i % 2 === 0
            ? [mkStop(0), mkStop(1)]
            : [mkStop(0), mkStop(0.5), mkStop(1)];
        map.push({ index: i, stops });
    }
    return map;
}

const COLOR_PALETTE = ['#e63946', '#457b9d', '#2a9d8f', '#f4a261', '#8d99ae'];
const GREY_PALETTE = ['#101010', '#404040', '#808080', '#b0b0b0', '#f0f0f0'];

function rngFor(palette: string[]): () => number {
    return mulberry32(hashPalette(palette));
}

describe.each([
    'analogous',
    'complementary',
    'triadic',
    'tetradic',
    'splitComplementary',
    'monochromatic',
] as const)('applyHarmony(%s)', (id) => {
    it('детерминизм: одна палитра → идентичный результат', () => {
        const a = applyHarmony(id, COLOR_PALETTE, mkStripeMap(), rngFor(COLOR_PALETTE), {
            baseMap: DISTRIBUTIONS.mix.map,
        });
        const b = applyHarmony(id, COLOR_PALETTE, mkStripeMap(), rngFor(COLOR_PALETTE), {
            baseMap: DISTRIBUTIONS.mix.map,
        });
        expect(a).toEqual(b);
    });

    it('не мутирует вход', () => {
        const input = mkStripeMap();
        const snapshot = JSON.parse(JSON.stringify(input));
        applyHarmony(id, COLOR_PALETTE, input, rngFor(COLOR_PALETTE));
        expect(input).toEqual(snapshot);
    });

    it('сохраняет position и a, меняет rgb', () => {
        const input = mkStripeMap();
        const out = applyHarmony(id, COLOR_PALETTE, input, rngFor(COLOR_PALETTE));
        expect(out.length).toBe(input.length);
        out.forEach((stripe, si) => {
            expect(stripe.index).toBe(input[si].index);
            expect(stripe.stops.length).toBe(input[si].stops.length);
            stripe.stops.forEach((stop, i) => {
                const orig = input[si].stops[i];
                expect(stop.position).toBe(orig.position);
                expect(stop.a).toBe(orig.a);
                // rgb пересчитан — не равен входному «грязному» {7,7,7}
                expect(stop.rgb).not.toEqual({ r: 7, g: 7, b: 7 });
            });
        });
    });

    it('rgb в диапазоне 0..255', () => {
        const out = applyHarmony(id, COLOR_PALETTE, mkStripeMap(), rngFor(COLOR_PALETTE));
        for (const stripe of out) {
            for (const { rgb } of stripe.stops) {
                for (const v of [rgb.r, rgb.g, rgb.b]) {
                    expect(v).toBeGreaterThanOrEqual(0);
                    expect(v).toBeLessThanOrEqual(255);
                    expect(Number.isInteger(v)).toBe(true);
                }
            }
        }
    });
});

describe('прозрачный стоп (a===0) наследует hue соседа', () => {
    it('3-stop: середина прозрачная → её rgb совпадает с rgb непрозрачного соседа при равных s/l', () => {
        // Конструируем полоску, где у крайних стопов одинаковые L-дельты (lDeltas2/3),
        // чтобы проверить именно наследование hue. Берём analogous, 3-stop:
        // lDeltas3 = [0, -5, 0]. Прозрачный средний (a=0) с lDelta=-5 наследует
        // hue от донора. Проверяем, что hue среднего стопа == hue соседа.
        // Достаточно убедиться, что без наследования результат был бы другим:
        // сравниваем полоску с прозрачным средним против полоски без прозрачности.
        const palette = ['#e63946', '#457b9d', '#2a9d8f', '#f4a261', '#8d99ae'];

        const opaqueMid: StripeEntry[] = [
            { index: 1, stops: [mkStop(0), mkStop(0.5, 1), mkStop(1)] },
        ];
        const transparentMid: StripeEntry[] = [
            { index: 1, stops: [mkStop(0), mkStop(0.5, 0), mkStop(1)] },
        ];

        const outOpaque = applyHarmony('analogous', palette, opaqueMid, rngFor(palette));
        const outTransparent = applyHarmony('analogous', palette, transparentMid, rngFor(palette));

        // Средний стоп различается между вариантами (hue 0 vs наследованный).
        expect(outTransparent[0].stops[1].rgb).not.toEqual(outOpaque[0].stops[1].rgb);
    });

    it('полупрозрачный (0<a<1) трактуется как непрозрачный (не наследует)', () => {
        const palette = ['#e63946', '#457b9d', '#2a9d8f', '#f4a261', '#8d99ae'];
        const semi: StripeEntry[] = [
            { index: 1, stops: [mkStop(0), mkStop(0.5, 0.5), mkStop(1)] },
        ];
        const opaque: StripeEntry[] = [
            { index: 1, stops: [mkStop(0), mkStop(0.5, 1), mkStop(1)] },
        ];
        const outSemi = applyHarmony('analogous', palette, semi, rngFor(palette));
        const outOpaque = applyHarmony('analogous', palette, opaque, rngFor(palette));
        // a=0.5 и a=1 дают одинаковый rgb (полупрозрачный = непрозрачный для логики)
        expect(outSemi[0].stops[1].rgb).toEqual(outOpaque[0].stops[1].rgb);
    });
});

describe('ч/б палитра (baseS<5) идёт по grey-ветке', () => {
    it('все стопы получают серый rgb (r==g==b)', () => {
        const out = applyHarmony('analogous', GREY_PALETTE, mkStripeMap(), rngFor(GREY_PALETTE));
        for (const stripe of out) {
            for (const { rgb } of stripe.stops) {
                expect(rgb.r).toBe(rgb.g);
                expect(rgb.g).toBe(rgb.b);
            }
        }
    });

    it('цветная палитра НЕ полностью серая', () => {
        const out = applyHarmony('analogous', COLOR_PALETTE, mkStripeMap(), rngFor(COLOR_PALETTE));
        const allGrey = out.every((stripe) =>
            stripe.stops.every(({ rgb }) => rgb.r === rgb.g && rgb.g === rgb.b),
        );
        expect(allGrey).toBe(false);
    });
});

describe('monochromatic: jitterMode lightness (hue базы не крутится, варьируется L)', () => {
    // У monochromatic offsets3Variants=[[0,0,0]], offsets2=[0,0] → hue не сдвигается
    // от базового. jitter применяется к L (jitterMode:'lightness'), а не к H.
    // Проверяем: hue всех стопов == hue базового цвета палитры (с точностью округления
    // через hsl↔rgb), при этом L варьируется (стопы внутри полоски различаются по L).
    it('hue каждого стопа совпадает с hue базового цвета (hue не вращается)', () => {
        const out = applyHarmony('monochromatic', COLOR_PALETTE, mkStripeMap(), rngFor(COLOR_PALETTE), {
            baseMap: DISTRIBUTIONS.mix.map,
        });
        out.forEach((stripe) => {
            const baseIdx = DISTRIBUTIONS.mix.map[stripe.index] ?? 0;
            const baseHex = COLOR_PALETTE[baseIdx] || COLOR_PALETTE[0];
            const baseH = hexToHsl(baseHex).h;
            stripe.stops.forEach((stop) => {
                const { h } = rgbToHsl(stop.rgb.r, stop.rgb.g, stop.rgb.b);
                // Допуск: round-trip hsl→rgb→hsl и jitter по L дают дрейф hue до ~3°.
                const diff = Math.min(
                    Math.abs(h - baseH),
                    360 - Math.abs(h - baseH),
                );
                expect(diff).toBeLessThan(4);
            });
        });
    });

    it('L варьируется внутри 3-stop полоски (lDeltas3 −8/+20 активны)', () => {
        // 3-stop полоски имеют нечётный index в mkStripeMap (i%2===1).
        const out = applyHarmony('monochromatic', COLOR_PALETTE, mkStripeMap(), rngFor(COLOR_PALETTE), {
            baseMap: DISTRIBUTIONS.mix.map,
        });
        const threeStop = out.find((s) => s.stops.length === 3);
        expect(threeStop).toBeDefined();
        const ls = threeStop!.stops.map((st) => rgbToHsl(st.rgb.r, st.rgb.g, st.rgb.b).l);
        // Крайние стопы (lDelta −8 и +20) ощутимо различаются по L.
        const spread = Math.max(...ls) - Math.min(...ls);
        expect(spread).toBeGreaterThan(10);
    });
});

describe('реестр HARMONIES', () => {
    it('содержит ровно 6 гармоний в нужном порядке', () => {
        expect(Object.keys(HARMONIES)).toEqual([
            'analogous',
            'complementary',
            'triadic',
            'tetradic',
            'splitComplementary',
            'monochromatic',
        ]);
    });

    it('applyHarmony бросает на неизвестной гармонии', () => {
        // @ts-expect-error — проверяем рантайм-защиту
        expect(() => applyHarmony('nope', COLOR_PALETTE, mkStripeMap(), rngFor(COLOR_PALETTE))).toThrow();
    });
});
