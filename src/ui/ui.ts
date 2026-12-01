// UI thread (iframe): браузерная среда (DOM, canvas/ImageBitmap), без Figma API.
// Извлечение палитры (ColorThief) + панель (гармония, кнопка, статус).
//
// Поток данных:
//   main --IMAGE_BYTES--> [ui] extractPalette --PALETTE--> main (main кеширует)
//   [ui] кнопка «Перекрасить» --RECOLOR_REQUEST{harmony}--> main
//   main --NO_IMAGE / ERROR--> [ui] показывает текст
import type { MainToUI, UIToMain, HarmonyId } from '../shared/types.js';
import { extractPalette } from './palette.js';

/** Типобезопасная отправка сообщения в main. */
function postToMain(msg: UIToMain): void {
    parent.postMessage({ pluginMessage: msg }, '*');
}

// ── DOM-рефы ────────────────────────────────────────────────────────────────
const swatchesEl = document.getElementById('swatches') as HTMLDivElement;
const harmonyEl = document.getElementById('harmony') as HTMLDivElement;
const recolorBtn = document.getElementById('recolor') as HTMLButtonElement;

/** Текущая выбранная гармония из сегмент-контрола (radio-группа). Дефолт — monochromatic. */
function selectedHarmony(): HarmonyId {
    const checked = harmonyEl.querySelector<HTMLInputElement>('input[name="harmony"]:checked');
    return (checked?.value as HarmonyId) ?? 'monochromatic';
}
const statusEl = document.getElementById('status') as HTMLDivElement;

// Линк на оригинальный компонент в файле «Granit UI» (другой файл, не песочница).
// Сообщения, где упоминается компонент, содержат COMPONENT_LABEL как подстроку
// (приходят из main/adapter.ts) — на UI-стороне подменяем этот токен на <a>.
const COMPONENT_LABEL = 'обложку Ticketland (desktop или mobile)';
const COMPONENT_URL =
    'https://www.figma.com/design/rYtZ44pDhD9GlMIe5iIWqM/%F0%9F%97%BF-Granit-UI?node-id=4013-136';

// Палитра живёт в main (он кеширует и хеширует её в seed). UI хранит флаг
// «есть ли палитра» только чтобы управлять доступностью кнопки.
let hasPalette = false;
// Счётчик сообщений от main. Извлечение палитры асинхронно: если за время
// извлечения пришло новое сообщение (выделение сменилось), результат устарел.
let mainMessageSeq = 0;

// ── Рендер ──────────────────────────────────────────────────────────────────
// Ошибки показываем тем же серым (--ink-2),
// что и информационные сообщения, — отдельного красного цвета нет. Семантику
// «это ошибка» несём только в aria (assertive live-region), не в цвете.
//
// Если text содержит COMPONENT_LABEL — рендерим статус из DOM-узлов:
// текст до токена + <a> с названием компонента + текст после. Строим через
// createTextNode/createElement (НЕ innerHTML): в сообщениях есть ${node.type} —
// сырой HTML недопустим (инъекция). Если токена нет — обычный textContent.
function setStatus(text: string, isError = false): void {
    const idx = text.indexOf(COMPONENT_LABEL);
    if (idx === -1) {
        statusEl.textContent = text;
    } else {
        statusEl.textContent = '';
        statusEl.appendChild(document.createTextNode(text.slice(0, idx)));

        const link = document.createElement('a');
        link.href = COMPONENT_URL;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = COMPONENT_LABEL;
        statusEl.appendChild(link);

        statusEl.appendChild(document.createTextNode(text.slice(idx + COMPONENT_LABEL.length)));
    }
    if (isError) {
        statusEl.setAttribute('role', 'alert');
        statusEl.setAttribute('aria-live', 'assertive');
    } else {
        statusEl.removeAttribute('role');
        statusEl.setAttribute('aria-live', 'polite');
    }
}

function renderSwatches(palette: string[] | null): void {
    const cells = [...swatchesEl.children] as HTMLDivElement[];
    cells.forEach((cell, i) => {
        const hex = palette?.[i];
        if (hex) {
            cell.style.backgroundColor = hex;
            cell.classList.remove('swatch--empty');
        } else {
            cell.style.backgroundColor = '';
            cell.classList.add('swatch--empty');
        }
    });
}

function setPaletteReady(ready: boolean): void {
    hasPalette = ready;
    recolorBtn.disabled = !ready;
}

// ── Обработка извлечения палитры ──────────────────────────────────────────────
async function handleImageBytes(bytes: Uint8Array, requestId: number): Promise<void> {
    const mySeq = mainMessageSeq;
    setStatus('Извлекаю палитру…');
    setPaletteReady(false);
    renderSwatches(null);
    try {
        const palette = await extractPalette(bytes); // 5 hex (#rrggbb)
        if (mySeq !== mainMessageSeq) return; // устарело — панель уже показывает новое выделение
        renderSwatches(palette);
        postToMain({ type: 'PALETTE', palette, requestId });
        setPaletteReady(true);
        setStatus('Палитра готова. Выберите гармонию и нажмите «Перекрасить»');
    } catch (err) {
        if (mySeq !== mainMessageSeq) return;
        renderSwatches(null);
        setPaletteReady(false);
        const reason = err instanceof Error ? err.message : String(err);
        setStatus('Не удалось извлечь палитру: ' + reason, true);
        console.warn('[ui] extractPalette failed:', err);
    }
}

// ── Приём сообщений от main ──────────────────────────────────────────────────
window.onmessage = (event: MessageEvent) => {
    const msg = event.data.pluginMessage as MainToUI | undefined;
    if (!msg) return;
    mainMessageSeq++;

    switch (msg.type) {
        case 'IMAGE_BYTES':
            void handleImageBytes(msg.bytes, msg.requestId);
            break;
        case 'NO_IMAGE':
            renderSwatches(null);
            setPaletteReady(false);
            setStatus('В инстансе нет изображения — палитру извлечь не из чего', true);
            break;
        case 'ERROR':
            renderSwatches(null);
            setPaletteReady(false);
            setStatus(msg.message, true);
            break;
        default: {
            // Полнота union: при добавлении типа компилятор укажет на пропуск.
            const _exhaustive: never = msg;
            return _exhaustive;
        }
    }
};

// ── Кнопка «Перекрасить» ──────────────────────────────────────────────────────
recolorBtn.addEventListener('click', () => {
    if (!hasPalette) return;
    const harmony = selectedHarmony();
    // Палитру не кладём в запрос — main кеширует её сам (см. types.ts MsgRecolorRequest).
    postToMain({ type: 'RECOLOR_REQUEST', harmony });
});

// Старт: сообщаем main, что UI готов.
postToMain({ type: 'UI_READY' });
