# Docket

An Obsidian plugin for a planner where every task is its own Markdown file. Works on iPhone and iPad.

## Task files

Tasks live in the `Planner` folder (changeable in settings):

```
---
date: 2026-12-21   # empty = unscheduled
done: false
cancelled: true    # optional: "won't do"
time: "07:30"      # optional: makes it an event (○)
migrated: [2026-12-20]  # set by Docket: days it was moved away from (>)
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

Docket opens full screen and hides the rest of Obsidian. The look comes from the Graphite design system in its instrument style (see `DESIGN.md`). A floating toolbar at the bottom switches screens, and a gear at the top right opens settings:

- **Inbox** (tray icon): quick entry of unscheduled tasks, plus the unscheduled list.
- **Lists** (list icon): lists such as Books and Movies. Each list is a folder in `Planner/Lists/`; tap a list to open it, `···` to rename or delete it, and the `+` row to make a new one. A list task can get a date too, then it also shows in the Planner.
- **Planner** (calendar icon): PENDING (overdue, only when there is any), TODAY with an empty row at the end for new tasks, then a row per upcoming day with its task count (tap to expand).
- **Settings** (gear, top right): theme (every Graphite theme: Graphite, the dark and light ready-made ones, and the eight paper themes, each with a light and a dark side that follows Obsidian), planner folder, days to list, a **Show Obsidian interface** toggle (on: Obsidian's tabs and buttons stay visible; off: Docket is full screen), and, where this Obsidian exposes it, an **Obsidian native interface** toggle (on 1.16+ phones the native navigation can't be hidden by plugins).

Tasks use bullet-journal marks: `•` task, `○` event (has a time), `×` done, struck through = won't do, `>` migrated (left behind on a day when the task moves to a later one). Type a time first to create an event: `07:30 dentista`. Tap the mark to complete or reopen a task, its name to open the note in Obsidian's editor (still full screen; "< DOCKET" at the top goes back), and **···** to schedule, move to today, migrate to the next day, set or remove a time, unschedule, add a sub-task, mark as won't do, or delete (moves the file, and any sub-tasks, to the trash). Overdue tasks are tinted: yellow when due yesterday, red when older.

Fonts: IBM Plex Mono and Silkscreen (SIL Open Font License 1.1, see `FONT-LICENSE.txt`).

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

## Archive

Completing a task or marking it **Won't do** (struck through) moves its note at once into `Planner/Archive/` (one flat folder). The note keeps `archived: <day>` and `archivedFrom: <folder>`, so Docket knows where it came from.

- Calendar: a finished task stays on its day for good.
- Inbox, lists and sub-tasks: a finished task stays (as × or struck through) for the rest of that day, then leaves.
- Tapping × on an archived task restores it.
- **Delete** (after confirming) deletes a task for good: its note goes to the trash.
- **Settings → Archive → Open archive** shows every archived task, grouped by Inbox, Schedule and each list. From its menu you can restore it, open its note, or delete it for good (to the trash).
- Finished tasks that aren't archived yet (marked done in the editor, or from before 0.13) are archived when Obsidian starts.

Inbox and lists are in creation order, oldest at the top, newest at the bottom.

## Swipe actions

- **Swipe right** on a task: **Schedule** (tasks without a date), **Today** (tasks without a date, or in the future), **Migrate** to the next day (today's and late tasks), and **Add sub-task**.
- **Swipe left**: **Won't do** (struck through, archived) and **Delete** (for good, after confirming).
- Finished tasks: swipe right to **Restore**, swipe left to **Delete** for good.
- The ··· menus show only while **Show Obsidian interface** or Obsidian's native interface is on. Other changes (time, unscheduling, renaming a list) are made in the note or folder itself; a task's time is its `time` property.

## Bands

Planner, Lists and Archive show each section on its own ground. Future days and lists open and close with a tap on their label (they start closed and show their open-task count); today and the Archive stay open. The grounds: today in the theme's second category colour (late tasks on top), then each following day or list a step lighter, fading toward the page.

## Spotlight

The search button at the end of the toolbar opens Spotlight. Its search bar floats over the keyboard while you type and over the toolbar when the keyboard is closed; the round button beside it closes the keyboard.

- **Go to**: screens (Inbox, Planner, Lists, Tags, Archive), each list by name, and Docket actions (Settings, Update Docket, Show/Hide Obsidian interface).
- **Tags**: matching tags as pills. Type `#tag` and press return to open that tag's screen. Spotlight's top bar has Tags (#), Archive and Settings.
- **Tasks**: open, list, archived and note-text matches; tap to open the note.
- **Add**: the typed text to the Inbox, today, tomorrow or any list (its #tags become tags), or as a new list.
- Return picks the first row. With nothing typed it shows your newest open tasks.

## Tags

Any `#word` becomes a tag: in a task's name as you type it, in the Shortcut's title, or anywhere in the note (Obsidian's own tag rules, including the `tags` property). Tags at the start or end of a name are taken out of it and kept in the note's `tags` property. File names can't hold `#`, so a tag inside the sentence keeps its word ("Call #mum about" → "Call mum about", tagged mum).

- **Tags** (the # button in Spotlight's top bar, or "tags" in Spotlight) shows every tag as a pill in the theme's six category colours. After six, the same colours come back in lighter shades. A tag used only on finished tasks is drawn as an outline.
- Tap a tag to open its screen: its open tasks, then its finished ones. The round arrow goes back to all tags.
- Tasks show their tags as small pills under the name everywhere; tapping one opens that tag.

## Updating and typing

- **Settings → Update Docket** fetches the newest release from GitHub and reloads Docket (also in Spotlight: "update").
- While typing in Docket, the toolbar steps aside and a round button above the keyboard closes it.

## Gestures

- **Swipe sideways on the page** (not on a task) to move between screens: Inbox · Planner · Lists · Tags · Archive.
- **Long-press a task** (about half a second) to drag it. Whatever it would land on is outlined:
  - another task: it becomes that task's sub-task;
  - a list's band: it moves into that list;
  - a day's band (or today): it gets that date; a sub-task dragged out of its parent comes up to the top;
  - the Inbox (its list, or the Inbox button): it moves to the Inbox, undated.
  Holding over a toolbar button for a moment opens that screen, so a task can be carried from Lists to a day, for example.

## Agents

Docket is built to be worked on by AI agents as well as by you.

- **`Planner/AGENTS.md`**: the contract. Folder layout, every frontmatter field, the rules, and how to change things. Docket writes it and keeps it current.
- **Actions, one engine**: `add`, `complete`, `cancel`, `restore`, `delete`, `schedule`, `migrate`, `move`, `rename`, `accept`, `open`, reachable two ways:
  - **Queue**: lines in `Planner/.docket/queue.md`, e.g. `add: Call the dentist #health | date: tomorrow`. Docket runs them within seconds and removes them.
  - **Link**: `obsidian://docket?action=add&name=…&date=…&source=agent`, or the shorthand `obsidian://docket?add=Buy%20milk`.
- **Stable ids**: every task gets an `id:` that survives renames and moves.
- **Snapshot**: `Planner/.docket/state.json` lists every task (status, date, list, tags, parent, review…), rewritten a few seconds after any change.
- **Log**: `Planner/.docket/log.md` records each action, who sent it (`agent`, `link`, `user`, `docket`) and whether it worked.
- **Guard rails** (Settings → Agents): what agents may do (add only / add and change / everything), and an optional review step: agent tasks show "FROM AGENT · REVIEW" until you swipe right and Accept.
- **One device runs the jobs** (queue, snapshot, log, ids, AGENTS.md): on by default on desktops, off on phones, so two devices never run the same queue. Change it in Settings → Agents.

