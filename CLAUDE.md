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

## Решения (десктоп + мобайл)
- Объекты перекраски — **две обложки**: **«Cover / Desktop cover»** (инстанс-пример `4359:1837`) и **«Cover / Mobile cover»** (инстанс-пример `4287:2440` в файле «🗿 Granit UI») — отдельные компоненты, не варианты. Страница «Figma Plugin» node `4355:1208`. Плагин **автоматически** определяет тип по анатомии.
- Детекция (структурная, по анатомии — без имени/key; **двухрежимная с 2026-06-15**): `detectTarget` пробует **десктоп** (`collectAnatomyDesktop`), при неуспехе — **мобайл** (`collectAnatomyMobile`); результат тегируется `kind: 'desktop' | 'mobile'`. Имя/key ноды и мастер-компонента **не участвуют** (синхронно, без `getMainComponentAsync`). Detached-фреймы, копии, форки — поддерживаются. При провале обеих веток — обобщённый notify «не похож на обложку Ticketland (desktop или mobile)». Десктоп: слой `Branding foreground` с **ровно 11** полосками `_z1…_z11` + `Image content`. Мобайл — см. секцию «Мобильная обложка».
- Выделение: **ровно одна** подходящая нода. Число полосок: десктоп — **строго 11** (по `_z<N>`), мобайл — **6** (VECTOR в группе `BG`, по порядку детей); ≠ ожидаемого → notify «не тот объект».
- Источник палитры (оба kind): **отрисованный** слой `Image content` через `node.exportAsync` (с кропом/трансформом), не оригинал байтов. **Экспорт нормализован по ширине — `constraint: { type: 'WIDTH', value: 1024 }`** (фикс 2026-07-13, `detectAndExport` в `code.ts`): десктоп и мобайл делят один `imageHash`, но разное разрешение ноды (1026×684 vs 360×240) давало разные палитры (ColorThief квантует по-разному); фикс-ширина 1024 → палитра консистентна между обложками одного фото.
- Перекраска фона — оба kind, always-on, детерминирована (`palette[0]`, без RNG):
  - **Десктоп:** фоновый **градиент** корневой ноды (первый `GRADIENT_*` fill) → `retintBackground` (`src/core/background.ts`): сохраняем `position`/`a`/**светлоту L** стопов, меняем H+S. Best-effort.
  - **Мобайл (детект диммеров переписан 2026-07-13):** 5 SOLID-зон (корень + `Branding` + 3× `Color` из диммеров) → **единый тёмный тинт** `darkestStopColor(recolored)` (самый тёмный видимый стоп перекрашенной заливки, `src/core/dark-tint.ts`). Все диммеры одного цвета. Детект диммеров — **структурный**: `findDimmerContainers` (контейнер с прямыми детьми `Mask`+`Color`) → `pushDimmerColor` целится в ребёнка `Color` (НЕ по имени `Dimmer` — имена диммеров нестабильны). `retintSolid` удалён. `writeSolidColor` строит paint без `boundVariables` (реально нужно: `Color` над фото привязан к переменной `garnet-700`).
  - Зачем: иначе сквозь прозрачные стопы полосок просвечивает старый фиксированный бордовый фон и конфликтует с контрастными гармониями.
- Поведение без изображения: вариант `No image=True` → **детерминированный ч/б фолбэк** (серая палитра → ч/б) — **принято как допустимое**, не дефект. Если слой-изображение удалён — `NO_IMAGE` (notify); при удалении без перевыделения возможна перекраска по устаревшему кешу (бэклог: строгий гейт + кеш-инвалидация).
- Извлечение палитры: бандлим **ровно `colorthief@3.3.1`**, локально в UI iframe; пост-фильтр `passHslFilter` + добор серым `[128,128,128]` до 5 цветов.
- Гармонии: 6 — Analogous, Complementary, Triadic, Tetradic, Split-Complementary, Monochromatic (порт из исходника значение-в-значение). UI (редизайн 2026-06-13): **светлая панель, круглые иконочные чипы-гармонии** (дефолт `analogous`), ошибки **серым** (не красным), ссылка-подсказка «обложку Ticketland (desktop или mobile)»; кастомная шапка убрана — заголовок/крестик даёт нативная рамка окна.
- baseMap: десктоп — `mix` (11 элементов, `color-utils`), мобайл — `[0,1,2,3,4,0]` (6). Distribution (mix/zones) убран. Brand-режим (восстановление оригинала) вне скоупа.

## Адаптация стопов (из ревью)
- В Figma `ColorStop = {position, color: RGBA}`; прозрачность = `color.a` (отдельного `stop-opacity` нет). Правило исходника: стоп с `a === 0` наследует hue ближайшего непрозрачного соседа; полупрозрачные (`0<a<1`) считаются непрозрачными.
- При записи меняем только RGB; `position` и `a` исходного стопа **сохраняем**.
- `node.fills`/`gradientStops` **иммутабельны** — клонировать массив fills → клонировать paint → собрать новый `gradientStops` → присвоить `node.fills` целиком.
- Брать первый fill с `type.startsWith('GRADIENT_')`. Порядок и число стопов не менять — обновлять цвет индекс-в-индекс.
- Все пороги/константы исходника (`clampSL` s:45..90/l:25..65, jitter-retry, `isGray = baseS<5`, baseMap) переносить **значение-в-значение**.

## Анатомия ДЕСКТОПНОЙ обложки (ground truth, снято с `4359:1837`)
- **Детекция** (`detectTarget` → `collectAnatomyDesktop`, синхронно): цель — нода **любого типа** с нужной анатомией; имя/key/тип не участвуют.
- **11 полосок** = **прямые дети ноды `Branding foreground`** (вложенный INSTANCE) с `GRADIENT_LINEAR` fill. Имена кодируют z-порядок: `279_scale_z1, 279_scale_z2, 756_scale_z3, 136_left_z4, 208_scale_z5, 366_scale_z6, 650_scale_z7, 724_scale_z8, 536_scale_z9, 0_scale_z10, 0_lr_z11`. **Упорядочивать по `_z<N>`** (z1→index0 … z11→index10) — index идёт в baseMap. Стопов 2–3, есть `a===0` и `0<a<1`.
- **Фон** (перекрашивается отдельно): корневой инстанс имеет свой `GRADIENT_LINEAR` fill (`#640F2A → #DA4126`, 2 опаковых стопа). Нода `Fade R` внутри `Image` — затемнение, не трогаем.
- **Слой-изображение:** `Image content` (RECTANGLE, в фрейме `Image`), `IMAGE` fill, `scaleMode=FILL`, кроп. Палитра через `exportAsync({format:'PNG'})`.

## Анатомия МОБИЛЬНОЙ обложки (ground truth, снято с `4287:2440`, обновлено 2026-07-13)
Компонент **«Cover / Mobile cover»** (отдельный, не вариант десктопа). Тестовый инстанс — файл **«🗿 Granit UI»** (`rYtZ44pDhD9GlMIe5iIWqM`, branch `btSBTzPsahno8rechobUQM`), секция `4287:2689` (десктоп `4287:2439` + мобайл `4287:2440`). Реализация: `collectAnatomyMobile` в `src/main/adapter.ts`. План: `plans/plan-plugin-update.md`.
- **Источник палитры:** `Image content` (внутри `Image`) — то же имя/логика, что десктоп; `noImage`-контракт. Экспорт нормализован `constraint WIDTH 1024` (см. «Решения»).
- **6 стопов (gradient)** = ноды `0_scale_z1…0_scale_z6` (VECTOR, `GRADIENT_LINEAR`, 2–3 стопа) — прямые дети группы `BG` (внутри инстанса `Branding`). Сбор ограничен `BG` (`findByName(branding,'BG')` → `collectGradientStripes(bg)`) — порядок по обходу детей (0..5), `EXPECTED_LINES=6`. Маски-фейды диммеров (`Mask`, GRADIENT-альфа) — **вне `BG`**, исключаются.
- **5 SOLID-зон → ЕДИНЫЙ тёмный тинт:** `root` (`#6c1315`) + `Branding` (`#6c1315`) + **3× `Color`** — солид-ребёнок каждого из **трёх диммеров**. Диммер = контейнер (FRAME/GROUP) с прямыми детьми `Mask` (GRADIENT-альфа, фейд) **и** `Color` (SOLID). Имена диммеров в инстансе нестабильны: `Mask group` (над фото, `Color` `#6e140f`, привязан к переменной `garnet-700`) + 2× `Dimmer` (в `Branding`, `Color` `#6c1315`, без привязки).
- **Детект диммеров — структурный** (`findDimmerContainers` = `root.findAll` по признаку «прямой ребёнок `Mask` И прямой ребёнок `Color`») → `pushDimmerColor` (`findByName(container,'Color')` → его SOLID fillIndex). НЕ по имени `Dimmer` (`findAllByName('Dimmer')`/`pushSolidChild` заменены — имена уже расходились мастер↔инстанс). root/Branding — `pushSolidTarget`. Best-effort. `writeSolidColor` строит paint без `boundVariables` (нужно для `Color` над фото — он привязан).
- **Цвет всех 5 зон = `darkestStopColor(recolored)`** — самый тёмный по светлоте L **видимый** (`a>0`) стоп среди перекрашенных 6 градиентов (`src/core/dark-tint.ts`). НЕ `retintSolid` (удалён): требование — все диммеры одного цвета = тёмный край заливки.
- baseMap мобайла — `[0,1,2,3,4,0]` (раскладку дизайнер может уточнить).

## Адаптация под Figma
- Ядро `_rotational.js` завязано на SVG `<stop>` → в Figma это `GradientPaint.gradientStops` (цвета r/g/b/a в 0..1, не hex). Чтение/запись цвета стопа переписаны под Figma fills.
- ColorThief — только UI iframe (нужен canvas/Image); в main thread пикселей нет.
- **bound variables:** запись SOLID-фона строит свежий paint **без `boundVariables`** — иначе привязка цвета к переменной библиотеки перебивает запись (`writeSolidColor` в `adapter.ts`).

## Публикация
- Плагин **опубликован приватно в орг МТС** под именем листинга **«Grani Covers — обложки Ticketland»** (≠ `manifest.name="Gradient Map"`). Plugin ID в манифесте — `1646864101050133549` (реальный; по нему Publish обновляет тот же плагин, а не создаёт новый).
- **Переопубликовать:** `npm run build` → Figma Desktop → Plugins → Manage plugins → у плагина **Publish new version** (если нет — Locate local version → `manifest.json`) → Release notes → Publish. Приватный орг-плагин ревью не проходит, обновление сразу.
- **Опубликованная версия пока со старым кодом** (без мобильной обложки) — нужно переопубликовать. Артефакты листинга — `notes/plugin-listing-copy.md`, `notes/publishing-checklist.md`, `assets/Icon.png`, `assets/Cover.jpg`.
