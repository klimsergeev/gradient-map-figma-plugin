// Ядро: ретинт фонового градиента десктопной обложки.
//
// Фон корневой ноды — это НЕ гармония, а прямой ретинт: для каждого стопа
// сохраняем position и a, оттенок H и насыщенность S подменяем на значения
// доминирующего цвета палитры (palette[0]), а светлоту сдвигаем на общую
// величину: shift = 0.5 × (L доминанты − MASTER_BG_MEAN_L). Сдвиг единый для
// всех стопов, поэтому форма ramp (перепад светлоты между стопами) сохраняется.
// Сам сдвиг клампится так, чтобы тёмный край ramp был не темнее BG_DARK_MIN_L,
// а светлый — не светлее BG_LIGHT_MAX_L. Детерминированно: зависит только от
// доминанты, без RNG/jitter.
//
// Идемпотентность: на вход приходят ТЕКУЩИЕ стопы инстанса, после первой
// перекраски уже сдвинутые. Исходный ramp восстанавливается из формы:
// L_orig = L − mean(L) + MASTER_BG_MEAN_L, поэтому повторная перекраска той же
// палитрой даёт тот же результат.
//
// Отличие от полосок (clampSL s:45..90/l:25..65) — здесь L/S стопов БЕЗ клампа
// (осознанно: кламп исказил бы перепад светлоты фона); ограничивается только
// величина сдвига.
//
// Ч/б доминанта (S < GRAY_S_MAX, тот же порог, что isGray в _rotational): фон не
// ретинтится, а остаётся бордовым ramp мастера (MASTER_BG_STOPS), как фиксированный
// фон исходника (css/components/banner.css:6-10). Серые полоски с прозрачными
// стопами и opacity ложатся поверх, и бордовый просвечивает сквозь них.

import { hexToHsl, rgbToHsl, hslToRgb, RGB } from './color-utils.js';
import type { Stop } from './harmonies/index.js';

// Средняя светлота стопов фона мастер-компонента (#640F2A L≈22.5, #DA4126 L≈50.2).
// Обновить, если в мастере поменяются цвета фона.
export const MASTER_BG_MEAN_L = 36.4;
export const BG_SHIFT_FACTOR = 0.5;
export const BG_DARK_MIN_L = 28;
export const BG_LIGHT_MAX_L = 80;
export const GRAY_S_MAX = 5;

/**
 * Ретинт фонового градиента под доминанту палитры.
 * @param dominantHex доминирующий цвет (palette[0], hex с `#` или без).
 * @param stops текущие стопы фонового GRADIENT-fill (модель ядра, rgb 0..255).
 * @returns НОВЫЙ массив стопов: position/a исходные, L = исходный ramp + сдвиг,
 *          H/S из доминанты. Вход не мутируется.
 */
export function retintBackground(dominantHex: string, stops: Stop[]): Stop[] {
    const dom = hexToHsl(dominantHex); // { h, s, l }
    if (dom.s < GRAY_S_MAX) {
        return stops.map((stop, i) => ({
            position: stop.position,
            rgb: { ...MASTER_BG_STOPS[Math.min(i, MASTER_BG_STOPS.length - 1)].rgb },
            a: stop.a,
        }));
    }
    const ls = stops.map((s) => rgbToHsl(s.rgb.r, s.rgb.g, s.rgb.b).l);
    const mean = ls.reduce((sum, l) => sum + l, 0) / ls.length;
    // Исходный ramp мастера, восстановленный из формы текущих стопов. Отклонение
    // от среднего округляется до целого L: квантование rgb до 0..255 сдвигает L
    // на доли единицы, и без округления повтор давал бы расхождение на 1 в канале.
    const origLs = ls.map((l) => Math.round(l - mean) + MASTER_BG_MEAN_L);
    const minShift = BG_DARK_MIN_L - Math.min(...origLs);
    const maxShift = BG_LIGHT_MAX_L - Math.max(...origLs);
    const rawShift = BG_SHIFT_FACTOR * (dom.l - MASTER_BG_MEAN_L);
    const shift = Math.max(minShift, Math.min(maxShift, rawShift));
    return stops.map((stop, i) => ({
        position: stop.position, // сохраняем
        rgb: hslToRgb(dom.h, dom.s, origLs[i] + shift),
        a: stop.a, // сохраняем
    }));
}

// Фон мастера десктопной обложки («Cover / Desktop cover»): #650F2A → #DA4126.
// Для ретинта важна только форма ramp (перепад светлоты), см. retintBackground.
export const MASTER_BG_STOPS: Stop[] = [
    { position: 0, rgb: { r: 0x65, g: 0x0f, b: 0x2a }, a: 1 },
    { position: 1, rgb: { r: 0xda, g: 0x41, b: 0x26 }, a: 1 },
];

// Средняя позиция десктопного градиента фона под областью полосок (из
// gradientTransform мастера «Cover / Desktop cover»).
export const MOBILE_TINT_POS = 0.18;

/**
 * Цвет SOLID-зон мобильной обложки: фон десктопной пары (retintBackground от
 * доминанты по ramp мастера) в точке MOBILE_TINT_POS, линейно по RGB между
 * двумя стопами ramp, как интерполирует градиент Figma.
 * @returns RGB 0..255.
 */
export function mobileBackgroundTint(dominantHex: string): RGB {
    const [dark, light] = retintBackground(dominantHex, MASTER_BG_STOPS).map((s) => s.rgb);
    const mix = (a: number, b: number) => Math.round(a + (b - a) * MOBILE_TINT_POS);
    return { r: mix(dark.r, light.r), g: mix(dark.g, light.g), b: mix(dark.b, light.b) };
}
