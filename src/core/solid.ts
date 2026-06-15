// Ядро: ретинт сплошной (SOLID) заливки фона мобильной обложки.
//
// Мобильный фон — это набор SOLID-заливок (корень + фейд `Color` + `Image`),
// исходно бордовых (#6e140f). По аналогии с retintBackground: светлоту L берём
// из ИСХОДНОГО цвета (тон фона сохраняется), а оттенок H и насыщенность S —
// от доминирующего цвета палитры (palette[0]). Детерминированно: зависит только
// от доминанты, без RNG/jitter.
//
// Отличие от retintBackground — здесь один цвет (а не массив gradientStops) и
// вход/выход в формате Figma 0..1 ({r,g,b}), т.к. SolidPaint.color — 0..1.
// Внутри переводим в 0..255 для rgbToHsl и обратно через hslToRgb (0..255).
//
// L/S БЕЗ клампа (как retintBackground): нормализация s/l к 0..100 внутри
// hslToRgb — защита модели, не кламп диапазона.
//
// Грейскейл-фолбэк (No image): palette[0] серый (S≈0) → hslToRgb даёт серый
// независимо от H → фон ретинтится в серый. Отдельной ветки не нужно.

import { hexToHsl, rgbToHsl, hslToRgb } from './color-utils.js';

/** Цвет SOLID-заливки Figma: каналы 0..1. */
export interface SolidColor {
    r: number;
    g: number;
    b: number;
}

/**
 * Ретинт сплошного цвета под доминанту палитры.
 * @param dominantHex доминирующий цвет (palette[0], hex с `#` или без).
 * @param solidRgb исходный цвет SOLID-заливки (Figma 0..1).
 * @returns НОВЫЙ цвет (Figma 0..1): L исходный, H/S из доминанты. Вход не мутируется.
 */
export function retintSolid(dominantHex: string, solidRgb: SolidColor): SolidColor {
    const dom = hexToHsl(dominantHex); // { h, s, l }
    // L берём из исходного цвета (rgbToHsl ждёт 0..255).
    const { l: Lorig } = rgbToHsl(solidRgb.r * 255, solidRgb.g * 255, solidRgb.b * 255);
    // H и S — от доминанты, без клампа. hslToRgb → 0..255.
    const out = hslToRgb(dom.h, dom.s, Lorig);
    return {
        r: out.r / 255,
        g: out.g / 255,
        b: out.b / 255,
    };
}
