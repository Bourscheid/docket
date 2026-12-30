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
| `--dk-night` | `#151515` | | `--dk-accent` | = fg | = fg |
| | | | `--dk-surface` | bg + 45% white | bg + 12% white |
| | | | `--dk-shadow` | soft | deeper |
| `--dk-bone` | `#ecebe6` | | `--dk-inverse-bg` | = fg | = fg |
| `--dk-ash` | `#8d8c87` | | `--dk-inverse-fg` | = bg | = bg |

Dark mode follows Obsidian (`.theme-dark`) and inverts the palette. In Mono the accent equals the ink; paper themes give it its own colour. Accent is used for section labels, the active toolbar tab, the done/won't-do mark and the note bar's back link, and nothing else.

Late tints (semantic, see-through so they sit on any theme): `--dk-late-1` yellow for tasks due yesterday, `--dk-late-2` red for tasks due two or more days ago (dark mode uses lower opacity). On a tinted row the meta line, notes glyph and ··· use full ink so every text stays at least 4.5:1.

### Themes

Settings → Theme. A theme is a `body.docket-theme-<id>` class that remaps `--dk-bg`, `--dk-fg`, `--dk-fg-muted` and `--dk-accent`, with a light block and a `.theme-dark` block. Colours are taken from paper planner sheets. Every ink (including muted and accent) is at least 4.5:1 against its paper.

| Theme | id | Light: bg / fg / muted / accent | Dark: bg / fg / muted / accent |
|---|---|---|---|
| Mono | `mono` | `#f1efea` / `#141414` / `#6b6b66` / = fg | `#151515` / `#ecebe6` / `#8d8c87` / = fg |
| Peach | `peach` | `#f6c9a1` / `#3f2f24` / `#6f5543` / `#8a3c1e` | `#2a1f18` / `#f3d6bb` / `#b19478` / `#f2a274` |
| Sand | `sand` | `#e4ddcc` / `#36332c` / `#625c50` / `#984a2e` | `#23211c` / `#e8e1d1` / `#a39b8a` / `#e09a78` |
| Sage | `sage` | `#cad7cd` / `#22303f` / `#485a55` / `#2c4566` | `#1b2420` / `#d6e2d9` / `#93a69c` / `#a9c3e0` |
| Dusty Blue | `blue` | `#c5d2de` / `#253242` / `#485668` / `#2f4868` | `#18202a` / `#d5e0ea` / `#8e9eb0` / `#a6bfdd` |
| Blush | `blush` | `#fbe4d7` / `#45362f` / `#7a645a` / `#b0432a` | `#2a1c19` / `#f7dfd1` / `#b3978a` / `#f4927a` |
| Paper White | `white` | `#f6f5f2` / `#262626` / `#6b6a66` / `#6a4e36` | `#161616` / `#eceae5` / `#9a9893` / `#d6c2aa` |
| Taupe | `taupe` | `#d9c5b2` / `#3d2f26` / `#5f4e42` / `#6e3f28` | `#241b16` / `#e6d3c2` / `#ab9584` / `#dca07c` |
| Cream | `cream` | `#f2ebda` / `#40362d` / `#74695b` / `#a2452c` | `#1f1b15` / `#f0e8d4` / `#aca290` / `#e89a74` |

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
| `--dk-space-3` | 12px | | `--dk-radius` | 6px (late rows) |
| `--dk-space-4` | 16px | | `--dk-hit` | 32px (tap target) |
| | | | `--dk-row-pad` | 8px (late row inset) |
| `--dk-space-5` | 22px (screen gutter) | | | |
| `--dk-space-6` | 28px (between sections) | | | |
| | | | `--dk-indent` | 26px (per sub-task level) |

## Components

| Component | Call | Renders |
|---|---|---|
| Header | `ui.header(parent, { title, sub })` | big title, optional muted sub-line |
| Section | `ui.section(parent, label)` | muted label (optional) above a list. Returns `{ el, list }`; `.is-hidden` hides it |
| Mark | `ui.mark(parent, node, onToggle, ghost)` | bullet-journal mark in a 32px hit area: `•` task, `○` event (has a time), `×` done (accent), `×` struck = won't do, `>` migrated (ghost, not tappable) |
| Task | `ui.task(parent, node, { depth, meta, age, ghost, onToggle, onOpen, onMenu })` | mark, muted time (events), name, `≡` if it has notes, muted meta line, `···` menu; `age` = `late-1` / `late-2` tints the row; `ghost` renders the migrated `>` copy |
| Confirm | `ConfirmModal` | title, message, Cancel + warning button (used for Delete) |
| Add row | `ui.addRow(parent, { glyph, label, onSubmit })` | empty task at the end of a list: muted `•` (or `+` for a new list), blank text; tapping the row starts typing, Enter adds and stays ready |
| Group row | `ui.dayRow(parent, { label, open, onToggle, onMenu })` | a day or a list: `WED 23.12 … 2`, optional `···` (lists). Returns `{ row, count }` |
| Top bar | `ui.topbar(parent, items, onSelect)` | invisible overlay in the top-right corner (Settings); content scrolls beneath it |
| Toolbar | `ui.toolbar(parent, items, onSelect)` | floating pill (Figma-style) centred above the bottom edge: `--dk-surface` + `--dk-shadow`, 44px icon buttons; text buttons for items without `icon` |
| Note bar | (plugin) | `< DOCKET` above a task note |

### States

- Task open: `•`. Done: `.dk-task.is-done` — `×` in accent, name in normal ink. Won't do: `.dk-task.is-cancelled` — `×`, name and meta struck through and muted.
- Event: `○` + muted `HH:MM` before the name; timed items sort first in a day.
- Migrated: `.dk-task.is-migrated` — `>` ghost on the day a task was moved away from, muted, meta `→ DD.MM`.
- Late: `.dk-task.is-late-1` (due yesterday, yellow) / `.is-late-2` (older, red) — rounded tinted container, PENDING only.
- Day row open: `.dk-day.is-open` — bold label.
- Toolbar: inactive muted; `.dk-tool.is-active` is a rounded accent tile with the icon in paper colour; pressed buttons get a faint ink wash.
- Section with nothing to show (PENDING): `.is-hidden`.

## Screens

**Planner**: weekday title + date → PENDING (only when something is overdue; original date and age) → TODAY + add line → a row per upcoming day (setting), each expanding to its tasks + add line.

**Inbox**: title → unscheduled tasks (not in a list) → add row.

**Top bar**: Settings (`settings`), top right.

**Lists**: title → a group row per list (folder under `Planner/Lists/`), open count and `···` (rename, delete) → expanded list's tasks + add row → `+` row for a new list.

**Toolbar**: icons for Inbox (`inbox`) · Planner (`calendar-days`) · Lists (`list`). "Show Obsidian interface" lives in Docket's settings.

Focus mode: Docket's content moves into a `.docket-overlay` layer on `<body>` (fixed, full viewport, z-index 45: above Obsidian's chrome, below its modals and menus). Anything Obsidian still draws on top is found by sampling points across the screen and hidden with `.docket-stray`, so it works whatever Obsidian calls its elements; menus, dialogs, notices and the keyboard toolbar are never hidden. Settings → Show Obsidian interface is a saved toggle.

Rules: anything visible is built from components; components read only semantic tokens; new values become tokens first; no dividers, borders or ornaments.
