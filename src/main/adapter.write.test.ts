// Юнит-тесты записи цвета в fills и отказа детекции по числу стопов.
//
// Fake-ноды — простые объекты с name/children/fills (как в adapter.dimmers.test.ts).
// Приводим через `as unknown as ...` — Figma-типы в node-окружении не нужны.
(globalThis as unknown as { figma: unknown }).figma = {} as unknown;

import { describe, it, expect } from 'vitest';
import { writeGradientStops, writeSolidColor, collectAnatomyMobile } from './adapter.js';
import type { Stop } from '../core/harmonies/index.js';

interface FakeNode {
    name: string;
    fills?: unknown[];
    children?: FakeNode[];
}

const asNode = (n: FakeNode) => n as unknown as Parameters<typeof writeGradientStops>[0];
const asRoot = (n: FakeNode) => n as unknown as Parameters<typeof collectAnatomyMobile>[0];

const gradient = (stops: Array<[number, number, number, number, number]>) => ({
    type: 'GRADIENT_LINEAR',
    visible: true,
    gradientTransform: [[1, 0, 0], [0, 1, 0]],
    gradientStops: stops.map(([position, r, g, b, a]) => ({ position, color: { r, g, b, a } })),
});

const stop = (r: number, g: number, b: number): Stop => ({ position: -1, rgb: { r, g, b }, a: -1 });

describe('writeGradientStops', () => {
    it('меняет только RGB, сохраняет position и a, присваивает новый массив fills', () => {
        const solidPaint = { type: 'SOLID', color: { r: 0, g: 0, b: 0 } };
        const original = gradient([
            [0, 0.1, 0.1, 0.1, 0],
            [0.4, 0.2, 0.2, 0.2, 0.5],
            [1, 0.3, 0.3, 0.3, 1],
        ]);
        const oldFills = [solidPaint, original];
        const node: FakeNode = { name: 'stripe', fills: oldFills };

        // position/a в Stop намеренно -1: запись должна брать их из исходного ColorStop.
        writeGradientStops(asNode(node), 1, [stop(255, 0, 0), stop(0, 255, 0), stop(0, 0, 510)]);

        expect(node.fills).not.toBe(oldFills);
        expect(node.fills![0]).toBe(solidPaint);
        const written = node.fills![1] as ReturnType<typeof gradient>;
        expect(written.gradientTransform).toEqual(original.gradientTransform);
        expect(written.gradientStops).toEqual([
            { position: 0, color: { r: 1, g: 0, b: 0, a: 0 } },
            { position: 0.4, color: { r: 0, g: 1, b: 0, a: 0.5 } },
            { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }, // клампится в 0..1
        ]);
        // Исходный paint не мутирован.
        expect(original.gradientStops[0].color).toEqual({ r: 0.1, g: 0.1, b: 0.1, a: 0 });
    });
});

describe('writeSolidColor', () => {
    it('пишет цвет без boundVariables, сохраняет opacity/visible/blendMode, новый массив fills', () => {
        const bound = {
            type: 'SOLID',
            color: { r: 0.4, g: 0.1, b: 0.1 },
            opacity: 0.8,
            visible: true,
            blendMode: 'MULTIPLY',
            boundVariables: { color: { type: 'VARIABLE_ALIAS', id: 'garnet-700' } },
        };
        const oldFills = [bound];
        const node: FakeNode = { name: 'Color', fills: oldFills };

        writeSolidColor(asNode(node), 0, { r: 0.2, g: 0.3, b: 0.4 });

        expect(node.fills).not.toBe(oldFills);
        expect(node.fills![0]).toEqual({
            type: 'SOLID',
            color: { r: 0.2, g: 0.3, b: 0.4 },
            opacity: 0.8,
            visible: true,
            blendMode: 'MULTIPLY',
        });
        expect(node.fills![0]).not.toHaveProperty('boundVariables');
    });
});

describe('детекция: число стопов градиента', () => {
    const mobileCover = (stopsPerStripe: number[]): FakeNode => ({
        name: 'Cover / Mobile cover',
        children: [
            {
                name: 'Branding',
                children: [
                    {
                        name: 'BG',
                        children: stopsPerStripe.map((n, i) => ({
                            name: `0_scale_z${i + 1}`,
                            fills: [gradient(Array.from({ length: n }, (_, j) => [j / (n - 1), 0, 0, 0, 1] as [number, number, number, number, number]))],
                        })),
                    },
                ],
            },
        ],
    });

    it('полоска с 4 стопами → отказ с понятной причиной', () => {
        const res = collectAnatomyMobile(asRoot(mobileCover([2, 3, 4, 2, 2, 2])));
        expect(res.ok).toBe(false);
        if (res.ok) return;
        expect(res.reason).toContain('«0_scale_z3» 4 стопов');
        expect(res.recognized).toBe(true);
    });

    it('2 и 3 стопа проходят проверку стопов (дальше отказ по отсутствию изображения)', () => {
        const res = collectAnatomyMobile(asRoot(mobileCover([2, 3, 2, 3, 2, 3])));
        expect(res.ok).toBe(false);
        if (res.ok) return;
        expect(res.noImage).toBe(true);
    });
});
