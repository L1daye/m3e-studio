# M3E Studio

English · [简体中文](README.zh-CN.md)

Pick shapes, colour, motion and type, export a brief JSON as a constraint, and let the model implement it.

```powershell
npm install
npm run studio        # http://127.0.0.1:4317/
```

`npm run studio` needs nothing beyond Node (`dev/serve.mjs` only uses `node:http`). Node 22 is required by two other things: `node dev/cdp-anim.mjs` (global `WebSocket`) and `npm run manifest` (`@m3e/mcp` declares `engines` `>=22`). `start-studio.cmd` only checks that `node` exists, not its version. `manifest.json` and `tokens.json` are committed, so the app runs as soon as dependencies are installed; `npm run manifest` is only needed when the component list changes. It reads the CLI from the sibling checkout at `../dsh-m3e-mcp/node_modules/@m3e/mcp/dist/cli.js` by default and exits with an error in a standalone clone — point `M3E_CLI` at another path to override.

`HOST` moves the bind address off `127.0.0.1` (containers, port forwarding). The port comes from the `studio` script in `package.json` and is 4317 — the same number the bridge's default `studioUrl` points at, so changing one means changing both.

![The eight M3E Studio pages — shapes, colour, contrast, motion, components, type, tokens, audit — with the exported brief always on the right](docs/views.jpg)

## What it is

- **A picker, not a generator.** What comes out is
  `{ color, variant, contrast, scheme, motion, spring, palettes[], font, shapes[], components[], constraints[] }`,
  and the model writes code against that constraint. Presets are expressed as constraints, never as code templates.
- **The preview is real.** Every shape and every component is a `@m3e/web` custom element or its own clip-path data —
  not a screenshot, not a screen recording. Changing the palette makes `m3e-theme` derive the whole role set on the spot.
- **Zero network at runtime.** Every `importmap` entry points at the local `node_modules`; the manifest is a build artifact and the page never calls MCP.

Clicking the ⤢ at the end of a card's name row expands it: live preview above, component name and copy-ready HTML below. Modal demos carry ▶ instead, because expanding them opens the overlay rather than the stage.

