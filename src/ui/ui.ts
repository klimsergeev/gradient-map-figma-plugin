// UI thread (iframe): браузерная среда (DOM, canvas/ImageBitmap), без Figma API.
// Задача 6: извлечение палитры (ColorThief) + панель (гармония, кнопка, статус).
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

/** Текущая выбранная гармония из сегмент-контрола (radio-группа). Дефолт — analogous. */
function selectedHarmony(): HarmonyId {
    const checked = harmonyEl.querySelector<HTMLInputElement>('input[name="harmony"]:checked');
    return (checked?.value as HarmonyId) ?? 'analogous';
}
const statusEl = document.getElementById('status') as HTMLDivElement;

// Палитра живёт в main (он кеширует и хеширует её в seed). UI хранит флаг
// «есть ли палитра» только чтобы управлять доступностью кнопки.
let hasPalette = false;

// ── Рендер ──────────────────────────────────────────────────────────────────
function setStatus(text: string, isError = false): void {
    statusEl.textContent = text;
    statusEl.classList.toggle('status--error', isError);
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
async function handleImageBytes(bytes: Uint8Array): Promise<void> {
    setStatus('Извлекаю палитру…');
    setPaletteReady(false);
    renderSwatches(null);
    try {
        const palette = await extractPalette(bytes); // 5 hex (#rrggbb)
        renderSwatches(palette);
        postToMain({ type: 'PALETTE', palette });
        setPaletteReady(true);
        setStatus('Палитра готова. Выберите гармонию и нажмите «Перекрасить».');
    } catch (err) {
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

    switch (msg.type) {
        case 'INIT':
            // Заглушка round-trip (задача 2). Стартовое состояние UI уже задано в HTML.
            break;
        case 'IMAGE_BYTES':
            void handleImageBytes(msg.bytes);
            break;
        case 'NO_IMAGE':
            renderSwatches(null);
            setPaletteReady(false);
            setStatus('В инстансе нет изображения — палитру извлечь не из чего.', true);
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
