# Handoff: Gradient Map — Figma plugin UI

## Overview
This is the UI for a Figma plugin called **Gradient Map**. The plugin shows a generated
5-color palette and lets the user pick a color-harmony rule, then apply it with a single
action button ("Перекрасить" / "Recolor"). This handoff covers the redesigned, minimal
white version of the plugin panel.

UI language is **Russian** (the labels below are the exact strings used).

## About the Design Files
The files in this bundle (`Gradient Map.html`, `app.jsx`, `assets/icon.png`) are
**design references created in HTML/React-via-Babel** — a prototype showing the intended
look and behavior. They are **not** production code to copy directly.

The task is to **recreate this design inside the plugin's real codebase** using its
established environment and patterns. A Figma plugin UI is a normal web document rendered
in the plugin iframe (`ui.html`), so this typically means plain HTML/CSS or whatever
framework the plugin already uses (React, Preact, Svelte, vanilla). If no UI framework is
set up yet, plain HTML + CSS is the most appropriate choice for a plugin panel of this
size — React is optional. Wire the "Recolor" button to the plugin's existing
`parent.postMessage({ pluginMessage: ... })` channel.

## Fidelity
**High-fidelity (hifi).** Final colors, typography, spacing, radii and interaction states
are specified below and should be reproduced precisely.

## Screens / Views

### Plugin panel (single view)
- **Purpose**: View the generated palette, choose a harmony rule, apply recolor.
- **Window**: fixed width **380px**, height fits content (~auto). White background
  `#ffffff`, `1px` border `rgba(0,0,0,0.07)`, outer radius **14px** (`--r + 6`),
  layered soft shadow (see Design Tokens → Shadows). In production the Figma plugin
  window itself provides the frame — the 14px-radius card + drop shadow here are just to
  present the prototype on a canvas backdrop and can be dropped; the plugin content starts
  at the header.
- **Vertical structure**: Header → Body. Body padding **16px** all around.

#### 1. Header (`.hdr`)
- Flex row, `align-items: center`, `gap: 10px`, padding `13px 16px`,
  bottom border `1px rgba(0,0,0,0.07)`.
- **Icon** (`.hdr__icon`): the plugin icon image, `24×24px`, `border-radius: 6px`,
  `object-fit: cover`, inset hairline `inset 0 0 0 1px rgba(0,0,0,0.08)`.
  File: `assets/icon.png` (pink/magenta gradient-map icon).
- **Title** (`.hdr__title`): text **"Gradient Map"**, `13px / 600`,
  `letter-spacing: -0.01em`, `flex: 1`.
- **Close button** (`.hdr__close`): `26×26px`, transparent, `border-radius: 6px`,
  icon color `#b3b3b3`. Contains an X glyph (15×15 svg, two strokes, `stroke-width 1.8`,
  round caps). Hover: background `#f5f5f5`, icon color `#1e1e1e`. `aria-label="Закрыть"`.
  Negative right margin `-5px` to optically align to the edge.

#### 2. Body (`.body`) — sections separated by `margin-top: 20px`

**Section label** (`.label`): `11px / 600`, color `#8a8a8a`, `margin-bottom: 10px`.

**a) Palette** (`.palette`)
- Label text: **"Палитра"**.
- 5-column CSS grid, `gap: 8px`.
- Each **swatch** (`.swatch`): `height: 52px`, `border-radius: 8px`,
  inset hairline `inset 0 0 0 1px rgba(0,0,0,0.08)`, `cursor: pointer`,
  `title` = hex value.
- Hover: `translateY(-1px)` + `inset 0 0 0 1px rgba(0,0,0,0.12), 0 4px 10px -4px rgba(0,0,0,0.25)`.
- The 5 colors are **data**, not fixed styling — in the prototype they are
  `["#3a2415", "#5b3a23", "#e8c08c", "#a06a45", "#9a6526"]`. In production these come from
  the plugin's palette-generation logic.

**b) Harmony** (`.harmony`)
- Label text: **"Гармония"**.
- 6-column CSS grid, `gap: 8px`. Single-select (radio-like) group.
- Each **chip** (`.chip`): square (`aspect-ratio: 1/1`), `border-radius: 50%` (circle),
  default background `#f5f5f5`, icon color `#b0b0b0`, contains a 26×26 SVG diagram.
  - Hover: background `#ededed`, icon color `#8e8e8e`.
  - Selected (`aria-pressed="true"`): background = accent tint
    `color-mix(in srgb, accent 11%, #fff)`, icon color = accent `#0d99ff`,
    ring `inset 0 0 0 1.5px color-mix(in srgb, accent 42%, #fff)`.
  - SVG: strokes use `stroke: currentColor; stroke-width: 1.4; round caps/joins; fill:none`
    (`.stroke`); dots are filled circles `r=2` in `currentColor` (`.dot`).
  - The 6 diagrams represent harmony rules drawn as color-wheel geometry
    (center `C=13`, radius `R=6.6`, angle→point helper rotates from top):
    1. **mono** — "Монохром": vertical line top→bottom, dots at top / center / bottom.
    2. **complementary** — "Комплементарная": line across the wheel (0°↔180°), 2 dots.
    3. **analogous** — "Аналоговая": short arc spanning −30°..30°, 3 dots at −30/0/30.
    4. **triadic** — "Триада": equilateral triangle (0/120/240°), 3 dots.
    5. **split** — "Раздельно-комплементарная": two lines from 0° to 150° and 210°, 3 dots.
    6. **tetradic** — "Тетрада": square (0/90/180/270°), 4 dots.
  - Default selected on load: **mono**.

