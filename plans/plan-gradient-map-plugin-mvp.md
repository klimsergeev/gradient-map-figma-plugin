# План: gradient-map-plugin (MVP) — v2 (после ревью фронта)

## Цель
Figma-плагин: при выделении одного инстанса компонента «Cover / Desktop cover» извлекает 5-цветную палитру из его слоя-изображения и перекрашивает stop-color всех 11 градиентов брендинговой части по выбранной цветовой гармонии (Analogous/Complementary), детерминированно по палитре. Алгоритмы — порт из `/Users/sergeiklimenko/Cursor Projects/gradient-map`.

## Решения (полностью в CLAUDE.md)
Кратко: только живой инстанс; ровно один в выделении; пиксели через `exportAsync(PNG)`; ColorThief 3.3.1 локально; гармонии Analogous+Complementary; distribution убран (хардкод baseMap `mix`); brand не нужен. Адаптация стопов (RGBA/иммутабельность/прозрачность) — см. секцию «Адаптация стопов» в CLAUDE.md.

## Архитектура
Два бандла: `code.js` (main, есть `figma.*`, нет DOM) + `ui.html`+`ui.js` (iframe, canvas/DOM, ColorThief). Связь — типизированный `postMessage` (`types.ts`, union сообщений).

```
[main] selection: ровно 1 инстанс «Cover / Desktop cover»
   → найти слой-изображение → exportAsync(PNG) ──msg(IMAGE_BYTES)──▶ [ui]
[ui] bytes → Blob → Image → canvas → ColorThief.getPalette → passHslFilter → 5 hex
   ──msg(PALETTE)──▶ [main]
[main] hashPalette→mulberry32 → applyHarmony(стопы 11 нод, baseMap mix)
   → иммутабельная запись node.fills
[ui] панель: гармония (Analogous/Complementary), кнопка «Перекрасить»
```

## Статус (2026-06-09) — MVP закрыт ✅
- ✅ Задачи 1–6 — сделаны и проверены (build/typecheck/33 unit-теста).
- ✅ Задача 7 — приёмка пройдена (`notes/acceptance-task7.md`): H1–H4, E1–E4 ✅; E5 (без картинки) — поведение пересмотрено, ч/б фолбэк принят как допустимое (решение 2026-06-09).
- Бэклог пост-MVP (вне этого плана):
  - `notes/detection-by-name-is-fragile.md` — детекция по `key` вместо имени;
  - `notes/no-image-fallback-accepted.md` — строгий гейт «нет картинки» + кеш-инвалидация при изменении инстанса без перевыделения;
  - `notes/publishing-checklist.md` — публикация приватного плагина MTS;
  - cosmetic: статус «Извлекаю палитру…» незаметен; остальные 4 гармонии.

## Декомпозиция (задачи → исполнитель → зависимости)

| # | Задача | Исполнитель | Зависит |
|---|--------|-------------|---------|
| 1 | **Скаффолд**: package.json, manifest (`editorType:["figma"]`, `documentAccess:"dynamic-page"`, `networkAccess` минимальный), tsconfig, esbuild (2 бандла + `npm run watch`), `@figma/plugin-typings`, `colorthief@3.3.1`. | frontend-developer + `skill-figma-plugin` | — |
| 2 | **Каркас моста + типы**: `types.ts` (union main↔UI сообщений), пустой round-trip postMessage, импорт плагина в Figma, проверка watch-цикла. | frontend-developer | 1 |
| 3 | **Порт ядра** (чистый TS, без DOM/Figma): `color-utils.ts` (hex/rgb/hsl, clampSL, FNV-1a hashPalette, mulberry32, baseMap `mix`), `harmonies/_rotational.ts` (на абстрактную модель стопа `{position, rgb, a}`; прозрачность `a===0` наследует hue соседа; пороги/jitter значение-в-значение), `harmonies/analogous.ts`, `harmonies/complementary.ts`, реестр. **+ unit-тесты**: детерминизм `hashPalette`+`mulberry32`, конвертации, `applyHarmony` на синтетических стопах. | frontend-developer | 1 |
| 4 | **Runtime-discovery анатомии** (внутри плагина): tmp-скрипт дампит дерево выделенного инстанса — имена/типы 11 полосок, их `fills`/`gradientStops` (число стопов, есть ли `a<1`), имя/тип слоя-изображения, глубину. Зафиксировать правило детекции (mainComponent + рекурсивный поиск полосок и слоя-изображения). | frontend-developer (Plugin API в рантайме) | 2 |
| 5 | **Figma-адаптер (main)**: валидация selection (ровно 1 инстанс нужного компонента, async `getMainComponentAsync`), рекурсивный сбор 11 нод-полосок + слоя-изображения, `exportAsync(PNG)` → отправка в UI, приём палитры, иммутабельная запись `node.fills` (clone fills→clone paint→new gradientStops→assign; первый `GRADIENT_*` fill; position/a сохраняем), мост. **Чеклист edge-cases** с `figma.notify`: пустой selection; >1 ноды; не тот компонент; найдено ≠11 полосок; нет изображения (`imageHash===null`/`No image`); fill изображения скрыт; у полоски нет градиента. | frontend-developer | 3, 4 |
| 6 | **UI iframe**: `bytes→Blob→Image→canvas→ColorThief.getPalette` (опции как в исходнике) → `passHslFilter` → добор `[128,128,128]` до 5; панель (выбор гармонии Analogous/Complementary, кнопка «Перекрасить»); мост postMessage. | frontend-developer (UI — при необходимости product-designer) | 2, 3 |
| 7 | **Интеграция и тест в Figma**: прогон на реальном инстансе, проверка детерминизма (та же палитра = тот же результат), обе гармонии, edge-cases из задачи 5. | qa-engineer | 5, 6 |

## Параллелизм
- Старт: задача 1.
- После 1 → 2 и 3 параллельно.
- После 2 → 4 и 6 (6 ждёт ещё 3). После 3 → используется в 5 и 6.
- 5 ждёт 3 и 4. 7 — после 5 и 6.

## Закрытые ревью-риски (учтены в задачах)
- Прозрачность через `color.a`, сохранение `position`/`a` при записи → задачи 3, 5.
- Иммутабельность `node.fills` (clone+assign) → задача 5.
- Выбор градиентного fill (`GRADIENT_*`), порядок/число стопов не менять → задачи 4, 5.
- ColorThief: ровно 3.3.1, опции `getPalette`, `passHslFilter`, добор серым → задачи 1, 6.
- Доставка пикселей: `exportAsync(PNG)` (решение пользователя) → задача 5.
- Детекция: только инстанс, `getMainComponentAsync`, рекурсивный поиск → задачи 4, 5.
- Watch/dev-loop, типы сообщений, unit-тесты ядра → задачи 1, 2, 3.

## Открытые (уточняются в рантайме на задаче 4)
- Точные имена слоёв 11 полосок и слоя-изображения; реальная структура `gradientStops` (число стопов на полоску, наличие `a<1`); финальная формулировка правила детекции.
