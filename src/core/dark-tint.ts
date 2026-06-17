// Ядро: «самый тёмный стоп» перекрашенной заливки.
//
// Мобильная обложка: 5 SOLID-зон фона (корень + «Branding» + 3 диммера) должны
// быть ОДНОГО цвета, равного самому тёмному стопу уже перекрашенных градиентов
// «BG». Прежний retintSolid сохранял светлоту КАЖДОГО солида → тона расходились.
// Здесь выбираем единый тёмный тон.
//
// «Самый тёмный» = минимальная светлота L (rgbToHsl). Учитываем только видимые
// стопы (a > 0): прозрачные (a === 0) невидимы и не должны определять цвет фона.
// Если видимых стопов нет (вырожденный случай) — фолбэк на все стопы, чтобы
// функция всегда возвращала детерминированный результат, а не падала.
//
// Чистая, детерминированная: вход не мутируется, RNG нет.

import type { StripeEntry } from './harmonies/index.js';
import { rgbToHsl } from './color-utils.js';

/** RGB в 0..255. */
export interface Rgb255 {
    r: number;
    g: number;
    b: number;
}

/**
 * Возвращает RGB (0..255) стопа с минимальной светлотой L среди всех стопов всех
 * полосок.
 *   - Учитываются только видимые стопы (a > 0). Прозрачные (a === 0) исключаются.
 *   - Если видимых стопов нет — фолбэк на ВСЕ стопы (включая прозрачные).
 *   - Если стопов нет совсем (пустой вход) — фолбэк чёрный {0,0,0}.
 * Детерминированно. Вход не мутируется. L сравнивается строго «<» — при равенстве
 * сохраняется первый встреченный (стабильный порядок).
 */
export function darkestStopColor(stripes: StripeEntry[]): Rgb255 {
    let best: Rgb255 | null = null;
    let bestL = Infinity;

    // Проход 1: только видимые стопы (a > 0).
    for (const stripe of stripes) {
        for (const stop of stripe.stops) {
            if (stop.a <= 0) continue;
            const { l } = rgbToHsl(stop.rgb.r, stop.rgb.g, stop.rgb.b);
            if (l < bestL) {
                bestL = l;
                best = { r: stop.rgb.r, g: stop.rgb.g, b: stop.rgb.b };
            }
        }
    }
    if (best) return best;

    // Фолбэк: видимых стопов не нашлось — берём минимум по всем стопам.
    for (const stripe of stripes) {
        for (const stop of stripe.stops) {
            const { l } = rgbToHsl(stop.rgb.r, stop.rgb.g, stop.rgb.b);
            if (l < bestL) {
                bestL = l;
                best = { r: stop.rgb.r, g: stop.rgb.g, b: stop.rgb.b };
            }
        }
    }
    if (best) return best;

    // Вход пуст — детерминированный чёрный.
    return { r: 0, g: 0, b: 0 };
}
