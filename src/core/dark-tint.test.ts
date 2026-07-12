import { describe, it, expect } from 'vitest';
import { darkestStopColor } from './dark-tint.js';
import type { StripeEntry, Stop } from './harmonies/index.js';
import { rgbToHsl } from './color-utils.js';

// Хелпер: стоп с rgb 0..255 и прозрачностью a (по умолчанию непрозрачный).
function stop(r: number, g: number, b: number, a = 1, position = 0): Stop {
    return { position, rgb: { r, g, b }, a };
}

function stripe(stops: Stop[], index = 0): StripeEntry {
    return { index, stops };
}

describe('darkestStopColor', () => {
    it('выбирает стоп с минимальной светлотой L среди всех полосок', () => {
        // L: белый=100, серый=50, почти чёрный (10,10,10)≈3.9 — минимум.
        const dark = stop(10, 10, 10);
        const stripes = [
            stripe([stop(255, 255, 255), stop(128, 128, 128)]),
            stripe([dark, stop(200, 50, 50)]),
        ];
        const out = darkestStopColor(stripes);
        expect(out).toEqual({ r: 10, g: 10, b: 10 });
        // Подтверждаем, что это действительно минимум L.
        const allL = stripes
            .flatMap((s) => s.stops)
            .map((s) => rgbToHsl(s.rgb.r, s.rgb.g, s.rgb.b).l);
        const minL = Math.min(...allL);
        expect(rgbToHsl(out.r, out.g, out.b).l).toBeCloseTo(minL, 6);
    });

    it('исключает прозрачные стопы (a === 0), даже если они темнее', () => {
        // Чёрный стоп прозрачен (a=0) → игнор; самый тёмный ВИДИМЫЙ — (40,40,40).
        const stripes = [
            stripe([stop(0, 0, 0, 0), stop(40, 40, 40, 1), stop(255, 255, 255, 1)]),
        ];
        const out = darkestStopColor(stripes);
        expect(out).toEqual({ r: 40, g: 40, b: 40 });
    });

    it('полупрозрачные стопы (0 < a < 1) считаются видимыми', () => {
        // Полупрозрачный тёмный (5,5,5, a=0.3) видим → он и минимум.
        const stripes = [
            stripe([stop(5, 5, 5, 0.3), stop(100, 100, 100, 1)]),
        ];
        const out = darkestStopColor(stripes);
        expect(out).toEqual({ r: 5, g: 5, b: 5 });
    });

    it('фолбэк: когда все стопы прозрачны — берёт минимум L по всем стопам', () => {
        const stripes = [
            stripe([stop(200, 200, 200, 0), stop(20, 20, 20, 0)]),
        ];
        const out = darkestStopColor(stripes);
        // Несмотря на a=0, фолбэк возвращает самый тёмный — (20,20,20).
        expect(out).toEqual({ r: 20, g: 20, b: 20 });
    });

    it('пустой вход → чёрный {0,0,0}', () => {
        expect(darkestStopColor([])).toEqual({ r: 0, g: 0, b: 0 });
        expect(darkestStopColor([stripe([])])).toEqual({ r: 0, g: 0, b: 0 });
    });

    it('при равной L сохраняет первый встреченный (стабильность)', () => {
        // Два разных цвета с одинаковой L=50 (s=100): красный и синий.
        // rgbToHsl(255,0,0).l === 50, rgbToHsl(0,0,255).l === 50.
        const red = stop(255, 0, 0);
        const blue = stop(0, 0, 255);
        const out = darkestStopColor([stripe([red, blue])]);
        expect(out).toEqual({ r: 255, g: 0, b: 0 }); // первый
    });

    it('детерминизм: один вход → идентичный выход', () => {
        const stripes = [
            stripe([stop(255, 255, 255), stop(30, 30, 30)]),
            stripe([stop(60, 10, 10), stop(200, 200, 200)]),
        ];
        const a = darkestStopColor(stripes);
        const b = darkestStopColor(stripes);
        expect(a).toEqual(b);
    });

    it('не мутирует вход', () => {
        const stripes = [stripe([stop(255, 255, 255), stop(10, 10, 10)])];
        const snapshot = JSON.parse(JSON.stringify(stripes));
        darkestStopColor(stripes);
        expect(stripes).toEqual(snapshot);
    });
});
