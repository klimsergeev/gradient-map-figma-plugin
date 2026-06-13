# Кастомные шрифты в Figma-плагине: UI-панель vs текст на канвасе

**Дата исследования:** 2026-06-10
**Вопрос:** можно ли в нашем Figma-плагине использовать кастомные (брендовые) шрифты — (1) в UI-панели плагина и (2) при записи текста на канвас через `figma.*` API.
**Контекст проекта:** плагин (не виджет). UI в iframe, бандлится esbuild в один `dist/ui.html` (JS инлайнится как `<script>`). `manifest.json` → `networkAccess.allowedDomains: ["none"]` (внешняя сеть запрещена). Источник: `manifest.json:9-12`, `esbuild.config.js:1-3,39-48`.

> Важно: это **два разных вопроса с разными ответами**. «Шрифт в UI плагина» (обычный веб-iframe) и «шрифт в тексте на канвасе» (через `figma.loadFontAsync`) — не связаны между собой.

---

## TL;DR (короткие выводы)

| Контекст | Кастомный брендовый шрифт? | Как |
|----------|---------------------------|-----|
| **1. UI-панель плагина (iframe)** | **ДА** | Вшить шрифт **локально в `ui.html` через `@font-face` с `data:`-URI (base64)**. Работает даже при `allowedDomains: ["none"]` — `data:` разрешён дефолтным CSP. CDN (Google Fonts) при нашей конфигурации **заблокирован**. |
| **2. Текст на канвасе (`figma.*`)** | **НЕТ** (в общем случае) | Плагин **не может «принести свой» шрифт** на канвас. Доступны только шрифты, уже доступные редактору Figma: дефолтные Figma-шрифты, shared organization fonts, локально установленные в ОС (через Font Helper). Брендовый шрифт нужно сначала установить/добавить в Figma — тогда `loadFontAsync` его увидит. |

---

## Контекст 1 — Шрифты в UI-панели плагина (iframe)

### Это обычная веб-страница?

Да. UI плагина — это iframe с полноценным браузерным окружением.

