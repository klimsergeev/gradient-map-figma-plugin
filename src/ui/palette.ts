// Извлечение 5-цветной палитры в UI iframe через ColorThief 3.3.1.
// Перенос из исходника js/palette.js (значение-в-значение):
//   - опции getPalette (palette.js:53–58): colorCount/quality/colorSpace/ignoreWhite
//   - формат цвета: исходник нормализовал разные формы (palette.js:62–65), в 3.3.1
//     цвет всегда Color → берём .array()
//   - passHslFilter (palette.js:121–124)
//   - добор серым [128,128,128] до 5 и rgbToHex (palette.js:67–69, 134–137)
//
// Отличие от исходника: палитра сортируется по population (число пикселей цвета)
// по убыванию. ColorThief отдаёт порядок по population × объём бокса, и компактный
// однородный цвет (ровный фон) уходит вниз списка. Сортировка — до фильтра, чтобы
// взять 5 самых массовых цветов, прошедших фильтр; при равенстве порядок ColorThief
// сохраняется (sort стабилен).
//
// Отличие от исходника: источник пикселей — не <img src>, а байты PNG из main
// (exportAsync). Превращаем Uint8Array → Blob → ImageBitmap и кормим ColorThief.
//
// ColorThief 3.3.1 — ESM-пакет (не классический 2.x). getPalette(source, options)
// async, возвращает Color[] | null, где Color — объект с .array()/.rgb()/.hex().
// Бандлится esbuild локально в ui.html (без CDN).
//
// Цветовая математика — из ядра (src/core/color-utils.ts): HSL там в шкале 0..100,
// hex без '#'.
import { getPalette } from 'colorthief';
import { rgbToHsl, rgbToHex } from '../core/color-utils.js';

type Rgb = [number, number, number];

/**
 * Байты PNG → 5 hex-цветов (#rrggbb).
 * Опции getPalette — те же, что в исходнике (palette.js:53).
 */
export async function extractPalette(bytes: Uint8Array): Promise<string[]> {
    const bitmap = await bytesToImageBitmap(bytes);
    let rawRes: Awaited<ReturnType<typeof getPalette>>;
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
    if (!rawRes || rawRes.length === 0) {
        throw new Error('empty palette');
    }
    // В 3.3.1 элементы — всегда объекты Color; .array() → целые [r,g,b].
    const raw: Rgb[] = [...rawRes]
        .sort((a, b) => b.population - a.population)
        .map((c) => c.array());
    const filtered = raw.filter(passHslFilter);
    const pick = filtered.length >= 5 ? filtered.slice(0, 5) : raw.slice(0, 5);
    while (pick.length < 5) pick.push([128, 128, 128]); // добор серым (palette.js:68)
    return pick.map(([r, g, b]) => '#' + rgbToHex(r, g, b));
}

/** Uint8Array(PNG) → ImageBitmap (декодирование без DOM <img>). */
async function bytesToImageBitmap(bytes: Uint8Array): Promise<ImageBitmap> {
    // Копируем в свежий ArrayBuffer: Blob требует обычный BlobPart, а у байтов
    // из postMessage может быть нестандартный buffer/offset.
    const copy = new Uint8Array(bytes);
    const blob = new Blob([copy], { type: 'image/png' });
    return createImageBitmap(blob);
}

/** Фильтр по HSL (palette.js:121–124): l 0.1..0.92, s ≥ 0.12 — в шкале ядра 0..100. */
function passHslFilter(rgb: Rgb): boolean {
    const { s, l } = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    return l >= 10 && l <= 92 && s >= 12;
}
