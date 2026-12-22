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

Docket opens full screen and hides the rest of Obsidian. The look is minimal mono (see `DESIGN.md` for tokens and components). The bottom toolbar has:

- **INBOX**: quick entry of unscheduled tasks, plus the unscheduled list.
- **PLANNER**: PENDING (overdue, only when there is any), TODAY with "ADD TASK", then a row per upcoming day with its task count (tap to expand).
- **Settings icon**: theme (Mono plus eight paper colours, each with a dark version), planner folder, days to list, and **Show Obsidian interface** to bring Obsidian's tabs and menus back. INBOX or PLANNER return to full screen.

Tap a task's checkbox to complete it, its name to open the note in Obsidian's editor (still full screen; "< DOCKET" at the top goes back), and **···** to schedule, move to today, unschedule or add a sub-task.

Font: Space Mono (SIL Open Font License 1.1, see `FONT-LICENSE.txt`).

## Home Screen shortcut (iPhone/iPad)

Docket registers a launch link:

- `obsidian://docket` opens the Planner
- `obsidian://docket?mode=inbox` opens the Inbox (`mode=capture` also works)

In the Shortcuts app: **+** → *Add Action* → **Open URLs**, paste the link, name it, then *Share* → **Add to Home Screen**.

## Capture from an iOS Shortcut

A Shortcut can't reliably name files, so Docket names them: save a note into the planner folder with a `title:` line and Docket renames the file to that title and removes the line.

Shortcut: **Ask for Input** → **Set Variable** `Task` → **Text** →  **Set Name** (anything ending in `.md`) → **Save File** to the planner folder, with this Text:

```
---
date:
done: false
title: [Task]
---
```

## Install with BRAT

1. Install and enable **BRAT** from Community plugins.
2. BRAT → *Add beta plugin* → `https://github.com/Bourscheid/docket`.
3. Enable **Docket** in Community plugins.

## Releasing

Bump `version` in `manifest.json` (and add it to `versions.json`) and push to `main`. The workflow publishes a release for any version that does not have one yet.
