# Docket design system

Industrial mono: paper and ink, monospaced capitals, dashed rules, inverted labels.
Everything visual comes from the tokens below; screens are assembled only from the components.

- Tokens: `styles.css`, top block (`.docket-root`, `.dk-note-bar`)
- Components: `ui` in `main.js`, styled by the `dk-*` classes in `styles.css`

## Tokens

Primitives are raw values. Components use only the semantic tokens, so a theme is a remap of semantics.

### Colour

| Primitive | Value | | Semantic | Light | Dark |
|---|---|---|---|---|---|
| `--dk-paper` | `#f1efea` | | `--dk-bg` | paper | night |
| `--dk-carbon` | `#141414` | | `--dk-fg` | carbon | bone |
| `--dk-graphite` | `#6b6b66` | | `--dk-fg-muted` | graphite | ash |
| `--dk-night` | `#151515` | | `--dk-rule` | carbon | bone |
| `--dk-bone` | `#ecebe6` | | `--dk-inverse-bg` | = fg | = fg |
| `--dk-ash` | `#8d8c87` | | `--dk-inverse-fg` | = bg | = bg |

Dark mode follows Obsidian (`.theme-dark`) and inverts the palette. No accent colour: state is shown with fill, strike-through and muted ink.

### Type

| Token | Value | Use |
|---|---|---|
| `--dk-font` | Space Mono (bundled) | everything |
| `--dk-text-xs` | 11px | meta lines, badges |
| `--dk-text-sm` | 13px | labels, chrome (base) |
| `--dk-text-md` | 14px | task names, inputs |
| `--dk-text-xl` | 28px | screen title |
| `--dk-weight-regular` / `-bold` | 400 / 700 | body / title |
| `--dk-track-label` | 0.06em | capitals |
| `--dk-track-text` | 0.01em | task names |
| `--dk-leading-label` / `-text` | 1.75 / 1.45 | |

Chrome is uppercase; task names keep the case they were typed in.

### Space, lines, sizes

| Token | Value | | Token | Value |
|---|---|---|---|---|
| `--dk-space-1` | 4px | | `--dk-stroke` | 1.5px (rules, boxes) |
| `--dk-space-2` | 8px | | `--dk-hair` | 1px (day rows) |
| `--dk-space-3` | 12px | | `--dk-check` | 14px |
| `--dk-space-4` | 16px | | `--dk-hit` | 32px (tap target) |
| `--dk-space-5` | 22px (screen gutter) | | `--dk-badge` | 26px |
| `--dk-space-6` | 28px | | `--dk-dot` | 10px |
| | | | `--dk-indent` | 26px (per sub-task level) |

## Components

| Component | Call | Renders |
|---|---|---|
| Rule | `ui.rule(parent, { solid })` | dashed (default) or hairline rule |
| Split | `ui.split(parent, parts, cls)` | parts spread edge to edge: `INPUT  /  LOGGED LOCALLY` |
| Tag | `ui.tag(parent, parts)` | inverted `( A / B / C )` |
| Badge | `ui.badge(parent, n)` | round two-digit count `03` |
| Header | `ui.header(parent, { left, right, tag, title })` | `/ DOCKET … > PLANNER`, tag + clock, big title, rule. Returns `{ el, clock }` |
| Section | `ui.section(parent, label)` | `● LABEL … (NN)` + rule + list. Returns `{ el, badge, list }` |
| Checkbox | `ui.checkbox(parent, checked, onToggle)` | 14px square in a 32px hit area; filled when done |
| Task | `ui.task(parent, node, { depth, meta, onToggle, onOpen, onMenu })` | checkbox, name, `≡` if it has notes, meta line, `···` menu |
| Add input | `ui.addInput(parent, { placeholder, boxed, onSubmit })` | `> ADD TASK_` line, or boxed `>` field |
| Day row | `ui.dayRow(parent, { label, open, onToggle })` | `WED / 23.12 … 02 >`. Returns `{ row, count }` |
| Empty | `ui.empty(parent, text)` | muted `/ NONE` line |
| Toolbar | `ui.toolbar(parent, items, onSelect)` | text buttons, active one inverted |
| Note bar | (plugin) | `< DOCKET … / NOTE` above a task note |

### States

- Task done: `.dk-task.is-done` — filled checkbox, struck-through muted name.
- Day row open: `.dk-day.is-open` — dashed bottom rule, underlined count; empty day count is muted.
- Toolbar: `.dk-tool.is-active` — inverted.

## Screens

**Week**: Header (`( DDD / DD.MM / Wnn )`, weekday title) → status split (`OPEN · DONE · STATUS: > CLEAR|BEHIND`) → Section PENDING (overdue, with original date and age) → Section TODAY + add input → day rows for the next days (setting), each expanding to its tasks + add input.

**Capture**: Header (`( CAPTURE / UNSCHEDULED )`) → status split → boxed add input → Section UNSCHEDULED.

Rules: anything visible is built from components; components read only semantic tokens; new values become tokens first.
