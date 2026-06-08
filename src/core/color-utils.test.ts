import { describe, it, expect } from 'vitest';
import {
    hashPalette,
    mulberry32,
    hexToRgb,
    rgbToHex,
    rgbToHsl,
    hslToRgb,
    hexToHsl,
    hslToHex,
    clampSL,
    DISTRIBUTIONS,
} from './color-utils.js';

describe('hashPalette (FNV-1a)', () => {
    it('детерминирован: одна палитра → один хэш', () => {
        const p = ['#ff0000', '#00ff00', '#0000ff', '#123456', '#abcdef'];
        expect(hashPalette(p)).toBe(hashPalette([...p]));
    });

    it('не зависит от наличия `#`', () => {
        expect(hashPalette(['#ff0000'])).toBe(hashPalette(['ff0000']));
    });

    it('возвращает unsigned 32-bit', () => {
        const h = hashPalette(['#ffffff', '#000000', '#808080', '#ff8800', '#00ffcc']);
        expect(Number.isInteger(h)).toBe(true);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThanOrEqual(0xffffffff);
    });

    it('разные палитры → (обычно) разные хэши', () => {
        const a = hashPalette(['#ff0000', '#00ff00', '#0000ff', '#111111', '#222222']);
        const b = hashPalette(['#ff0000', '#00ff00', '#0000ff', '#111111', '#333333']);
        expect(a).not.toBe(b);
    });
});

describe('mulberry32', () => {
    it('детерминирован: один seed → одна последовательность', () => {
        const r1 = mulberry32(12345);
        const r2 = mulberry32(12345);
        const seq1 = [r1(), r1(), r1(), r1(), r1()];
        const seq2 = [r2(), r2(), r2(), r2(), r2()];
        expect(seq1).toEqual(seq2);
    });

    it('значения в диапазоне [0, 1)', () => {
        const r = mulberry32(98765);
        for (let i = 0; i < 1000; i++) {
            const v = r();
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThan(1);
        }
    });

    it('разные seed → разные последовательности', () => {
        const a = mulberry32(1)();
        const b = mulberry32(2)();
        expect(a).not.toBe(b);
    });
});

describe('hex ↔ rgb', () => {
    it('round-trip для опорных цветов', () => {
        const cases: Array<[string, { r: number; g: number; b: number }]> = [
            ['000000', { r: 0, g: 0, b: 0 }],
            ['ffffff', { r: 255, g: 255, b: 255 }],
            ['808080', { r: 128, g: 128, b: 128 }],
            ['ff0000', { r: 255, g: 0, b: 0 }],
            ['00ff00', { r: 0, g: 255, b: 0 }],
            ['0000ff', { r: 0, g: 0, b: 255 }],
            ['123456', { r: 0x12, g: 0x34, b: 0x56 }],
        ];
        for (const [hex, rgb] of cases) {
            expect(hexToRgb(hex)).toEqual(rgb);
            expect(rgbToHex(rgb.r, rgb.g, rgb.b)).toBe(hex);
        }
    });

    it('поддерживает 3-символьный hex', () => {
        expect(hexToRgb('#f00')).toEqual({ r: 255, g: 0, b: 0 });
        expect(hexToRgb('fff')).toEqual({ r: 255, g: 255, b: 255 });
    });

    it('rgbToHex клампит и округляет', () => {
        expect(rgbToHex(-10, 300, 127.6)).toBe('00ff80');
    });
});

describe('rgb ↔ hsl', () => {
    it('чёрный/белый/серый', () => {
        expect(rgbToHsl(0, 0, 0)).toEqual({ h: 0, s: 0, l: 0 });
        expect(rgbToHsl(255, 255, 255)).toEqual({ h: 0, s: 0, l: 100 });
        expect(rgbToHsl(128, 128, 128).s).toBe(0);
    });

    it('насыщенный красный', () => {
        const hsl = rgbToHsl(255, 0, 0);
        expect(hsl.h).toBeCloseTo(0, 5);
        expect(hsl.s).toBeCloseTo(100, 5);
        expect(hsl.l).toBeCloseTo(50, 5);
    });

    it('round-trip hex → hsl → hex для насыщенных цветов', () => {
        for (const hex of ['ff0000', '00ff00', '0000ff', 'ffff00', '00ffff', 'ff00ff']) {
            const { h, s, l } = hexToHsl(hex);
            expect(hslToHex(h, s, l)).toBe(hex);
        }
    });

    it('round-trip для серого', () => {
        const { h, s, l } = hexToHsl('808080');
        expect(hslToHex(h, s, l)).toBe('808080');
    });

    it('hslToRgb детерминирован', () => {
        expect(hslToRgb(210, 50, 40)).toEqual(hslToRgb(210, 50, 40));
    });

    it('hslToRgb нормализует hue по модулю и клампит s/l', () => {
        expect(hslToRgb(0, 100, 50)).toEqual(hslToRgb(360, 100, 50));
        expect(hslToRgb(0, 200, 50)).toEqual(hslToRgb(0, 100, 50));
        expect(hslToRgb(0, 50, -10)).toEqual(hslToRgb(0, 50, 0));
    });
});

describe('clampSL', () => {
    it('зажимает s в [45,90], l в [25,65]', () => {
        expect(clampSL(10, 10)).toEqual({ s: 45, l: 25 });
        expect(clampSL(100, 100)).toEqual({ s: 90, l: 65 });
        expect(clampSL(60, 50)).toEqual({ s: 60, l: 50 });
    });
});

describe('DISTRIBUTIONS', () => {
    it('содержит baseMap mix значение-в-значение', () => {
        expect(DISTRIBUTIONS.mix.map).toEqual([0, 1, 2, 3, 4, 0, 1, 2, 0, 3, 1]);
    });

    it('zones убран (MVP)', () => {
        expect((DISTRIBUTIONS as Record<string, unknown>).zones).toBeUndefined();
    });
});
