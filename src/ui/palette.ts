// Извлечение 5-цветной палитры в UI iframe через ColorThief 3.3.1.
// Перенос из исходника js/palette.js (значение-в-значение):
//   - опции getPalette (palette.js:53–58): colorCount/quality/colorSpace/ignoreWhite
//   - нормализация формата цвета (palette.js:62–65)
//   - passHslFilter (palette.js:121–124)
//   - добор серым [128,128,128] до 5 и rgbToHex (palette.js:67–69, 134–137)
//
// Отличие от исходника: источник пикселей — не <img src>, а байты PNG из main
// (exportAsync). Превращаем Uint8Array → Blob → ImageBitmap и кормим ColorThief.
//
// ColorThief 3.3.1 — ESM-пакет (не классический 2.x). getPalette(source, options)
// async, возвращает Color[] | null, где Color — объект с .array()/.rgb()/.hex().
// Бандлится esbuild локально в ui.html (без CDN). См. отчёт по сигнатуре.
import { getPalette } from 'colorthief';

type Rgb = [number, number, number];

/**
 * Байты PNG → 5 hex-цветов (#rrggbb).
 * Опции getPalette — те же, что в исходнике (palette.js:53).
 */
export async function extractPalette(bytes: Uint8Array): Promise<string[]> {
    const bitmap = await bytesToImageBitmap(bytes);
    let rawRes: unknown;
    try {
        rawRes = await getPalette(bitmap, {
            colorCount: 12,
            quality: 10,
            colorSpace: 'rgb',
            ignoreWhite: true,
        });
    } finally {
        // ImageBitmap нужно явно освобождать.
        bitmap.close();
    }
    if (!Array.isArray(rawRes) || rawRes.length === 0) {
        throw new Error('empty palette');
    }
    // Нормализация формата (palette.js:62–65). В 3.3.1 элементы — объекты Color
    // с методом .array()→[r,g,b] и приватными _r/_g/_b. Поддерживаем все варианты:
    // Color.array(), [r,g,b], {_r,_g,_b}, {r,g,b}.
    const raw: Rgb[] = rawRes.map(toRgb);
    const filtered = raw.filter(passHslFilter);
    const pick = filtered.length >= 5 ? filtered.slice(0, 5) : raw.slice(0, 5);
    while (pick.length < 5) pick.push([128, 128, 128]); // добор серым (palette.js:68)
    return pick.map(rgbToHex);
}

/** Uint8Array(PNG) → ImageBitmap (декодирование без DOM <img>). */
async function bytesToImageBitmap(bytes: Uint8Array): Promise<ImageBitmap> {
    // Копируем в свежий ArrayBuffer: Blob требует обычный BlobPart, а у байтов
    // из postMessage может быть нестандартный buffer/offset.
    const copy = new Uint8Array(bytes);
    const blob = new Blob([copy], { type: 'image/png' });
    return createImageBitmap(blob);
}

/** Нормализация одного цвета в [r,g,b] (palette.js:62–65 + Color.array()). */
function toRgb(c: unknown): Rgb {
    if (Array.isArray(c)) return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0];
    const o = c as Record<string, unknown>;
    if (typeof o?.array === 'function') {
        const a = (o.array as () => number[])();
        return [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0];
    }
    if (typeof o?.rgb === 'function') {
        const r = (o.rgb as () => { r: number; g: number; b: number })();
        return [r.r ?? 0, r.g ?? 0, r.b ?? 0];
    }
    return [
        (o?._r as number) ?? (o?.r as number) ?? 0,
        (o?._g as number) ?? (o?.g as number) ?? 0,
        (o?._b as number) ?? (o?.b as number) ?? 0,
    ];
}

/** Фильтр по HSL (palette.js:121–124) — значение-в-значение. */
function passHslFilter(rgb: Rgb): boolean {
    const { s, l } = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    return l >= 0.1 && l <= 0.92 && s >= 0.12;
}

/** [r,g,b] → '#rrggbb' (palette.js:134–137 + префикс '#'). */
function rgbToHex([r, g, b]: Rgb): string {
    const h = (n: number) => n.toString(16).padStart(2, '0');
    return '#' + h(r) + h(g) + h(b);
}

/** RGB(0–255) → HSL(0–1) (palette.js:139–159) — значение-в-значение. */
function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let s = 0;
    let h = 0;
    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r:
                h = (g - b) / d + (g < b ? 6 : 0);
                break;
            case g:
                h = (b - r) / d + 2;
                break;
            case b:
                h = (r - g) / d + 4;
                break;
        }
        h /= 6;
    }
    return { h, s, l };
}
