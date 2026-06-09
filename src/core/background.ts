// Ядро: ретинт фонового градиента обложки (задача 2 плана
// plan-background-gradient-recolor.md).
//
// Фон корневой ноды — это НЕ гармония, а прямой ретинт: для каждого стопа
// сохраняем position и a, светлоту L берём из ИСХОДНОГО стопа (форма ramp
// сохраняется точно), а оттенок H и насыщенность S подменяем на значения
// доминирующего цвета палитры (palette[0]). Детерминированно: зависит только
// от доминанты, без RNG/jitter.
//
// Отличие от полосок (clampSL s:45..90/l:25..65) — здесь L/S БЕЗ клампа
// (осознанно, см. план «Почему не clampSL»). Нормализация s/l к 0..100
// внутри hslToRgb — это не кламп диапазона значений, а защита от выхода
// за границы модели; форму ramp она не искажает.
//
// Грейскейл-фолбэк (No image): palette[0] серый (S≈0) → hslToRgb даёт серый
// независимо от H → фон ретинтится в серый ramp. Отдельной ветки не нужно.

import { hexToHsl, rgbToHsl, hslToRgb } from './color-utils.js';
import type { Stop } from './harmonies/index.js';

/**
 * Ретинт фонового градиента под доминанту палитры.
 * @param dominantHex доминирующий цвет (palette[0], hex с `#` или без).
 * @param stops стопы фонового GRADIENT-fill (модель ядра, rgb 0..255).
 * @returns НОВЫЙ массив стопов: position/a исходные, L исходная, H/S из доминанты.
 *          Вход не мутируется.
 */
export function retintBackground(dominantHex: string, stops: Stop[]): Stop[] {
    const dom = hexToHsl(dominantHex); // { h, s, l }
    return stops.map((stop) => {
        // L берём из исходного стопа (сохраняем перепад тёмное→светлое).
        const { l: Lorig } = rgbToHsl(stop.rgb.r, stop.rgb.g, stop.rgb.b);
        // H и S — от доминанты, без клампа.
        const rgb = hslToRgb(dom.h, dom.s, Lorig);
        return {
            position: stop.position, // сохраняем
            rgb,
            a: stop.a, // сохраняем
        };
    });
}
