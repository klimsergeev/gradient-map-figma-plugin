import { describe, it, expect } from 'vitest';
import { retintSolid, type SolidColor } from './solid.js';
import { hexToHsl, rgbToHsl } from './color-utils.js';

// Исходный бордовый фон мобильной обложки: #6e140f ≈ rgba(0.4314,0.0784,0.0588).
function garnet(): SolidColor {
    return { r: 0.4314, g: 0.0784, b: 0.0588 };
}

const HUE_TOL = 4;
const DOMINANT = '#457b9d'; // насыщенный сине-голубой
const GREY_DOMINANT = '#808080';

describe('retintSolid', () => {
    it('сохраняет светлоту L исходного цвета (форма тона)', () => {
        const input = garnet();
        const out = retintSolid(DOMINANT, input);
        const Lout = rgbToHsl(out.r * 255, out.g * 255, out.b * 255).l;
        const Lorig = rgbToHsl(input.r * 255, input.g * 255, input.b * 255).l;
        expect(Math.abs(Lout - Lorig)).toBeLessThan(1.5);
    });

    it('hue результата совпадает с hue доминанты (для непустой S)', () => {
        const domH = hexToHsl(DOMINANT).h;
        const out = retintSolid(DOMINANT, garnet());
        const { h } = rgbToHsl(out.r * 255, out.g * 255, out.b * 255);
        const diff = Math.min(Math.abs(h - domH), 360 - Math.abs(h - domH));
        expect(diff).toBeLessThan(HUE_TOL);
    });

    it('грейскейл-доминанта (S≈0) → серый результат (r≈g≈b)', () => {
        const out = retintSolid(GREY_DOMINANT, garnet());
        expect(out.r).toBeCloseTo(out.g, 5);
        expect(out.g).toBeCloseTo(out.b, 5);
    });

    it('выход в диапазоне 0..1', () => {
        const out = retintSolid(DOMINANT, garnet());
        for (const v of [out.r, out.g, out.b]) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
        }
    });

    it('детерминизм: один вход → идентичный выход', () => {
        const a = retintSolid(DOMINANT, garnet());
        const b = retintSolid(DOMINANT, garnet());
        expect(a).toEqual(b);
    });

    it('не мутирует вход', () => {
        const input = garnet();
        const snapshot = { ...input };
        retintSolid(DOMINANT, input);
        expect(input).toEqual(snapshot);
    });

    it('hex доминанты без # обрабатывается так же, как с #', () => {
        const withHash = retintSolid('#457b9d', garnet());
        const without = retintSolid('457b9d', garnet());
        expect(without).toEqual(withHash);
    });
});
