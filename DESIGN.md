# Docket design

Docket is drawn with the **Graphite design system**, instrument style. Its tokens and themes are copied into `styles.css` by `build.py` (kept outside the repo) and scoped to `.docket-root` and `.dk-note-bar`, so nothing reaches Obsidian. Change Graphite first, then rebuild; do not edit the Graphite part of `styles.css` by hand.

## Type
- IBM Plex Mono 400/600 for everything (`--font-ui`).
- Silkscreen for screen titles (`--font-display`, `--text-display`, uppercase).
- Labels, dates and section names: `--text-small`, uppercase, `--track-label` / `--track-section`.
- With a finger (`pointer: coarse`) Graphite's touch sizes apply: 44px controls, 16px fields.

## Colour
- Ground `--primary`, ink `--on-primary`, softer ink `--on-primary-70`, grounds `--on-primary-5/10/20`.
- What is on (the active tool) is filled with `--on-primary` and drawn in `--primary`.
- `accent` is not used in components (Graphite rule).
- Late tasks (Docket's own tokens): `--dk-late-1` = warn mixed into the ground (yesterday), `--dk-late-2` = danger mixed into the ground (2+ days).

## Themes
`data-theme` is set on Docket's root and note bar. Each theme was drawn for one side; the other side swaps primary and on-primary. `graphiteTheme(id, mode)` returns the plain id for the side it was drawn for, else `<id>-light` / `<id>-dark`. Graphite itself uses `dark` / `light`. Old settings map over: mono → graphite, blue → dusty-blue, white → paper-white.

## Components
- **Header**: Silkscreen title, small uppercase sub-line.
- **Section**: small strong uppercase label, then rows.
- **Task row**: bare (no hairline, no ground). Bujo mark (• ○ × >), name in 600, time and meta in on-primary-70, Graphite `more` icon.
- **Swipe**: the row and its buttons share one flex line ([start buttons][row][end buttons]) that slides as a whole, so the buttons always end where the row ended. A task row slides to show round icon buttons (32px, `on-primary-10` ground; Delete filled with `danger`) behind it, at the left edge (swipe right) or the right edge (swipe left). One row open at a time; scrolling or tapping elsewhere closes it.
- **···**: shown only with `body.docket-show-more` (Obsidian interface or native interface on).
- **Late task**: the same row on a tinted ground, `--radius-lg`.
- **Add row**: an empty dot row with a field; tapping anywhere on it starts typing.
- **Band** (Planner, Lists, Archive): a full-width section on its own ground. Future days and lists are accordions with no icon: tapping the label row opens or closes them, they start closed, any number can be open, and a closed one shows its open-task count. Today (late tasks first, then today's) is the theme's category 2 colour (`--cat-2`), with the darker of the theme's two colours as ink. The other bands mix the theme's ink into its paper, darker to lighter on both sides: on light themes 28% down to 5% ink, on dark themes 5% up to 28%. Graphite's on-primary-N mixes are worked out again on each band; names there use 88% ink. Late rows on today's band are amber (yesterday) or red (older) merged 30% into category 2 and lifted 25% toward the light colour; elsewhere they keep the theme's paper and ink. Rows aren't clipped while sliding.
- **Top bar**: transparent; round gear button on an `on-primary-10` ground (Graphite g-top).
- **Toolbar**: floating pill at the bottom centre, round icon tools (Inbox, Planner, Lists).
- **Archive screen**: Silkscreen title, group rows for Inbox, Schedule and each list (open by default), rows with the task's date and DONE / DROPPED with the archive day. Reached from Settings; no toolbar tool is lit there.
- **Row height**: `--dk-row` (2rem, 32px), text 6px from top and bottom, as before Graphite.
- **Tag pill**: `#label` on a category colour (`--cat-1…6` by alphabetical order, then the same six lifted 45%, 70%, 22%, 58%, 82% toward the light colour), ink in the darker colour; big in the cloud with a count; outlined when only on finished tasks.
- **Back button**: round, `on-primary-10` ground, above a sub-screen's title (a tag's screen).
- **Motion**: quick and subtle, `--dk-dur-1` 120ms / `--dk-dur-2` 200ms on `--dk-ease`. The mark pops to × before a task completes, new rows slide up 6px into place, rows that leave (Today, Migrate) fold away, bands ease open and closed, screens fade in, Spotlight fades in with its bar rising, and buttons press to 92%. Off with reduced motion. A light haptic tap on completing, opening a swipe and its buttons, where the app shell offers haptics.
- **Note bar**: round back button above a task note opened from Docket.

Icons are Graphite's (24px grid, 1.8px line). Inbox is drawn the same way, as Graphite has none.