![An expanded component card: live preview in the middle, the component's HTML on the line below](docs/component-expanded.jpg)

## Using the brief

The rail on the left has eight pages; whatever you pick lands in the brief, and the JSON in the right-hand panel is that brief. Hit "copy brief" and paste the whole thing to the model, or "copy link" to send the same design as one URL. Four rules:

**1. Feed the values to `<m3e-theme>` unchanged.** `color` / `variant` / `contrast` / `scheme` / `motion` are its attribute names —
not one character should change. A model that substitutes its own seed colour has thrown the brief away.

`spring` is the one field with no matching attribute: `<m3e-theme>` has none, so take the two tokens it stands for —
`--md-sys-motion-spring-<speed>-spatial` and `--md-sys-motion-spring-<speed>-effects`, with speed one of `fast` / `default` / `slow` —
and use their durations and curves for your transitions.

**2. One theme switcher per entry in `palettes[]`.** The colour page can save the palettes you like and export several at once:

```json
"palettes": [
  { "color": "#7c5cff", "variant": "expressive", "contrast": "standard", "scheme": "dark" },
  { "color": "#8b5000", "variant": "tonal-spot", "contrast": "high", "scheme": "dark" }
]
```

With more than one selected, the model should build a theme switcher into the app (a radio group in settings or a toggle in the top bar are both fine), feeding each set's four values to `<m3e-theme>` unchanged. An empty `palettes` array means a single theme from the top-level `color` / `variant` / `contrast` / `scheme`.
The preview always shows one palette — the extra ones are for the model, not for the preview.

**3. `components[]` is a feature engine, not an allowlist.** Two comparison runs: given one sentence, a model used 14 components,
1284 lines and zero shapes; given the brief it used 53 components, 2106 lines and 8 shapes. The extras — the drag handle on the queue panel,
tabs in settings, the fab menu, the snackbar — were not forced by "make it animated"; the list forced them:
**the longer the list, the harder the model looks for somewhere to put each entry.** So choose deliberately: every component you pick shows up in the result.

**4. `constraints[]` is law, especially the three colour rules.** A theme controls token values; it cannot control what the model does with them.
The most common way this breaks, in practice:

```css
/* the token is right, the usage is off-palette */
background: linear-gradient(145deg, var(--md-sys-color-primary-container),
            var(--md-sys-color-tertiary-container));
filter: hue-rotate(12deg);          /* ← this step walks the palette around the hue wheel */
```

One screen reads as a single colour while the cover spans the wheel, and the result looks loud. The correct form never leaves the palette:

```css
background: linear-gradient(148deg, var(--md-sys-color-primary-container),
            color-mix(in oklab, var(--md-sys-color-tertiary-container) 68%, var(--md-sys-color-surface)));
```

| constraint | Meaning |
|---|---|
| `color-tokens-only` | Every colour must come from `var(--md-sys-color-*)` |
| `derived-color-color-mix-only` | Derived colours may only be mixed between tokens with `color-mix(in oklab, …)` |
| `no-filter-hue-rotate-hsl-raw-hex` | No `filter` / `hue-rotate` / `hsl()` / hand-written `#hex` |
| `use-every-listed-component` | Every entry in `components[]` has to appear on the page |

### Sharing, vetoes and the reference skeleton

**`v` is the first field and it is not decoration.** It tells any reader how to interpret everything after it. A brief without `v` is read as version 1; a brief with a version this tool does not know is refused rather than guessed at.

**`#docz=` carries the whole design in the URL fragment.** `copy link` deflates the brief, encodes it as base64url and puts it after the hash — typically 400–900 characters, never more than the 1800-character ceiling (above that the button says so and tells you to save a file instead). The fragment never reaches a server, so the site stays static, and opening a link is read-only: it does not overwrite your saved palettes. `node scripts/check-brief.mjs` takes that link directly, so you can verify a project against a design you were sent without opening the page first.

**Vetoes are the only minus sign in the brief.** Tick one in the brief panel and it is written as `no: <id>` inside `constraints[]` — the same grammar as the budgets, not a second object. The five ids are `extra-components`, `extra-shapes`, `infinite-animation`, `decorative-gradient` and `shadow-glow`; each has a matching rule in `check-brief.mjs`, and an id with no rule is reported rather than assumed to be honoured.

**Every field is explained in place.** The brief panel has two views: `JSON` shows the exact bytes you hand over; `注释` lays the same brief out as annotated JSON — each field's value is followed directly underneath by one line saying what it is (`v` is the schema version, `scheme` can never be `auto`, `components` is a feature list rather than an allowlist, and so on). The switch only changes what you read, never what you export. The panel's own controls are real M3E components: `m3e-form-field` for the three budgets, `m3e-filter-chip-set` for vetoes, `m3e-segmented-button` for the two views and `m3e-button` for the reference action.

**The reference skeleton is what the delegated half looks like.** `看参考落地` opens a read-only panel built from the current brief's counts and budgets, with a 手机 / 电脑 switch that changes the frame width and whether the content and form columns sit side by side. Each selected component is drawn as the shape its role implies — app bar across the top, tabs as a strip, cards and lists as rounded blocks, text fields as outlined rows, switches and sliders as pills, circular progress as a ring, snackbars as a floating bar — with a fab in the corner and a `还有 N 个` line for whatever the skeleton cannot show. It is a structural sketch, not a previewer: it never writes back into the brief, and it deliberately does not instantiate `m3e-*` components.

### Prompt template

Works for any interface; replace the last section with your own requirements.

```text
Below is a brief exported from m3e-studio. It is the constraint for this implementation, not a suggestion.

<<<BRIEF>>>
(paste the whole JSON from "copy brief" here)
<<<BRIEF>>>

## How to read it
- color / variant / contrast / scheme / motion → feed straight into the same-named <m3e-theme> attributes, character for character
- spring → no matching attribute; read --md-sys-motion-spring-<speed>-spatial and --md-sys-motion-spring-<speed>-effects (speed: fast / default / slow) and use their duration and easing
- palettes[] → with more than one entry, build a theme switcher (radio group in settings or a top-bar toggle) and feed each set's four values to <m3e-theme>; an empty array means a single theme from the four top-level fields
- font.{family,size,weight} → global type, set on body
- shapes[] → <m3e-shape name="…">, or use these silhouettes as container outlines
- components[] → a must-use list; every entry has to be on the page
- constraints[] → law, follow each one; where it clashes with your own taste, it wins

## Look up the component API, never write it from memory
For every <m3e-*> you use, call `get_component` first for its attributes / slots / events — in DSH the full name is
`mcp__m3e__get_component`; for examples use `mcp__m3e__get_usage_example`. A wrong attribute name does not raise, it silently
renders the default style, and you will blame the brief.

## Deliverable
<device size / how many screens / data / interaction / acceptance criteria>
```

## Checking what came back

The brief is a constraint, but nothing enforces it: a model can skip a line and the page still renders. `scripts/check-brief.mjs` reads a brief plus a project and answers one question — did each constraint land.

```powershell
node scripts/check-brief.mjs brief.json --root ../my-app
```

It checks the three colour rules, `use-every-listed-component`, the numeric budgets, and whether the brief itself is self-contained. Exit code 0 or 1, so it drops straight into CI. It is deliberately dumb — line-based regexes, no AST — and its known edges are commented in the script.

**Quantity budgets.** The brief only ever adds: pick eight silhouettes and the page gets eight. The three numbers above the JSON cap that. `0` means no limit and nothing is written; anything else becomes `shapes<=N`, `components<=N` or `roles<=N` inside `constraints[]` — the same channel as the prose rules, not a second `budget` object.

**Two fields that make it reproducible.** `scheme` is exported as `light` or `dark`, never `auto`: auto lets the reader's machine decide, so one brief would produce two palettes. Picking auto still records `schemeIntent: "auto"`. `generatedBy` carries the `@m3e/web` version the palette was computed with — the colour mapping lives in that library, so the version is part of the spec, not a footnote.

## Two traps we hit

1. A missing `importmap` entry is not "one icon short" — the whole module graph fails to resolve and the page goes blank. The inline script in the page head
   prints the reason on screen so you do not have to open the console. Every subpath needs its own entry: the `@m3e/web/` wildcard does not cover `core`, `core/a11y`, `core/bidi`, `core/anchoring`, `core/layout` or `core/platform`, and `lit` / `lit-element/` / `lit-html/` are separate bare specifiers. `index.html` maps each one by hand.
2. `m3e-shape` only applies host styles in current Chromium; the internal `:host([name])` `clip-path` and container colour do not take effect.
   So the preview does not rely on the component rendering itself: at boot it reads the `clip-path` the component injects and renders it with plain elements.
   The data still comes from the component; the display layer is ours.

## Relation to dsh-m3e-mcp

Both use the same `@m3e/mcp` (this project once, at build time). The bridge does one hop: "open Studio" in the chip menu probes
`/m3e/api/studio`, and when that is unreachable it calls again with `?start=1` so the bridge starts a static server on the spot before opening a tab. Which server depends on the source:
a side-by-side development checkout serves this directory through `dev/serve.mjs`, while an installed plugin serves its bundled copy through `host/studio-serve.mjs`
(the copy is produced by `npm run vendor` from this directory and ships in the package), so installing the plugin alone is enough — no need to clone both repositories.

## Why the silhouettes are frozen into shapes.json

`m3e-shape`'s clip-path is not a static string: it is sampled from an SVG path at runtime and tucked into shadow styles —
some browsers put it in a `<style>` tag, some in adoptedStyleSheets, and if you cannot read it the shapes render as squares.
So the shapes page has a "bake silhouettes into shapes.json" button: it POSTs the 35 polygons it just read to the dev server (`/bake`),
which writes `shapes.json`. From then on the page **prefers the file** and only probes for what is missing. Switching browsers, clearing cache or going offline changes nothing.

`shapes.json` is a build artifact and can be committed; regenerating it takes one click in a browser that renders correctly.

After touching code, run `node dev/cdp-anim.mjs`: it opens headless Chrome, walks eight sections (boot, deeplink, views, tokens, contrast, flip, overlay, and the deep-link cases that cover shared links), prints one summary line and answers with its exit code — non-zero means at least one assertion failed. All 50 checks green is the bar. `--list` names the sections, `--only flip` runs one, `--port 9350` avoids a clash when two runs overlap.

Pure logic has a faster first line of defence: `npm test` runs 33 assertions in under 100ms with no browser and tells you which predicate broke. `scripts/check-brief.mjs` checks a project against a brief, and now accepts a shared link as well as a file — paste `…/#docz=…` straight in.

Further constraints and traps live in `AGENTS.md`.

## License

ISC, as declared in `package.json`. The repository has no LICENSE file.
