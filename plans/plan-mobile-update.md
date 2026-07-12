# План: обновление мобильной обложки (mobile-update)

Ветка: `mobile-update` (от `main` @ `56251d1`).

## Контекст
Дизайн мобильной обложки **«Cover / Mobile cover»** обновлён (новый инстанс `4409:646`). Анатомия изменилась — добавлены слои-диммеры. **Новая анатомия заменяет старую** (решение пользователя): старые `Line`/`Mask group` больше не поддерживаем, `collectAnatomyMobile` переписываем.

## Новая анатомия (ground truth, рантайм-дамп инстанса `4409:646`)
- **Корень** `Cover / Mobile cover`: SOLID `rgb 0.400,0.235,0.090` (≈#663C17, коричневый), `colorVar=none`.
- **`Image`** →
  - **`Image content`** (RECTANGLE, IMAGE, `imageHash` есть, FILL+transform) — **источник палитры**.
  - **`Dimmer`** (GROUP) → `Mask` (GRADIENT_LINEAR, чёрный 0→1 альфа — **альфа-маска**) + **`Color`** (SOLID `#6e140f`, `colorVar=none`) — фейд изображения.
- **`Info`** → **`Branding`** (INSTANCE, SOLID `#6e140f`, `colorVar=none`) →
  - **`BG`** (FRAME) → **6 градиентов** `0_scale_z1…0_scale_z6` (VECTOR, GRADIENT_LINEAR, 2–3 стопа, прозрачность) — **перекрашиваемые стопы**. Теперь с **`_z`-суффиксами**.
  - **`Dimmer top`** (GROUP) → `Mask` (GRADIENT альфа) + **`Dimmer`** (SOLID `#6e140f`) — **новый**.
  - **`Dimmer bottom`** (GROUP) → `Mask` (GRADIENT альфа) + **`Color`** (SOLID `#6e140f`) — **новый**.
  - (`Badges`, `Content`, `Buttons` — UI, многие солиды привязаны к переменным; НЕ трогаем.)

## ⚠️ Почему текущий код ломается
`collectAnatomyMobile` собирает gradient-fill ноды по **всему поддереву `Branding`**. Теперь там, кроме 6 стопов `BG`, есть 2 `Mask`-градиента диммеров (top/bottom) → найдёт **8 ≠ 6** → детекция падает. **Чинить: сбор стопов ограничить узлом `BG`** (маски диммеров вне `BG`, исключаются сами).

## Цели перекраски (решения пользователя)
- **Стопы (gradient):** 6 в `BG`. **Упорядочивать по порядку детей `BG`** (НЕ по `_z`): `BG` содержит ровно 6 стопов (маски диммеров — вне `BG`), порядок детей = z-порядок. Реализация = передать в `collectGradientStripes` узел **`BG`** вместо `branding` (одна правка; `parseZIndex` НЕ вводим в мобайл). EXPECTED = 6.
- **SOLID-таргеты — 5 шт.** (ретинт `retintSolid`, как сейчас): **корень** (`det.target`) + **`Branding`** + 3 диммер-солида: `Image/Dimmer/Color`, `Dimmer top`/(solid), `Dimmer bottom`/(solid).
- **Источник палитры:** `Image content`.
- **ИСКЛЮЧИТЬ:** 3 `Mask` (альфа-градиенты диммеров) — не цветные таргеты; UI-солиды (Badges/Content/Buttons).
- **Привязки переменных:** все 5 таргетов `colorVar=none` → отвязка не нужна (но `writeSolidColor` всё равно строит paint без `boundVariables` — безвредно).

## Детекция SOLID-таргетов (структурно, не по цвету — после перекраски бордовый исчезает)
Имена неоднозначны (два `Color`, `Dimmer` = и группа, и солид) → навигация по структуре:
1. **корень** — SOLID fill на `det.target`.
2. **`Branding`** (`findByName`) — его SOLID fill.
3. **`Dimmer top`** (`findByName`) → его SOLID-дочерний fill.
4. **`Dimmer bottom`** (`findByName`) → его SOLID-дочерний fill.
5. **`Image/Dimmer/Color`** — `findByName('Image')` → внутри него GROUP `Dimmer` → её SOLID-дочерний fill (скоуп под `Image`, чтобы не спутать с солидом `Dimmer` внутри `Dimmer top`).
Best-effort: не найден таргет — пропускаем (не падаем).

## Декомпозиция
| # | Задача | Исполнитель | Зависит |
|---|--------|-------------|---------|
| 1 | ✅ Ветка `mobile-update` | git-ops | — |
| 2 | ✅ Discovery новой анатомии (рантайм-дамп) | frontend-developer + пользователь | 1 |
| 3 | **Переписать `collectAnatomyMobile`** под новую анатомию: стопы из `BG` (6, по `_z`), 5 SOLID-таргетов (структурно), `Image content`, исключить маски. + **удалить временный inspect** (`src/main/inspect.ts` + хук в `code.ts`). `code.ts`/`recolor`/`retintSolid`/baseMap — без изменений (цикл по солид-таргетам уже есть, baseMap мобайла `[0,1,2,3,4,0]` на 6). Десктоп не трогать. | frontend-developer | 2 |
| 4 | **Приёмка**: обновить `notes/acceptance-mobile-cover.md` под новую анатомию (6 стопов, 5 солид-зон, диммеры); регрессия десктопа; прогон пользователя | qa-engineer + пользователь | 3 |
| 5 | CLAUDE.md — обновить секцию «Анатомия МОБИЛЬНОЙ обложки» под новую | оркестратор | 4 |
| 6 | Коммит + мёрж в `main` | git-ops | 4 |

## Правки по ревью фронта (2026-06-17) — учтено в задаче 3
- **Стопы:** `collectGradientStripes(BG, …)` (найти `BG` = `findByName(branding, 'BG')`). Child-order (как сейчас, zIndex = `out.length`). Сохранить `EXPECTED_LINES=6`-гард, текст привязать к `BG`. `parseZIndex` в мобайл НЕ вводим.
- **5 SOLID-таргетов — структурная навигация (без ложных матчей):**
  1. корень — `pushSolidTarget(root)` (fill самой ноды).
  2. `Branding` — `pushSolidTarget(branding)` (несёт SOLID fill).
  3. `Image/Dimmer/Color` — `const img = findByName(root,'Image')` → `findByName(img,'Dimmer')` (GROUP) → **`pushSolidChild(...)`**.
  4. `Dimmer top` — `findByName(branding,'Dimmer top')` → `pushSolidChild(...)`.
  5. `Dimmer bottom` — `findByName(branding,'Dimmer bottom')` → `pushSolidChild(...)`.
  - **Новый хелпер `pushSolidChild(parent)`**: первый прямой ребёнок с `firstSolidFillIndex(child.fills)>=0` → `{node, fillIndex}`. (Диммеры — GROUP, свой SOLID fill НЕ несут — `pushSolidTarget` на них вернёт -1; солид у ребёнка.) НЕ искать диммер-солиды по именам `Dimmer`/`Color` напрямую (неоднозначны).
  - Все 5 — **best-effort** (нет таргета → пропуск, детекция не падает).
- **Анкер-константы:** обновить набор — добавить `BG`, `Dimmer top`, `Dimmer bottom` (+ навигационные `Image`, `Dimmer`); убрать/переосмыслить `MOBILE_IMAGE_FRAME_NAME`/`MOBILE_COLOR_NAME` (теперь промежуточные узлы навигации, не прямые таргеты).
- **Edge-cases (reason + ранний выход / best-effort):** `BG` не найден → «не найдена группа BG…»; ≠6 стопов в `BG` → гард с текстом про `BG`; `Image content` — через общий `findImageNode`/`noImage` (переиспользуется); диммер без SOLID-ребёнка → `pushSolidChild` молча пропускает (best-effort).
- **Удаление inspect — ТРИ точки** по маркеру `// ВРЕМЕННО: mobile-update discovery`: импорт (`code.ts:21-22`), блок-дамп (`code.ts:71-77`), файл `src/main/inspect.ts`. Проверить, что сборка без висячего импорта.
- **Синхронизировать комментарии:** `code.ts` (про порядок стопов мобайла) и `src/core/mobile-basemap.test.ts` (комментарии про «порядок детей» остаются верны — child-order сохранён); висячие ссылки на `plan-mobile-cover-anatomy.md` в `adapter.ts:32`/`code.ts:28` → на `plan-mobile-update.md`.
- **Приёмка (задача 4):** сменить тестовый инстанс в `notes/acceptance-mobile-cover.md` со старого `4393:976` на **`4409:646`** (старая анатомия больше не поддерживается).
- **Типы НЕ менять:** `BackgroundPlan{kind:'solid';targets:SolidTarget[]}`, `recolor`-цикл — на 5 таргетах работают как есть.

## Не трогаем
Десктоп (`collectAnatomyDesktop`), ядро (`applyHarmony`, `retintBackground`, `retintSolid`), UI/мост/протокол, палитра, `code.ts`/`recolor`/`BASE_MAP_MOBILE` (логика; только комментарии). baseMap мобайла без изменений (6 стопов).

## Открытые вопросы
- Раскладка `baseMap` мобайла `[0,1,2,3,4,0]` — визуальная, дизайнер может уточнить (бэклог).
