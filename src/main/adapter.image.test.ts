// Юнит-тест выбора слоя-источника палитры (findImageContent).
//
// Fallback-вариант десктопной обложки содержит два «Image content»: первым по обходу
// идёт размытая подложка (LAYER_BLUR), вторым — резкое фото внутри «Image fallback».
// Палитра должна браться с резкого слоя, иначе блюр усредняет цвета.
(globalThis as unknown as { figma: unknown }).figma = {} as unknown;

import { describe, it, expect } from 'vitest';
import { findImageContent } from './adapter.js';

interface FakeNode {
    name: string;
    effects?: { type: string; visible: boolean }[];
    children?: FakeNode[];
}

const blur = (visible = true) => [{ type: 'LAYER_BLUR', visible }];
const asRoot = (n: FakeNode) => n as unknown as Parameters<typeof findImageContent>[0];

function cover(backgroundEffects: FakeNode['effects']): { root: FakeNode; background: FakeNode; photo: FakeNode } {
    const background: FakeNode = { name: 'Image content', effects: backgroundEffects };
    const photo: FakeNode = { name: 'Image content', effects: [] };
    const root = {
        name: 'Cover / Desktop cover',
        children: [{ name: 'Image', children: [background, { name: 'Image fallback', children: [photo] }] }],
    };
    return { root, background, photo };
}

describe('findImageContent — источник палитры', () => {
    it('fallback: пропускает размытую подложку и берёт резкое фото', () => {
        const { root, photo } = cover(blur());
        expect(findImageContent(asRoot(root))).toBe(photo);
    });

    it('скрытый блюр не считается: берётся первый слой, как раньше', () => {
        const { root, background } = cover(blur(false));
        expect(findImageContent(asRoot(root))).toBe(background);
    });

    it('единственный слой размыт — берётся он (нет регрессии в NO_IMAGE)', () => {
        const only: FakeNode = { name: 'Image content', effects: blur() };
        const root = { name: 'Cover', children: [{ name: 'Image', children: [only] }] };
        expect(findImageContent(asRoot(root))).toBe(only);
    });

    it('слоя нет — null', () => {
        const root = { name: 'Cover', children: [{ name: 'Image', children: [] }] };
        expect(findImageContent(asRoot(root))).toBeNull();
    });
});
