// Юнит-тесты структурной детекции диммеров мобильной обложки.
//
// Покрывают ДВЕ экспортированные функции adapter.ts:
//   - findDimmerContainers(root): контейнер = потомок с прямыми детьми «Mask» И
//     «Color» (имя самого диммера НЕ участвует — оно разошлось мастер↔инстанс:
//     `Mask group` + 2× `Dimmer`, runtime-dump `4287:2440`, plan-plugin-update.md).
//   - pushDimmerColor(dimmer, out): таргет перекраски = ребёнок «Color» (его
//     видимый SOLID fillIndex), а НЕ «Mask» (у него GRADIENT-альфа).
//
// Fake-ноды — простые объекты, реализующие ровно тот контракт, который читает код:
//   name, children, fills, и нативный метод findAll (обход ТОЛЬКО потомков).
// Приводим через `as unknown as SceneNode` — Figma-типы в node-окружении не нужны.
//
// figma-глобал модулю adapter.ts на уровне импорта НЕ требуется (обращение к
// figma.currentPage спрятано внутри detectTarget, который здесь не вызывается), но
// стаб ставим на всякий случай — чтобы гарантировать чистый импорт модуль-скоупа.
(globalThis as unknown as { figma: unknown }).figma = {} as unknown;

import { describe, it, expect } from 'vitest';
import { findDimmerContainers, pushDimmerColor } from './adapter.js';
import type { SolidTarget } from './adapter.js';

// ── Fake-ноды ──────────────────────────────────────────────────────────────────

interface FakePaint {
    type: string;
    visible?: boolean;
    // boundVariables — для проверки «берётся именно Color с привязкой» (Mask group).
    boundVariables?: { color?: unknown };
}

interface FakeNode {
    name: string;
    type?: string;
    fills?: FakePaint[];
    children?: FakeNode[];
    // Нативный findAll Figma-ноды: обходит ВСЕХ потомков (не сам корень),
    // возвращает те, где predicate === true, в порядке обхода.
    findAll?: (predicate: (n: FakeNode) => boolean) => FakeNode[];
}

/** Рекурсивный обход потомков (без самого узла) — модель findAll Figma. */
function walkDescendants(node: FakeNode): FakeNode[] {
    const acc: FakeNode[] = [];
    const visit = (n: FakeNode) => {
        for (const c of n.children ?? []) {
            acc.push(c);
            visit(c);
        }
    };
    visit(node);
    return acc;
}

/** Достраивает findAll ко всем нодам-контейнерам дерева (как у настоящих SceneNode). */
function withFindAll<T extends FakeNode>(node: T): T {
    node.findAll = (predicate) => walkDescendants(node).filter(predicate);
    for (const c of node.children ?? []) withFindAll(c);
    return node;
}

const solid = (visible = true, boundVariables?: { color?: unknown }): FakePaint => ({
    type: 'SOLID',
    visible,
    ...(boundVariables ? { boundVariables } : {}),
});
const gradientAlpha = (): FakePaint => ({ type: 'GRADIENT_LINEAR', visible: true });

/** Диммер-контейнер: FRAME/GROUP с детьми «Mask» (GRADIENT-альфа) + «Color» (SOLID). */
function dimmer(name: string, colorFills: FakePaint[]): FakeNode {
    return {
        name,
        type: 'FRAME',
        children: [
            { name: 'Mask', type: 'RECTANGLE', fills: [gradientAlpha()] },
            { name: 'Color', type: 'RECTANGLE', fills: colorFills },
        ],
    };
}

/**
 * Дерево, зеркалящее инстанс `4287:2440` (runtime-dump):
 *   Cover / Mobile cover (root, SOLID)
 *   ├── Image (SOLID)
 *   │   ├── Image content (IMAGE)
 *   │   └── Mask group  ← диммер над фото: Color SOLID #6e140f, boundVariables
 *   └── Info
 *       └── Branding (SOLID)
 *           ├── BG → 6× VECTOR (GRADIENT) — НЕ диммеры
 *           ├── Dimmer  ← Color SOLID #6c1315, без привязки
 *           └── Dimmer  ← Color SOLID #6c1315, без привязки
 */
function buildCoverTree(): FakeNode {
    const bg: FakeNode = {
        name: 'BG',
        type: 'FRAME',
        children: Array.from({ length: 6 }, (_, i) => ({
            name: `0_scale_z${i + 1}`,
            type: 'VECTOR',
            fills: [gradientAlpha()],
        })),
    };

    const maskGroup = dimmer('Mask group', [solid(true, { color: 'garnet-700' })]);
    const dimmerTop = dimmer('Dimmer', [solid(true)]);
    const dimmerBottom = dimmer('Dimmer', [solid(true)]);

    const root: FakeNode = {
        name: 'Cover / Mobile cover',
        type: 'INSTANCE',
        fills: [solid(true)],
        children: [
            {
                name: 'Image',
                type: 'INSTANCE',
                fills: [solid(true)],
                children: [
                    { name: 'Image content', type: 'RECTANGLE', fills: [{ type: 'IMAGE', visible: true }] },
                    maskGroup,
                ],
            },
            {
                name: 'Info',
                type: 'FRAME',
                children: [
                    {
                        name: 'Branding',
                        type: 'INSTANCE',
                        fills: [solid(true)],
                        children: [bg, dimmerTop, dimmerBottom],
                    },
                ],
            },
        ],
    };
    return withFindAll(root);
}

