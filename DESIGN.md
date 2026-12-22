# Docket design system

Minimal mono: paper and ink, monospaced capitals, no dividers or ornaments. Hierarchy comes from size, weight and muted ink only.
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
| `--dk-night` | `#151515` | | | | |
| `--dk-bone` | `#ecebe6` | | `--dk-inverse-bg` | = fg | = fg |
| `--dk-ash` | `#8d8c87` | | `--dk-inverse-fg` | = bg | = bg |

Dark mode follows Obsidian (`.theme-dark`) and inverts the palette. No accent colour: state is shown with fill, strike-through and muted ink.

### Type

| Token | Value | Use |
|---|---|---|
| `--dk-font` | Space Mono (bundled) | everything |
| `--dk-text-xs` | 11px | meta lines |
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
| `--dk-space-1` | 4px | | `--dk-stroke` | 1.5px (checkbox) |
| `--dk-space-2` | 8px | | | |
| `--dk-space-3` | 12px | | `--dk-check` | 14px |
| `--dk-space-4` | 16px | | `--dk-hit` | 32px (tap target) |
| `--dk-space-5` | 22px (screen gutter) | | | |
| `--dk-space-6` | 28px (between sections) | | | |
| | | | `--dk-indent` | 26px (per sub-task level) |

## Components

| Component | Call | Renders |
|---|---|---|
| Header | `ui.header(parent, { title, sub })` | big title, optional muted sub-line |
| Section | `ui.section(parent, label)` | muted label (optional) above a list. Returns `{ el, list }`; `.is-hidden` hides it |
| Checkbox | `ui.checkbox(parent, checked, onToggle)` | 14px square in a 32px hit area; filled when done |
| Task | `ui.task(parent, node, { depth, meta, onToggle, onOpen, onMenu })` | checkbox, name, `≡` if it has notes, muted meta line, `···` menu |
| Add input | `ui.addInput(parent, { placeholder, onSubmit })` | borderless entry line, muted `ADD TASK` placeholder |
| Day row | `ui.dayRow(parent, { label, open, onToggle })` | `WED 23.12 … 2` (count hidden when 0). Returns `{ row, count }` |
| Toolbar | `ui.toolbar(parent, items, onSelect)` | text buttons, or an icon button for items with `icon` |
| Note bar | (plugin) | `< DOCKET` above a task note |

### States

- Task done: `.dk-task.is-done` — filled checkbox, struck-through muted name.
- Day row open: `.dk-day.is-open` — bold label.
- Toolbar: inactive muted, `.dk-tool.is-active` in full ink and bold.
- Section with nothing to show (PENDING): `.is-hidden`.

## Screens

**Planner**: weekday title + date → PENDING (only when something is overdue; original date and age) → TODAY + add line → a row per upcoming day (setting), each expanding to its tasks + add line.

**Inbox**: title → add line → unscheduled tasks.

**Toolbar**: INBOX · PLANNER · settings icon. "Show Obsidian interface" lives in Docket's settings.

Rules: anything visible is built from components; components read only semantic tokens; new values become tokens first; no dividers, borders or ornaments.