> «To use browser APIs or show a custom UI for your plugin, you need to create an `<iframe>` … Inside of this `<iframe>`, you can write any HTML/JavaScript and access any browser APIs.»
> — [How Plugins Run | Figma Developer Docs](https://developers.figma.com/docs/plugins/how-plugins-run/)

Соответственно, `@font-face`, `@import`, `<link>` в CSS работают как в обычном вебе — ограничивает только сеть/CSP.

### Дефолтный шрифт без подключения: Inter

Figma **предзагружает Inter** для UI плагинов — его не нужно подключать и не нужно добавлять в `allowedDomains`.

> «Note that we preload the Inter font for use in plugins, so you don't need to include an Inter font source in your `allowedDomains`.»
> — [Plugin Manifest | Figma Developer Docs](https://developers.figma.com/docs/plugins/manifest/)

То есть «из коробки» в iframe доступен Inter (+ системные шрифты ОС по стандартным CSS-fallback'ам). Брендовый шрифт нужно подключать самому.

### Как `networkAccess: ["none"]` влияет на шрифты в iframe

`allowedDomains` управляет тем, **к каким доменам плагин может ходить по сети**. Запреты применяются как Content Security Policy (CSP).

> «If a request originates from your plugin to a domain not in `allowedDomains`, Figma blocks the request and throws a [content-security policy (CSP)] error.»
> — [Making Network Requests | Figma Developer Docs](https://developers.figma.com/docs/plugins/making-network-requests/)

> «`none` … prevents all network access. Use this if your plugin doesn't make any network requests.»
> — [Making Network Requests | Figma Developer Docs](https://developers.figma.com/docs/plugins/making-network-requests/)

**Что это значит для шрифтов в нашем случае (`["none"]`):**

- **Шрифт с CDN (Google Fonts, свой сервер) — ЗАБЛОКИРОВАН.** Любой сетевой запрос к `fonts.googleapis.com` / `fonts.gstatic.com` / стороннему URL отвалится с CSP-ошибкой. Чтобы он работал, пришлось бы прописать домены и CSS, и бинарей шрифта в `allowedDomains` (и снять `none`). Подтверждение, что Google Fonts требуют сетевой настройки и без неё ловят CSP-ошибку: [Font-face in plugin UI | Figma Forum](https://forum.figma.com/t/font-face-in-plugin-ui/26733) (tank666, июль 2022) и [Figma plugin — published version doesn't load google fonts | Figma Forum](https://forum.figma.com/t/figma-plugin-published-version-doesnt-load-google-fonts/60869) (CSP-ошибки при публикации без корректного `networkAccess`).

- **Локально вшитый шрифт через `data:`-URI (base64) — РАЗРЕШЁН даже при `["none"]`.** Дефолтный CSP плагина — `default-src data:`. То есть `data:` — это явно разрешённый источник, сеть не нужна.

  Дословно из официальной доки (текст CSP-ошибки, который показывает действующую политику):
  > «Refused to connect to 'https://httpbin.org/' because it violates the following Content Security Policy directive: `"default-src data:"`.»
  > — [Making Network Requests | Figma Developer Docs](https://developers.figma.com/docs/plugins/making-network-requests/)

  То есть директива по умолчанию — `default-src data:`: внешний домен блокируется, а `data:` остаётся доступным. Это и есть «лазейка» для локального шрифта без сети.

### Можно ли вшить шрифт в `ui.html` локально (base64 `@font-face`) при запрете сети?

**Да.** Это и есть рекомендуемый для нас способ. Ресурсы в UI плагина можно либо подключать по URL (нужна сеть + домен в манифесте), либо **встраивать как data-URL прямо в код** — последнее не требует сети и проходит дефолтный CSP `default-src data:`.

Подтверждение, что `data:`/`blob:` входят в разрешённые источники CSP плагина по умолчанию (видно из реального текста директивы в форумной ветке про CSP UI):
> CSP-директива вида `default-src data: blob: …` — `data:` и `blob:` разрешены; при этом `'unsafe-inline'` для скриптов **не** входит в дефолт.
> — [Refused to execute inline script … CSP directive | Figma Forum](https://forum.figma.com/ask-the-community-7/refused-to-execute-inline-script-because-it-violates-the-following-content-security-policy-directive-33827) (обсуждение, март 2024; домены сверх `data:`/`blob:` в той цитате — из манифеста самого автора, не дефолт)

Практически: берём `.woff2` брендового шрифта → кодируем в base64 → кладём в CSS как
```css
@font-face {
  font-family: "BrandFont";
  src: url("data:font/woff2;base64,<...>") format("woff2");
}
```
Этот CSS инлайнится в `dist/ui.html` (наш бандл уже инлайнит UI в один HTML-файл — `esbuild.config.js:1-3,39-48`). Сеть не нужна, `allowedDomains: ["none"]` менять не требуется.

### Нюанс про инлайн-скрипты (для нашего билда не проблема)

Дефолтный CSP не содержит `'unsafe-inline'` для скриптов (см. ту же форумную ветку выше). Наш UI инлайнит JS как `<script>…</script>` в `ui.html` (`esbuild.config.js:42`) и работает, потому что Figma показывает наш файл через `figma.showUI(__html__)` — содержимое HTML-файла отображается в iframe внутри Figma:

> «Figma displays the contents of your HTML file in an `<iframe>` inside of Figma.»
> — [Creating a User Interface | Figma Developer Docs](https://developers.figma.com/docs/plugins/creating-ui/)

Ограничение `'unsafe-inline'` (требование hash/nonce для `<script>`) на практике бьёт по **внешне-хостируемым** UI (когда iframe грузится с вашего домена). Для **шрифтов** это вообще нерелевантно: `@font-face` с `data:` — это про CSS/`default-src`, а не про `script-src`. Наш кейс с локальным base64-шрифтом проходит без вопросов.

---

## Контекст 2 — Шрифты при записи текста на канвас (`figma.*` API)

### `figma.loadFontAsync` не грузит шрифты «из интернета»

Главный факт: загрузить можно **только то, что уже доступно редактору Figma**.

> «This function only works to load fonts _already accessible in the Figma editor_ available to _plugins_. It does not load fonts from the internet.»
> — [loadFontAsync | Figma Developer Docs](https://developers.figma.com/docs/plugins/api/properties/figma-loadfontasync/)

Сигнатура: `loadFontAsync(fontName: FontName): Promise<void>`. Шрифт обязан быть загружен перед изменением свойств, влияющих на рендер текста (`.characters`, `.fontSize`, `.fontName`, `textStyleId`, `letterSpacing`, `lineHeight` и т.д.):

> «Changing the content of a text node requires its font to be loaded» / «fonts are not always available».
> — [Working with Text | Figma Developer Docs](https://developers.figma.com/docs/plugins/working-with-text/)

### Какие шрифты доступны: только то, что есть в редакторе

`figma.listAvailableFontsAsync()` возвращает ровно тот же набор, что и в пикере шрифтов Figma:

> «returns the lists of currently available fonts, which should be the same list as the one you'd see if you manually used the font picker.»
> — [listAvailableFontsAsync — Working with Text | Figma Developer Docs](https://developers.figma.com/docs/plugins/working-with-text/)

А пикер Figma = дефолтные шрифты Figma + shared organization fonts + локально установленные в ОС шрифты (последние — через приложение Figma Font Helper для веб-версии). Подтверждение, что плагину доступны только эти источники:

> «You can only use the fonts that are installed in the user's OS, shared organization fonts, and Google fonts.»
> — [Loading fonts in a plugin | Figma Forum](https://forum.figma.com/ask-the-community-7/loading-fonts-in-a-plugin-25747) (агрегировано из ответов сообщества по официальному API)

### Можно ли «принести свой» шрифт из плагина на канвас?

**Нет.** Плагин **не может внедрить на канвас шрифт, которого нет в Figma**. Нет публичного API, чтобы зарегистрировать произвольный шрифт-файл из плагина. Брендовый шрифт сначала должен попасть в редактор одним из штатных способов (установлен в ОС у пользователя + Font Helper; либо добавлен как shared organization font в Enterprise/Org-плане) — только после этого `loadFontAsync({ family: "BrandFont", style: "Regular" })` сработает.

> «Figma does not have any public APIs that provide information about font sources or selectors in the font picker.»
> — [Does Figma API allow us to know font provider | Figma Forum](https://forum.figma.com/ask-the-community-7/does-figma-api-allow-us-to-know-font-provider-36629)

Здесь `networkAccess` **ни при чём**: шрифты на канвасе идут через движок Figma, а не через сеть плагина. `allowedDomains: ["none"]` этот контекст не ограничивает и не разблокирует.

### Что будет, если шрифта нет (missing font)

> «You will need to check `text.hasMissingFont` before loading a font.»
> — [Working with Text | Figma Developer Docs](https://developers.figma.com/docs/plugins/working-with-text/)

Если в файле есть текст со шрифтом, недоступным редактору, текст **остаётся видимым** (Figma хранит pre-rendered контуры), но **не редактируется**, пока шрифт не станет доступен ([Working with Text](https://developers.figma.com/docs/plugins/working-with-text/)). Попытка изменить текст с незагруженным/недоступным шрифтом приведёт к ошибке — поэтому перед записью всегда `hasMissingFont` → `loadFontAsync`.

---

## Практическая рекомендация под наш кейс

**Если брендовый шрифт нужен в UI-панели плагина (наиболее вероятный сценарий):**
- Используем **локальный `@font-face` с `data:`-URI (base64 `.woff2`)**, инлайним в `ui.html`. Это работает при текущем `allowedDomains: ["none"]` — менять манифест и открывать сеть **не нужно**.
- Не подключаем Google Fonts/CDN: при `["none"]` это упрётся в CSP. (Альтернатива «прописать домены Google Fonts в манифест» хуже: тянет внешнюю зависимость и сеть в плагин, который мы намеренно держим оффлайн.)
- `.woff2` предпочтительнее (минимальный размер base64). Минус подхода — увеличение размера `ui.html`; для одного-двух начертаний это приемлемо.

**Если плагин будет писать текст на канвас брендовым шрифтом:**
- «Из плагина принести шрифт» нельзя. Нужно, чтобы шрифт был доступен редактору Figma (установлен в ОС + Font Helper, либо shared organization font).
- Обязательный порядок: `listAvailableFontsAsync` (проверить наличие) → `hasMissingFont` на ноде → `loadFontAsync(fontName)` → только потом менять `characters`/`fontName`.
- Если брендового шрифта в редакторе нет — закладывать фолбэк (например, на дефолтный шрифт Figma) и/или `figma.notify`, что шрифт недоступен. Для текущего MVP (перекраска градиентов) запись текста не требуется — это ограничение всплывёт только при расширении скоупа.

---

## Что осталось неподтверждённым / оговорки

- **Точный полный текст дефолтного CSP UI-iframe** (все директивы: `script-src`, `font-src`, `img-src` и т.д.) официальная дока **дословно не публикует** — приводит только директиву `default-src data:` в тексте CSP-ошибки на странице [Making Network Requests](https://developers.figma.com/docs/plugins/making-network-requests/). Наличие `data:`/`blob:` в дефолте подтверждается этой страницей + форумной веткой по CSP. Вывод «base64-шрифт через `data:` работает при `none`» опирается на директиву `default-src data:` (фолбэк для `font-src`, раз `font-src` отдельно не задан) — это стандартное поведение CSP, но Figma не документирует `font-src` явным пунктом.
- Часть формулировок про «OS / organization / Google fonts» для канваса взята из ответов сообщества на форуме Figma (агрегируют официальный API), т.к. отдельной официальной страницы-списка источников шрифтов я не нашёл. Ключевой официальный факт — `loadFontAsync` «does not load fonts from the internet» и `listAvailableFontsAsync` = «same list as the font picker» — подтверждён в developers.figma.com.
- Даты источников: дока developers.figma.com — без явной даты ревизии на страницах (актуальна на 2026-06-10); форумные цитаты датированы (июль 2022, март 2024) — поведение CSP/`networkAccess` с тех пор в доке не менялось по смыслу.

---

## Источники

**Официальная документация (developers.figma.com):**
1. How Plugins Run — https://developers.figma.com/docs/plugins/how-plugins-run/
2. Plugin Manifest (`networkAccess`, Inter preload) — https://developers.figma.com/docs/plugins/manifest/
3. Making Network Requests (`allowedDomains`, `none`, CSP `default-src data:`) — https://developers.figma.com/docs/plugins/making-network-requests/
4. Creating a User Interface — https://developers.figma.com/docs/plugins/creating-ui/
5. loadFontAsync (не грузит шрифты из интернета) — https://developers.figma.com/docs/plugins/api/properties/figma-loadfontasync/
6. Working with Text (`loadFontAsync`, `listAvailableFontsAsync`, `hasMissingFont`) — https://developers.figma.com/docs/plugins/working-with-text/

**Forum (официальный community-форум Figma):**
7. Font-face in plugin UI — https://forum.figma.com/t/font-face-in-plugin-ui/26733
8. Refused to execute inline script … CSP directive (дефолт `default-src data: blob:`) — https://forum.figma.com/ask-the-community-7/refused-to-execute-inline-script-because-it-violates-the-following-content-security-policy-directive-33827
9. Figma plugin — published version doesn't load google fonts — https://forum.figma.com/t/figma-plugin-published-version-doesnt-load-google-fonts/60869
10. Loading fonts in a plugin — https://forum.figma.com/ask-the-community-7/loading-fonts-in-a-plugin-25747
11. Does Figma API allow us to know font provider — https://forum.figma.com/ask-the-community-7/does-figma-api-allow-us-to-know-font-provider-36629
