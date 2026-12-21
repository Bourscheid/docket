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

## Screens

Docket opens full screen and hides the rest of Obsidian. A bottom toolbar switches screens:

- **Week**: today expanded with its tasks, the following days as rows (tap to expand). If nothing is dated today, today lists unfinished tasks from earlier days. "Add a new task…" under a day creates a task dated that day.
- **Capture**: quick entry of unscheduled tasks, plus the list of unscheduled tasks.
- **Settings**: planner folder and how many days to list.
- **Obsidian**: shows Obsidian's interface again. Tapping Week or Capture goes back to full screen.

Tap a task's checkbox to complete it, its name to open the note, and **⋯** to schedule, unschedule or add a sub-task.

Font: Barlow (SIL Open Font License 1.1, see `FONT-LICENSE.txt`).

## Home Screen shortcut (iPhone/iPad)

Docket registers a launch link:

- `obsidian://docket` opens the Week screen
- `obsidian://docket?mode=capture` opens Capture

In the Shortcuts app: **+** → *Add Action* → **Open URLs**, paste the link, name it, then *Share* → **Add to Home Screen**.

## Install with BRAT

1. Install and enable **BRAT** from Community plugins.
2. BRAT → *Add beta plugin* → `https://github.com/Bourscheid/docket`.
3. Enable **Docket** in Community plugins.

## Releasing

Bump `version` in `manifest.json` (and add it to `versions.json`) and push to `main`. The workflow publishes a release for any version that does not have one yet.
