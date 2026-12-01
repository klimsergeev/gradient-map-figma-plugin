import { describe, it, expect } from 'vitest';
import { retintBackground } from './background.js';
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
    it('сохраняет position, a и светлоту L каждого стопа', () => {
        const input = mkBgStops();
        const out = retintBackground(DOMINANT, input);

        expect(out.length).toBe(input.length);
        out.forEach((stop, i) => {
            const orig = input[i];
            expect(stop.position).toBe(orig.position);
            expect(stop.a).toBe(orig.a);
            // L результата ≈ L исходного стопа (форма ramp сохранена).
            const Lout = rgbToHsl(stop.rgb.r, stop.rgb.g, stop.rgb.b).l;
            const Lorig = rgbToHsl(orig.rgb.r, orig.rgb.g, orig.rgb.b).l;
            expect(Math.abs(Lout - Lorig)).toBeLessThan(1.5);
        });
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

    it('грейскейл-доминанта (S≈0) → серый результат (r≈g≈b)', () => {
        const out = retintBackground(GREY_DOMINANT, mkBgStops());
        out.forEach((stop) => {
            expect(stop.rgb.r).toBe(stop.rgb.g);
            expect(stop.rgb.g).toBe(stop.rgb.b);
        });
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