**c) Action button** (`.btn`)
- `margin-top: 20px`, full width, `height: 40px`, `border-radius: 8px`.
- Background = accent `#0d99ff`, text `#ffffff`, `13px / 600`,
  `letter-spacing: -0.005em`, shadow `0 1px 2px rgba(0,0,0,0.06)`.
- Text: **"Перекрасить"**.
- Hover: background `color-mix(in srgb, accent 88%, #000)` (slightly darker).
- Active: `translateY(1px)`.

**d) Footer hint** (`.foot`)
- `margin-top: 13px`, `11.5px`, line-height `1.5`, color `#8a8a8a`,
  `text-wrap: balance`.
- Text: **"Палитра готова. Выберите гармонию и нажмите «Перекрасить»."**

## Interactions & Behavior
- **Harmony chips**: single-select. Clicking a chip sets it active (the others
  deselect). State variable `active` holds the chip id; default `"mono"`.
- **Recolor button**: in the prototype it is inert. In production it should send the
  current palette + selected harmony to the plugin controller via
  `parent.postMessage({ pluginMessage: { type: 'recolor', harmony, palette } }, '*')`.
- **Swatches**: hover lift only in the prototype; production may open a color editor on
  click (out of scope for this design).
- **Close**: hover state only here; wire to closing the plugin
  (`parent.postMessage({ pluginMessage: { type: 'close' } })`).
- Transitions: background/color/box-shadow `~0.12–0.13s ease`; button active transform
  `0.06s ease`.

## State Management
- `active: string` — id of selected harmony rule, one of
  `mono | complementary | analogous | triadic | split | tetradic`. Default `"mono"`.
- `palette: string[]` — array of 5 hex strings (supplied by plugin logic, not UI state in
  the design).

## Design Tokens

### Colors
| Token | Value | Use |
|---|---|---|
| accent | `#0d99ff` | button bg, selected chip icon/ring (Figma blue) |
| accent hover | `color-mix(in srgb, #0d99ff 88%, #000)` | button hover |
| accent tint | `color-mix(in srgb, #0d99ff 11%, #fff)` | selected chip bg |
| accent ring | `color-mix(in srgb, #0d99ff 42%, #fff)` | selected chip ring |
| ink | `#1e1e1e` | primary text |
| ink-2 | `#8a8a8a` | labels, footer |
| ink-3 | `#b3b3b3` | close icon, palette hint |
| field | `#f5f5f5` | chip default bg, close hover bg |
| line | `rgba(0,0,0,0.07)` | borders/dividers |
| hairline (inset) | `rgba(0,0,0,0.08)` | swatch & icon inner outline |
| surface | `#ffffff` | plugin background |

### Spacing
- Body padding: **16px**. Section gap: **20px**. Label→content: **10px**.
- Grid gaps: **8px** (palette & harmony). Header padding: `13px 16px`, gap `10px`.

### Typography
- Family: **Inter** (`400/450/500/600`), fallback `-apple-system, BlinkMacSystemFont, sans-serif`.
  Inter is the natural match for Figma UI; substitute the codebase's UI font if it has one.
- Title: `13px / 600 / -0.01em`. Button: `13px / 600 / -0.005em`.
  Labels: `11px / 600`. Footer: `11.5px / 1.5`.

### Border radius
- Window outer: **14px**. Swatches & button: **8px** (`--r`). Icon & close: **6px**.
  Chips: **50%** (circle).

### Shadows
- Window: `0 1px 2px rgba(20,25,35,.04), 0 12px 28px -8px rgba(20,25,35,.18), 0 36px 72px -28px rgba(20,25,35,.22)`.
- Button: `0 1px 2px rgba(0,0,0,.06)`.
- Swatch hover: `inset 0 0 0 1px rgba(0,0,0,.12), 0 4px 10px -4px rgba(0,0,0,.25)`.

## Assets
- `assets/icon.png` — the Gradient Map plugin icon (pink→magenta gradient square,
  24×24 display). Supplied by the user; reuse the production icon asset in the real plugin.
- All other graphics (X glyph, harmony diagrams) are inline SVG defined in `app.jsx` —
  no external icon library required.

## Files
- `Gradient Map.html` — document shell: all CSS (design tokens + component styles) lives in
  the `<style>` block here, plus the React/Babel script tags. This is the source of truth
  for measurements, colors and tokens.
- `app.jsx` — the React component (`Plugin`), palette data, and the harmony diagram
  geometry. Read this for the exact SVG point math and component structure.
- `assets/icon.png` — plugin icon.

> Note: the prototype uses React via in-browser Babel for convenience. A real plugin panel
> of this size does not need React — the markup and CSS translate directly to static
> `ui.html` + a small script. Reproduce whatever your codebase already uses.
