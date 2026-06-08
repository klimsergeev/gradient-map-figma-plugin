# CLAUDE.md — gradient-map-plugin

Проект: Figma-плагин для Ticketland (gradient map). Старт: 2026-06-08.

## Язык
- Общение и комментарии в коммитах — на русском.
- Идентификаторы в коде, имена файлов — на английском.

## Bash и пути
- Все пути с пробелами — в двойных кавычках.
- Использовать абсолютные пути для файловых операций.
- Рабочая директория: `/Users/sergeiklimenko/Cowork/projects/ticketland/2026-06-08-gradient-map-plugin`.

## Git
- НЕ коммитить и НЕ пушить без явного запроса пользователя.
- Не работать напрямую в основной ветке без подтверждения.
- Не делать `git reset --hard`, `push --force` и деструктивные операции без подтверждения.
- Версионирование (semver, теги) — не приоритет проекта. Тег `v0.1.0-mvp` оставлен как метка MVP, но дальше теги/релизы не обязательны — не плодить без запроса.

## Разработка плагина
- Figma Plugin API: sandbox (main thread) + UI (iframe), коммуникация через postMessage.
- Профильные скиллы: `skill-figma-plugin` (разработка), `skill-figma-mcp` (работа с дизайном).
- TypeScript + `@figma/plugin-typings`, сборка через esbuild.

## Оркестрация
- Делегировать профильным агентам (frontend-developer, qa-engineer и т.д.).
- Стандартные процедуры — через скиллы.

## Проект-исходник (база алгоритмов)
- `/Users/sergeiklimenko/Cursor Projects/gradient-map` — чистая статика (vanilla JS, ES-модули, без npm). Read-only.
- Ядро алгоритма: `js/harmonies/_rotational.js` (перекраска stop-color по гармонии).
- Цветовая математика и RNG: `js/color-utils.js` (hex/rgb/hsl, FNV-1a hash → mulberry32, distributions). Переносится почти без изменений.
- Палитра: `js/palette.js` через ColorThief.
- Суть: баннер = 11 слоёв с linearGradient (2–3 стопа) → 5 цветов из изображения → перекраска стопов по цветовой гармонии с seeded-jitter (детерминированно по палитре).

## Решения по MVP
- Объект перекраски: инстанс компонента **«Cover / Desktop cover»** (file `tzybfJRMESc81Sm2jHKpy7`, инстанс-пример `4359:1837`, страница «Figma Plugin» node `4355:1208`). Варианты компонента: `Genre`, `No image`, `Type`. Левая брендинговая часть (`Type=Left`/`.Branding`) — ассет с 11 полосками.
- Детекция (пересмотр 2026-06-09): **структурная, по анатомии** — без имени/key. Цель = выделенная нода ЛЮБОГО типа, внутри которой `collectAnatomy` находит слой `Branding foreground` с **ровно 11** полосками `_z1…_z11` (видимый `GRADIENT_*` fill) + слой `Image content` с изображением. Имя/key самой ноды и мастер-компонента **не участвуют** (`getMainComponentAsync`, проверка типа `INSTANCE`, матчинг по `Cover / Desktop cover` — **удалены**; имя осталось только как человекочитаемая подсказка в notify). **Detached-фреймы, копии, форки другого мастера — поддерживаются** (это фича: красим любой объект с нужной анатомией).
- Выделение: требуем **ровно одну** подходящую ноду, иначе `figma.notify` и выход. Число полосок — **строго 11** (не параметризуется): ≠11 → notify «не тот объект».
- Источник палитры: **отрисованный** слой-изображение через `node.exportAsync({format:'PNG'})` (с учётом кропа/трансформа), не оригинал байтов.
- Поведение без изображения (решение 2026-06-09): инстанс варианта `No image=True` → плагин выдаёт **детерминированный ч/б фолбэк** (палитра вырождается в серую, полоски красятся в ч/б) — это **принято как допустимое поведение**, не дефект. Отдельный notify/блокировка для этого варианта — в бэклоге (`notes/no-image-fallback-accepted.md`). Если слой-изображение физически отсутствует/удалён — `collectAnatomy` возвращает `NO_IMAGE` (notify), но при удалении без перевыделения возможна перекраска по устаревшему кешу — см. ту же заметку.
- Извлечение палитры: бандлим **ровно `colorthief@3.3.1`** (как в исходнике, статический `ColorThief.getPalette(img, {colorCount,quality,colorSpace,ignoreWhite})`), локально в UI iframe. Переносим пост-фильтр `passHslFilter` и добор серым `[128,128,128]` до 5 цветов.
- Гармонии MVP: Analogous + Complementary. Остальные 4 (Triadic, Tetradic, Split-Complementary, Monochromatic) — позже (конфиги переносимы). Brand (восстановление оригинала) — вне скоупа.
- Distribution (mix/zones) **убран** — хардкодим один baseMap (`mix`, `color-utils.js:5`).
- Brand-режим (восстановление оригинала) НЕ нужен — исходные цвета в ассете компонента.

