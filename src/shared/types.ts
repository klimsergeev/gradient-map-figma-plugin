// Протокол сообщений main (sandbox) ↔ UI (iframe) для postMessage.
// Discriminated union по полю `type`. Используется обоими бандлами:
//   main: figma.ui.postMessage(msg) / figma.ui.onmessage
//   ui:   parent.postMessage({ pluginMessage: msg }, '*') / window.onmessage
//
// Type-only импорт HarmonyId из ядра — стирается при компиляции, рантайм-зависимости
// от src/core/ нет. Так id гармонии не дублируется.
import type { HarmonyId } from '../core/harmonies/index.js';

export type { HarmonyId };

// ── Сериализация через postMessage ────────────────────────────────────────────
// Figma использует structured clone для pluginMessage. Uint8Array клонируется
// корректно (TypedArray поддержан structured clone algorithm), поэтому байты PNG
// шлём как Uint8Array — без конвертации в number[] (экономия памяти/времени).
// Источник результата exportAsync(PNG) — тоже Uint8Array, доп. преобразований нет.

// ── main → UI ──────────────────────────────────────────────────────────────────

/**
 * Байты PNG слоя-изображения для извлечения палитры в UI (ColorThief).
 * `requestId` — номер детекции; UI возвращает его в PALETTE, и main принимает
 * палитру только от последней детекции (выделение могло смениться).
 */
export interface MsgImageBytes {
    type: 'IMAGE_BYTES';
    bytes: Uint8Array;
    requestId: number;
}

/** Изображение отсутствует (No image=True / imageHash===null) — UI показывает сообщение. */
export interface MsgNoImage {
    type: 'NO_IMAGE';
}

/** Ошибочное/невалидное состояние выделения — UI показывает текст ошибки. */
export interface MsgError {
    type: 'ERROR';
    message: string;
}

export type MainToUI = MsgImageBytes | MsgNoImage | MsgError;

// ── UI → main ────────────────────────────────────────────────────────────────

/** UI смонтирован и готов принимать сообщения. */
export interface MsgUiReady {
    type: 'UI_READY';
}

/**
 * Палитра извлечена в UI (ColorThief → passHslFilter → добор до 5).
 * Ровно 5 hex-цветов (#rrggbb). main хеширует её в seed и применяет гармонию.
 */
export interface MsgPalette {
    type: 'PALETTE';
    palette: string[];
    requestId: number; // из IMAGE_BYTES, по которому извлечена палитра
}

/**
 * Запрос на перекраску: выбранная гармония.
 * Палитру main кеширует сам при приёме PALETTE,
 * поэтому в запросе её нет.
 */
export interface MsgRecolorRequest {
    type: 'RECOLOR_REQUEST';
    harmony: HarmonyId;
}

export type UIToMain = MsgUiReady | MsgPalette | MsgRecolorRequest;
