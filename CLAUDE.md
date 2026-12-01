# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Что это за проект, анатомия обложек, структура и публикация — в `README.md`. Здесь только правила работы.

## Язык

- Общение и сообщения коммитов — на русском.
- Идентификаторы в коде и имена файлов — на английском.

## Bash и пути

- Рабочая директория: `/Users/sergeiklimenko/Cowork/projects/ticketland/2026-06-08-gradient-map-plugin`.
- Пути с пробелами — в двойных кавычках; для файловых операций — абсолютные пути.

## Git

- Не коммитить и не пушить без явного запроса пользователя.
- Не работать напрямую в основной ветке без подтверждения.
- `git reset --hard`, `push --force` и другие деструктивные операции — только после подтверждения.
- Версии, теги и релизы не создавать без запроса.

## Команды

```bash
npm run build                              # dist/code.js + dist/ui.html
npm run watch                              # пересборка обоих бандлов
npm run typecheck                          # tsc --noEmit
npm test                                   # vitest run, все src/**/*.test.ts
npx vitest run src/core/dark-tint.test.ts  # один файл
npx vitest run -t "<имя теста>"            # один тест по имени
```

После `npm run build` достаточно перезапустить плагин в Figma Desktop — переимпорт `manifest.json` не нужен.

## Оркестрация и скиллы

- Делегировать профильным агентам (frontend-developer, qa-engineer и т.д.).
- Профильные скиллы: `skill-figma-plugin` (разработка плагина), `skill-figma-mcp` (работа с дизайном в Figma).

## Проект-исходник

- `/Users/sergeiklimenko/Cursor Projects/gradient-map` — **только чтение**, файлы не менять.
- Алгоритмы переносятся из него значение-в-значение: `js/harmonies/_rotational.js` (ядро перекраски), `js/color-utils.js` (цветовая математика, FNV-1a → mulberry32, distributions), `js/palette.js` (ColorThief). Все пороги и константы (`clampSL` s:45..90 / l:25..65, jitter-retry, `isGray = baseS < 5`, baseMap) — без изменений. Единственное намеренное отличие: в `_rotational.ts` число вариантов берётся как максимум длин списков hue/L/S, чтобы второй L/S-вариант monochromatic был достижим; вывод остальных гармоний от этого не меняется.

## Архитектура и ограничения сборки

- `src/core` — чистый порт без `figma.*` и DOM; вся тестируемая логика живёт здесь. `src/main/adapter.ts` — детекция, анатомия, чтение и запись fills. `src/main/code.ts` — мост сообщений, экспорт PNG, кеш палитры, перекраска. Анатомия не кешируется: перекраска заново вызывает `detectTarget` на момент клика. Палитра принимается только для последней детекции (`requestId` в `IMAGE_BYTES`/`PALETTE`); устаревшие результаты экспорта и извлечения отбрасываются в main и UI. `src/shared/types.ts` — протокол main↔UI (discriminated union по `type`). `src/ui` — панель и ColorThief.
- ColorThief — только в UI iframe (нужен canvas); в main thread пикселей нет.
- Main-бандл собирается с target `es2017`: песочница Figma не понимает `??` и `?.`. В исходниках их писать можно — esbuild транспилирует. Target не повышать.
- JS интерфейса инлайнится в `dist/ui.html` на место маркера-комментария в `src/ui/ui.html` (`esbuild.config.js`). Маркер не удалять.
- Бандлится ровно `colorthief@3.3.1`, без сети (`networkAccess: none` в манифесте).

## Инварианты детекции

- Тип обложки (`desktop` / `mobile`) определяется **только по анатомии**: сначала `collectAnatomyDesktop`, при неуспехе — `collectAnatomyMobile`. Имя, key, тип ноды и мастер-компонент не использовать. Detached-фреймы и копии должны продолжать работать.
- Детекция синхронная: без `getMainComponentAsync` и других `await`.
- В выделении ровно одна нода. Число полосок строгое: десктоп — 11 (упорядочены по `_z<N>`), мобайл — 6 (прямые дети `BG`, по порядку обхода). Иное число — отказ с понятной причиной. У каждой полоски 2 или 3 стопа градиента (ядро другого не умеет); иное — тоже отказ с причиной, которую `detectTarget` не подменяет обобщённой (флаг `recognized`).
- Диммеры мобильной обложки ищутся **структурно** (`findDimmerContainers`: контейнер с прямыми детьми `Mask` и `Color`), не по имени `Dimmer` — имена диммеров в инстансах расходятся с мастером.
- Подсказка `обложку Ticketland (desktop или mobile)` в текстах отказа должна дословно совпадать в `TARGET_HINT` (`adapter.ts`) и `COMPONENT_LABEL` (`ui.ts`): UI заменяет её на ссылку.

## Инварианты записи цвета

- `node.fills` и `gradientStops` иммутабельны: клонировать массив fills → собрать новый paint → новый `gradientStops` → присвоить `node.fills` целиком.
- Брать первый видимый fill с `type.startsWith('GRADIENT_')`. Порядок и число стопов не менять, цвет обновлять индекс-в-индекс.
- У стопа меняется только RGB; `position` и `color.a` исходного стопа сохраняются. Стоп с `a === 0` наследует hue ближайшего непрозрачного соседа; полупрозрачные (`0 < a < 1`) считаются непрозрачными.
- SOLID-paint записывать свежим литералом **без `boundVariables`** (`writeSolidColor`): иначе привязка к переменной библиотеки перебивает записанный цвет.
- Фон перекрашивается детерминированно, без RNG: десктоп — `retintBackground` от `palette[0]` (L стопов сохраняется, меняются H и S); мобайл — все SOLID-зоны в один цвет `darkestStopColor(recolored)`.
- Экспорт `Image content` — с `constraint: { type: 'WIDTH', value: 1024 }`: без нормализации десктоп и мобайл с одним фото дают разные палитры.
- baseMap: десктоп — `DISTRIBUTIONS.mix.map`, мобайл — `[0,1,2,3,4,0]`. Режимы distribution (mix/zones) и brand-режим не возвращать без запроса.
