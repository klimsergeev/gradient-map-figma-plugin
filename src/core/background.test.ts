import { describe, it, expect } from 'vitest';
import {
    retintBackground,
    MASTER_BG_MEAN_L,
    BG_DARK_MIN_L,
    BG_LIGHT_MAX_L,
    MASTER_BG_STOPS,
    mobileBackgroundTint,
} from './background.js';
import { hexToHsl, rgbToHsl } from './color-utils.js';
import type { Stop } from './harmonies/index.js';

// Синтетические стопы фонового градиента (rgb 0..255).
// Фон эталонной десктопной обложки — 2 опаковых стопа #640F2A → #DA4126; берём их как образец.
function mkBgStops(): Stop[] {
    return [
        { position: 0, rgb: { r: 0x64, g: 0x0f, b: 0x2a }, a: 1 },
        { position: 1, rgb: { r: 0xda, g: 0x41, b: 0x26 }, a: 1 },
    ];
}

// Допуск на round-trip hsl→rgb→hsl.
const HUE_TOL = 4;

const DOMINANT = '#457b9d'; // насыщенный сине-голубой
const GREY_DOMINANT = '#808080';

describe('retintBackground', () => {
    it('сохраняет position, a и форму ramp; L сдвигается на 0.5 × (L доминанты − M)', () => {
        // Светлая доминанта (L≈67): сдвиг ≈ +15, внутри границ, без клампа.
        const light = '#7fb8d8';
        const input = mkBgStops();
        const out = retintBackground(light, input);
        const lOf = (s: Stop) => rgbToHsl(s.rgb.r, s.rgb.g, s.rgb.b).l;
        const expectedShift = 0.5 * (hexToHsl(light).l - MASTER_BG_MEAN_L);
        const inMean = input.reduce((sum, s) => sum + lOf(s), 0) / input.length;

        expect(out.length).toBe(input.length);
        out.forEach((stop, i) => {
            const orig = input[i];
            expect(stop.position).toBe(orig.position);
            expect(stop.a).toBe(orig.a);
            // Исходный ramp мастера (среднее = M) + единый сдвиг.
            const expectedL = lOf(orig) - inMean + MASTER_BG_MEAN_L + expectedShift;
            expect(Math.abs(lOf(stop) - expectedL)).toBeLessThan(1.5);
        });
    });

    it('идемпотентность: повторная перекраска той же палитрой даёт те же стопы', () => {
        const first = retintBackground(DOMINANT, mkBgStops());
        expect(retintBackground(DOMINANT, first)).toEqual(first);
        // Фон, уже перекрашенный другой палитрой, приводит к тому же результату.
        const viaOther = retintBackground('#e0c040', mkBgStops());
        expect(retintBackground(DOMINANT, viaOther)).toEqual(first);
        const grey = retintBackground(GREY_DOMINANT, mkBgStops());
        expect(retintBackground(GREY_DOMINANT, grey)).toEqual(grey);
    });

    it('границы сдвига: тёмный край не темнее BG_DARK_MIN_L, светлый не светлее BG_LIGHT_MAX_L', () => {
        const lOf = (s: Stop) => rgbToHsl(s.rgb.r, s.rgb.g, s.rgb.b).l;
        // Допуск на квантование rgb.
        const TOL = 0.5;
        // Насыщенные края: чистые #000000/#ffffff — ч/б, у них фон мастера.
        for (const dom of ['#1a0000', '#0a0a1e', '#fff0f0', '#f0f8ff']) {
            const ls = retintBackground(dom, mkBgStops()).map(lOf);
            expect(Math.min(...ls)).toBeGreaterThan(BG_DARK_MIN_L - TOL);
            expect(Math.max(...ls)).toBeLessThan(BG_LIGHT_MAX_L + TOL);
            // Перепад ramp сохранён и у упёршегося в границу сдвига.
            const inLs = mkBgStops().map(lOf);
            const span = Math.max(...inLs) - Math.min(...inLs);
            expect(Math.abs(Math.max(...ls) - Math.min(...ls) - span)).toBeLessThan(1.5);
        }
        // Очень тёмная доминанта упирается в нижнюю границу, очень светлая — в верхнюю.
        expect(Math.min(...retintBackground('#1a0000', mkBgStops()).map(lOf))).toBeCloseTo(BG_DARK_MIN_L, 0);
        expect(Math.max(...retintBackground('#fff0f0', mkBgStops()).map(lOf))).toBeCloseTo(BG_LIGHT_MAX_L, 0);
    });

    it('hue результата совпадает с hue доминанты (для непустой S)', () => {
        const domH = hexToHsl(DOMINANT).h;
        const out = retintBackground(DOMINANT, mkBgStops());
        out.forEach((stop) => {
            const { h } = rgbToHsl(stop.rgb.r, stop.rgb.g, stop.rgb.b);
            const diff = Math.min(Math.abs(h - domH), 360 - Math.abs(h - domH));
            expect(diff).toBeLessThan(HUE_TOL);
        });
    });

    it('ч/б доминанта (S < 5) → бордовый ramp мастера, как фиксированный фон исходника', () => {
        const master = MASTER_BG_STOPS.map((s) => s.rgb);
        for (const dom of [GREY_DOMINANT, '#7d7f81', '#000000', '#ffffff']) {
            // Вход — фон, уже перекрашенный другой палитрой.
            const input = retintBackground(DOMINANT, mkBgStops()).map((s) => ({ ...s, a: 0.9 }));
            const out = retintBackground(dom, input);
            expect(out.map((s) => s.rgb)).toEqual(master);
            out.forEach((s, i) => {
                expect(s.position).toBe(input[i].position);
                expect(s.a).toBe(0.9);
            });
        }
        // Порог: S = 9 (не ч/б) по-прежнему ретинтится от доминанты.
        expect(retintBackground('#8a7f73', mkBgStops()).map((s) => s.rgb)).toEqual([
            { r: 81, g: 74, b: 67 },
            { r: 155, g: 146, b: 135 },
        ]);
    });

    // Снято с кода до ветки ч/б: цветные доминанты дают тот же фон, что и раньше.
    it('цветные доминанты: результат не изменился', () => {
        const pinned: Record<string, [number, number, number][]> = {
            '#457b9d': [[44, 78, 99], [99, 153, 186]],
            '#e0c040': [[142, 118, 23], [227, 198, 81]],
            '#2a9d8f': [[30, 113, 103], [78, 208, 192]],
            '#7fb8d8': [[45, 111, 148], [121, 181, 214]],
            '#c0392b': [[117, 35, 26], [214, 85, 72]],
            '#0a0a1e': [[36, 36, 107], [87, 87, 199]],
        };
        for (const [dom, exp] of Object.entries(pinned)) {
            const rgb = retintBackground(dom, mkBgStops()).map((s) => [s.rgb.r, s.rgb.g, s.rgb.b]);
            expect(rgb).toEqual(exp);
        }
    });

    it('детерминизм: один вход → идентичный выход', () => {
        const a = retintBackground(DOMINANT, mkBgStops());
        const b = retintBackground(DOMINANT, mkBgStops());
        expect(a).toEqual(b);
    });

    it('не мутирует вход', () => {
        const input = mkBgStops();
        const snapshot = JSON.parse(JSON.stringify(input));
        retintBackground(DOMINANT, input);
        expect(input).toEqual(snapshot);
    });

    it('hex доминанты без # обрабатывается так же, как с #', () => {
        const withHash = retintBackground('#457b9d', mkBgStops());
        const without = retintBackground('457b9d', mkBgStops());
        expect(without).toEqual(withHash);
    });
});

