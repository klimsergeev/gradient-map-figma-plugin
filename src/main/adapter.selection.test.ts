// Юнит-тесты детекции выделения (detectSelection, formatSkipped).
//
// Каждая выделенная нода детектируется отдельно: обложки — цели, остальное
// пропускается и считается (обложка без изображения — отдельной категорией).
// Одна выделенная нода — прежнее поведение: отказ с конкретной причиной.
// Fake-ноды реализуют ровно тот контракт, который читает adapter.ts.
(globalThis as unknown as { figma: unknown }).figma = {} as unknown;

import { describe, it, expect } from 'vitest';
import { detectSelection, formatSkipped } from './adapter.js';

interface FakeNode {
    id?: string;
    name: string;
    type?: string;
    fills?: unknown[];
    children?: FakeNode[];
    findAll?: (predicate: (n: FakeNode) => boolean) => FakeNode[];
}

const gradient = () => ({
    type: 'GRADIENT_LINEAR',
    visible: true,
    gradientStops: [
        { position: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
        { position: 1, color: { r: 1, g: 1, b: 1, a: 1 } },
    ],
});
const image = (imageHash: string | null) => ({ type: 'IMAGE', visible: true, imageHash });

/** Достраивает нативный findAll (обход только потомков) ко всем нодам дерева. */
function withFindAll(node: FakeNode): FakeNode {
    const descendants = (n: FakeNode): FakeNode[] => (n.children ?? []).flatMap((c) => [c, ...descendants(c)]);
    node.findAll = (predicate) => descendants(node).filter(predicate);
    for (const c of node.children ?? []) withFindAll(c);
    return node;
}

function desktopCover(id: string, imageHash: string | null = 'hash'): FakeNode {
    return withFindAll({
        id,
        name: 'Cover / Desktop cover',
        type: 'INSTANCE',
        fills: [gradient()],
        children: [
            { name: 'Image content', fills: [image(imageHash)] },
            {
                name: 'Branding foreground',
                children: Array.from({ length: 11 }, (_, i) => ({ name: `0_scale_z${i + 1}`, fills: [gradient()] })),
            },
        ],
    });
}

function mobileCover(id: string): FakeNode {
    return withFindAll({
        id,
        name: 'Cover / Mobile cover',
        type: 'FRAME',
        children: [
            { name: 'Image content', fills: [image('hash')] },
            {
                name: 'Branding',
                children: [{ name: 'BG', children: Array.from({ length: 6 }, (_, i) => ({ name: `line${i}`, fills: [gradient()] })) }],
            },
        ],
    });
}

const notCoverFrame = (id: string): FakeNode => withFindAll({ id, name: 'Card', type: 'FRAME', children: [{ name: 'Title' }] });
const rectangle = (id: string): FakeNode => ({ id, name: 'Rect', type: 'RECTANGLE' });

const asSelection = (nodes: FakeNode[]) => nodes as unknown as Parameters<typeof detectSelection>[0];
const ids = (r: ReturnType<typeof detectSelection>) => (r.ok ? r.covers.map((c) => c.target.id) : []);

describe('detectSelection — несколько выделенных нод', () => {
    it('десктоп и мобайл — обе цели, в порядке выделения', () => {
        const r = detectSelection(asSelection([desktopCover('d1'), mobileCover('m1')]));
        expect(r.ok).toBe(true);
        expect(ids(r)).toEqual(['d1', 'm1']);
        if (r.ok) expect(r.covers.map((c) => c.anatomy.kind)).toEqual(['desktop', 'mobile']);
    });

    it('не-обложки и обложки без изображения пропускаются и считаются', () => {
        const r = detectSelection(
            asSelection([desktopCover('d1'), rectangle('r1'), notCoverFrame('f1'), desktopCover('d2', null), mobileCover('m1')]),
        );
        expect(ids(r)).toEqual(['d1', 'm1']);
        if (r.ok) expect(r.skipped).toEqual({ notCover: 2, noImage: 1 });
    });

    it('ни одной обложки — отказ с итогом пропусков', () => {
        const r = detectSelection(asSelection([rectangle('r1'), desktopCover('d2', null)]));
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toContain('пропущено 2: не обложки — 1, без изображения — 1');
    });
});

describe('detectSelection — одна нода и пустое выделение', () => {
    it('одна обложка — одна цель без пропусков', () => {
        const r = detectSelection(asSelection([mobileCover('m1')]));
        expect(ids(r)).toEqual(['m1']);
        if (r.ok) expect(r.skipped).toEqual({ notCover: 0, noImage: 0 });
    });

    it('одна обложка без изображения — NO_IMAGE, как раньше', () => {
        const r = detectSelection(asSelection([desktopCover('d1', null)]));
        expect(r).toMatchObject({ ok: false, noImage: true });
    });

    it('одна не-обложка — конкретная причина, как раньше', () => {
        const r = detectSelection(asSelection([rectangle('r1')]));
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toContain('Выделена нода типа RECTANGLE');
    });

    it('пусто — «Ничего не выделено»', () => {
        const r = detectSelection(asSelection([]));
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toContain('Ничего не выделено');
    });
});

describe('formatSkipped', () => {
    it('по категориям', () => {
        expect(formatSkipped({ notCover: 0, noImage: 0 })).toBe('');
        expect(formatSkipped({ notCover: 3, noImage: 0 })).toBe('пропущено 3: не обложки');
        expect(formatSkipped({ notCover: 0, noImage: 2 })).toBe('пропущено 2: без изображения');
        expect(formatSkipped({ notCover: 3, noImage: 2 })).toBe('пропущено 5: не обложки — 3, без изображения — 2');
    });
});