## Адаптация стопов (из ревью)
- В Figma `ColorStop = {position, color: RGBA}`; прозрачность = `color.a` (отдельного `stop-opacity` нет). Правило исходника: стоп с `a === 0` наследует hue ближайшего непрозрачного соседа; полупрозрачные (`0<a<1`) считаются непрозрачными.
- При записи меняем только RGB; `position` и `a` исходного стопа **сохраняем**.
- `node.fills`/`gradientStops` **иммутабельны** — клонировать массив fills → клонировать paint → собрать новый `gradientStops` → присвоить `node.fills` целиком.
- Брать первый fill с `type.startsWith('GRADIENT_')`. Порядок и число стопов не менять — обновлять цвет индекс-в-индекс.
- Все пороги/константы исходника (`clampSL` s:45..90/l:25..65, jitter-retry, `isGray = baseS<5`, baseMap) переносить **значение-в-значение**.

## Анатомия инстанса (ground truth, задача 4; детекция пересмотрена 2026-06-09)
Снято с инстанса `4359:1837` через инспекцию в Figma.
- **Детекция (структурная, 2026-06-09):** `selection` = ровно 1 нода **любого типа** (INSTANCE, FRAME-после-detach, копия, форк). Цель определяется **наличием анатомии** (ниже), а не именем/key/типом. `getMainComponentAsync()`, проверка `type === 'INSTANCE'` и матчинг имени/сета `"Cover / Desktop cover"` — **удалены** из `src/main/adapter.ts` (`detectTarget`). Имя `Cover / Desktop cover` осталось только как человекочитаемая подсказка в текстах notify. Детекция теперь **синхронная** (`detectTarget()`), async-зависимостей нет. Реализация: `detectTarget` → `collectAnatomy(node)`; причина отказа из `collectAnatomy` = сигнал «не тот объект».
- **11 полосок** = **прямые дети ноды `Branding foreground`** (вложенный INSTANCE) с `GRADIENT_LINEAR` fill. Имена кодируют z-порядок: `279_scale_z1, 279_scale_z2, 756_scale_z3, 136_left_z4, 208_scale_z5, 366_scale_z6, 650_scale_z7, 724_scale_z8, 536_scale_z9, 0_scale_z10, 0_lr_z11`. **Упорядочивать по `_z<N>`** (z1→index0 … z11→index10) — этот index идёт в baseMap (как `STRIPES` в исходнике `config.js`). Стопов 2–3, есть `a===0` и `0<a<1`.
- **НЕ полоски** (исключать): сам корневой инстанс имеет свой `GRADIENT_LINEAR` fill (фон); нода `Fade R` внутри `Image` — затемнение. Оба не дети `Branding foreground`, поэтому фильтр «дети Branding foreground» их естественно отсекает.
- **Слой-изображение:** нода `Image content` (RECTANGLE, внутри фрейма `Image`), fill `IMAGE`, `scaleMode=FILL`, `imageTransform` есть (кроп). Палитру берём через `exportAsync({format:'PNG'})` этой ноды (видимое, с кропом). Если `imageHash===null`/`No image` — notify.

## Адаптация под Figma
- Ядро `_rotational.js` завязано на SVG `<stop>` → в Figma это `GradientPaint.gradientStops` (цвета r/g/b/a в 0..1, не hex). Чтение/запись цвета стопа переписать под Figma fills.
- ColorThief — только UI iframe (нужен canvas/Image); в main thread пикселей нет.