describe('mobileBackgroundTint', () => {
    // Эталон снят с пары обложек в Figma: доминанта #fac307 даёт фон десктопа
    // #937203 → #FBCB2A, SOLID-зоны мобайла — #A6820A.
    it('фон десктопной пары в точке 0.18 ramp', () => {
        expect(retintBackground('#fac307', MASTER_BG_STOPS).map((s) => s.rgb)).toEqual([
            { r: 0x93, g: 0x72, b: 0x03 },
            { r: 0xfb, g: 0xcb, b: 0x2a },
        ]);
        expect(mobileBackgroundTint('#fac307')).toEqual({ r: 0xa6, g: 0x82, b: 0x0a });
    });

    it('цветные доминанты: результат не изменился', () => {
        expect(mobileBackgroundTint('#457b9d')).toEqual({ r: 54, g: 92, b: 115 });
        expect(mobileBackgroundTint('#e0c040')).toEqual({ r: 157, g: 132, b: 33 });
        expect(mobileBackgroundTint('#2a9d8f')).toEqual({ r: 39, g: 130, b: 119 });
        expect(mobileBackgroundTint('#c0392b')).toEqual({ r: 134, g: 44, b: 34 });
    });

    it('ч/б доминанта → бордовый мастера в точке 0.18 (#7A1829)', () => {
        expect(mobileBackgroundTint('#808080')).toEqual({ r: 0x7a, g: 0x18, b: 0x29 });
        expect(mobileBackgroundTint('#7d7f81')).toEqual({ r: 0x7a, g: 0x18, b: 0x29 });
    });
});