const asRoot = (n: FakeNode) => n as unknown as Parameters<typeof findDimmerContainers>[0];
const asNode = (n: FakeNode) => n as unknown as Parameters<typeof pushDimmerColor>[0];

// ── Тесты findDimmerContainers ───────────────────────────────────────────────────

describe('findDimmerContainers — структурный детект диммеров', () => {
    it('позитив: находит РОВНО 3 контейнера (Mask group + 2× Dimmer)', () => {
        const root = buildCoverTree();
        const found = findDimmerContainers(asRoot(root));
        expect(found.length).toBe(3);
        const names = (found as unknown as FakeNode[]).map((n) => n.name);
        expect(names).toEqual(['Mask group', 'Dimmer', 'Dimmer']);
    });

    it('не матчит BG, Image content, Branding, root (не имеют пары Mask+Color)', () => {
        const root = buildCoverTree();
        const found = findDimmerContainers(asRoot(root)) as unknown as FakeNode[];
        const names = new Set(found.map((n) => n.name));
        for (const notDimmer of ['Cover / Mobile cover', 'Image', 'Info', 'Branding', 'BG', 'Image content']) {
            expect(names.has(notDimmer)).toBe(false);
        }
    });

    it('негатив: контейнер только с Mask (без Color) — НЕ матчится', () => {
        const root = withFindAll<FakeNode>({
            name: 'root',
            children: [
                {
                    name: 'OnlyMask',
                    type: 'FRAME',
                    children: [{ name: 'Mask', fills: [gradientAlpha()] }],
                },
            ],
        });
        expect(findDimmerContainers(asRoot(root)).length).toBe(0);
    });

    it('негатив: контейнер только с Color (без Mask) — НЕ матчится', () => {
        const root = withFindAll<FakeNode>({
            name: 'root',
            children: [
                {
                    name: 'OnlyColor',
                    type: 'FRAME',
                    children: [{ name: 'Color', fills: [solid(true)] }],
                },
            ],
        });
        expect(findDimmerContainers(asRoot(root)).length).toBe(0);
    });

    it('негатив: обычный UI-узел с посторонними детьми — НЕ матчится', () => {
        const root = withFindAll<FakeNode>({
            name: 'root',
            children: [
                {
                    name: 'Buttons',
                    type: 'FRAME',
                    children: [
                        { name: 'Label', fills: [solid(true)] },
                        { name: 'Icon', fills: [gradientAlpha()] },
                    ],
                },
            ],
        });
        expect(findDimmerContainers(asRoot(root)).length).toBe(0);
    });
});

// ── Тесты pushDimmerColor ────────────────────────────────────────────────────────

describe('pushDimmerColor — таргет = ребёнок Color (SOLID), не Mask', () => {
    it('целится в Color, а не в Mask; берёт индекс видимого SOLID', () => {
        const d = dimmer('Dimmer', [solid(true)]);
        const out: SolidTarget[] = [];
        pushDimmerColor(asNode(d), out);
        expect(out.length).toBe(1);
        // node === ребёнок Color, НЕ Mask.
        expect((out[0].node as unknown as FakeNode).name).toBe('Color');
        expect(out[0].fillIndex).toBe(0);
    });

    it('для Mask group берётся именно Color с boundVariables (привязка к переменной)', () => {
        const mg = dimmer('Mask group', [solid(true, { color: 'garnet-700' })]);
        const out: SolidTarget[] = [];
        pushDimmerColor(asNode(mg), out);
        expect(out.length).toBe(1);
        const target = out[0].node as unknown as FakeNode;
        expect(target.name).toBe('Color');
        expect(target.fills?.[out[0].fillIndex].boundVariables).toEqual({ color: 'garnet-700' });
    });

    it('все 3 контейнера дерева → 3 таргета, каждый = свой Color', () => {
        const root = buildCoverTree();
        const containers = findDimmerContainers(asRoot(root));
        const out: SolidTarget[] = [];
        for (const c of containers) pushDimmerColor(c, out);
        expect(out.length).toBe(3);
        expect(out.every((t) => (t.node as unknown as FakeNode).name === 'Color')).toBe(true);
    });

    it('SOLID не первым fill: fillIndex указывает на SOLID, пропуская GRADIENT', () => {
        // Color с fills [GRADIENT, SOLID] — firstSolidFillIndex должен вернуть 1.
        const d = dimmer('Dimmer', [gradientAlpha(), solid(true)]);
        const out: SolidTarget[] = [];
        pushDimmerColor(asNode(d), out);
        expect(out.length).toBe(1);
        expect(out[0].fillIndex).toBe(1);
    });

    it('best-effort: у Color нет видимого SOLID (только GRADIENT) → таргет НЕ добавляется', () => {
        const d = dimmer('Dimmer', [gradientAlpha()]);
        const out: SolidTarget[] = [];
        pushDimmerColor(asNode(d), out);
        expect(out.length).toBe(0);
    });

    it('best-effort: SOLID у Color скрыт (visible=false) → таргет НЕ добавляется', () => {
        const d = dimmer('Dimmer', [solid(false)]);
        const out: SolidTarget[] = [];
        pushDimmerColor(asNode(d), out);
        expect(out.length).toBe(0);
    });

    it('best-effort: у контейнера нет ребёнка Color → таргет НЕ добавляется', () => {
        const noColor: FakeNode = {
            name: 'Dimmer',
            type: 'FRAME',
            children: [{ name: 'Mask', fills: [gradientAlpha()] }],
        };
        const out: SolidTarget[] = [];
        pushDimmerColor(asNode(noColor), out);
        expect(out.length).toBe(0);
    });
});
