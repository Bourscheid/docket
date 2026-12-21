# Docket

An Obsidian plugin for a planner where every task is its own Markdown file. Works on iPhone and iPad.

## Task files

Tasks live in the `Planner` folder (changeable in settings):

```
---
date: 2026-12-21   # empty = unscheduled
done: false
---
Notes about the task…
```

A task with sub-tasks is a folder holding a note with the same name:

```
Planner/
  Buy flat/
    Buy flat.md
    Call agent.md
    Visit flats/
      Visit flats.md
      Sants viewing.md
```

## Views

- **Today** — tasks dated today, sub-tasks nested. If nothing is dated today, shows unfinished tasks from earlier days.
- **Capture** — quick entry of unscheduled tasks, plus the list of unscheduled tasks.

Each row has a checkbox, a date field to schedule, and **+** to add a sub-task.

## Install with BRAT

1. Install and enable **BRAT** from Community plugins.
2. BRAT → *Add beta plugin* → `https://github.com/Bourscheid/docket`.
3. Enable **Docket** in Community plugins.

## Releasing

Bump `version` in `manifest.json` (and `versions.json`), commit, then push a tag with the same version (e.g. `0.1.1`). The workflow publishes the release BRAT installs from.
