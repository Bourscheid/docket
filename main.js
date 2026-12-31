'use strict';

/*
 * Docket — an Obsidian plugin.
 *
 * Model
 *  - Every task is a Markdown file under the planner root folder (default "Planner").
 *  - Frontmatter:  date: YYYY-MM-DD (empty = unscheduled)   done: true|false
 *  - A task with sub-tasks is a folder holding a note with the same name:
 *        Planner/Visit flats/Visit flats.md   <- the task itself
 *        Planner/Visit flats/Sants viewing.md <- a sub-task
 *    Adding a sub-task to a plain task file turns it into such a folder.
 *
 * UI: one full-screen view with a bottom toolbar (Week · Capture · Settings · Obsidian).
 *  - Week:    today expanded, the following days as rows that expand on tap.
 *             If nothing is dated today, today shows unfinished tasks from earlier days.
 *  - Capture: fast entry of unscheduled tasks + the list of unscheduled ones.
 *  While Docket is the active view, the rest of Obsidian's interface is hidden;
 *  the "Obsidian" toolbar button brings it back.
 *
 * Plain JavaScript, Obsidian API only (no Node/Electron), so it runs on iPhone/iPad.
 */

const obsidian = require('obsidian');
const {
  Plugin, ItemView, PluginSettingTab, Setting, Modal, Menu, TFile, TFolder, Notice,
  normalizePath, setIcon,
} = obsidian;

const VIEW_TYPE = 'docket-app';
const LISTS_DIR = 'Lists';
const ARCHIVE_DIR = 'Archive'; // Planner/Lists/<List name>/<task>.md
const FOCUS_CLASS = 'docket-focus';
const EDITING_CLASS = 'docket-editing';
const STRAY_CLASS = 'docket-stray';
const MORE_CLASS = 'docket-show-more'; // ··· menus show only when Obsidian's own interface is visible
/* Never hidden by focus mode: Obsidian's menus, dialogs, notices, tooltips and keyboard toolbar. */
const STRAY_KEEP = '.modal-container, .menu, .notice-container, .tooltip, .suggestion-container, .prompt, .mobile-toolbar, .docket-overlay';
const DEFAULT_SETTINGS = { rootFolder: 'Planner', daysAhead: 6, theme: 'graphite', listsSeeded: false, showObsidian: false, agentAccess: 'edit', agentReview: false };
const AGENT_DIR = '.docket';           // state.json, log.md, queue.md (hidden from Obsidian's file list)
const AGENTS_FILE = 'AGENTS.md';       // the contract for agents, in the planner folder

/* Graphite icons (24px grid, 1.8px line, round ends). `inbox` is drawn the same way: Graphite has none. */
const GICONS = {
 "settings": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 7.5h8.5M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20\"/><circle cx=\"15\" cy=\"7.5\" r=\"2.5\"/><circle cx=\"9\" cy=\"16.5\" r=\"2.5\"/></svg>",
 "calendar": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"4\" y=\"5.5\" width=\"16\" height=\"14\" rx=\"2\"/><path d=\"M4 10h16M8 3.5v4M16 3.5v4\"/></svg>",
 "list": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01\"/></svg>",
 "back": "<svg class=\"g-i g-flip\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M20 12H4.5M11 5.5 4.5 12l6.5 6.5\"/></svg>",
 "more": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 12h.01M12 12h.01M19 12h.01\" stroke-width=\"2.6\"/></svg>",
 "right": "<svg class=\"g-i g-flip\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M9.5 5.5 16 12l-6.5 6.5\"/></svg>",
 "down": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M6 10l6 6 6-6\"/></svg>",
 "inbox": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 13.5 6.6 6.3A2 2 0 0 1 8.5 5h7a2 2 0 0 1 1.9 1.3L20 13.5\"/><path d=\"M4 13.5V17a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3.5h-4.5l-1.2 2h-4.6l-1.2-2Z\"/></svg>"
};
Object.assign(GICONS, {
 "check": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7"/></svg>',
 "archive": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="4.5" rx="1"/><path d="M5 9v9a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18V9M10 13h4"/></svg>',
 "next": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M6 6v12l9-6zM18 6v12\"/></svg>",
 "hash": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4 8 20M16 4l-2 16M5 9h15M4 15h15"/></svg>',
 "search": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"10.5\" cy=\"10.5\" r=\"6\"/><path d=\"M15 15l5 5\"/></svg>",
 "close": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M6 6l12 12M18 6L6 18\"/></svg>",
 "sun": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"3.8\"/><path d=\"M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M18.4 5.6l-1.1 1.1M6.7 17.3l-1.1 1.1\"/></svg>",
 "plus": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 5v14M5 12h14\"/></svg>",
 "trash": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 7h16M10 7V4.5h4V7M6.5 7l1 13h9l1-13\"/></svg>",
 "minus": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 12h14\"/></svg>",
 "undo": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M8 5 4 9l4 4\"/><path d=\"M4 9h10a5.5 5.5 0 0 1 0 11h-3\"/></svg>"
});
/** Motion is off when the system asks for less of it. */
function reducedMotion() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }

/** A light tap on phones, where the app shell offers haptics (Capacitor), else a tiny vibration. */
function haptic(kind = 'light') {
  try {
    const H = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics;
    if (H && H.impact) { H.impact({ style: kind === 'medium' ? 'MEDIUM' : 'LIGHT' }); return; }
    if (navigator.vibrate) navigator.vibrate(kind === 'medium' ? 14 : 8);
  } catch (_) { /* no haptics here */ }
}

/** Plays a one-off animation class on an element, removed when it ends. */
function play(el, cls) {
  if (!el || reducedMotion()) return;
  el.removeClass(cls);
  void el.offsetWidth; // restart
  el.addClass(cls);
  el.addEventListener('animationend', () => el.removeClass(cls), { once: true });
}

/** Folds a row away (height and fade), then resolves; at once with reduced motion. */
function leave(el) {
  return new Promise((resolve) => {
    if (!el || reducedMotion()) { resolve(); return; }
    el.style.height = `${el.offsetHeight}px`;
    el.addClass('is-leaving');
    void el.offsetWidth;
    el.style.height = '0px';
    window.setTimeout(resolve, 190);
  });
}

function gIcon(el, name) { el.innerHTML = GICONS[name] || ''; return el; }

/* Graphite themes: `graphite` plus every ready-made one, each with the side it was drawn for.
 * The other side is the same theme with primary and on-primary changed over (Graphite's rule). */
const THEMES = [
  { id: 'graphite', label: 'Graphite', mode: 'dark' },
  { id: 'slate', label: 'Slate', mode: 'dark' },
  { id: 'neon', label: 'Neon', mode: 'dark' },
  { id: 'cavern', label: 'Cavern', mode: 'dark' },
  { id: 'occult', label: 'Occult', mode: 'dark' },
  { id: 'phosphor', label: 'Phosphor', mode: 'dark' },
  { id: 'pinball', label: 'Pinball', mode: 'dark' },
  { id: 'inspector', label: 'Inspector', mode: 'dark' },
  { id: 'lavender', label: 'Lavender', mode: 'light' },
  { id: 'pastel', label: 'Pastel', mode: 'light' },
  { id: 'sprite', label: 'Sprite', mode: 'light' },
  { id: 'doodle', label: 'Doodle', mode: 'light' },
  { id: 'peach', label: 'Peach', mode: 'light' },
  { id: 'sand', label: 'Sand', mode: 'light' },
  { id: 'sage', label: 'Sage', mode: 'light' },
  { id: 'dusty-blue', label: 'Dusty blue', mode: 'light' },
  { id: 'blush', label: 'Blush', mode: 'light' },
  { id: 'paper-white', label: 'Paper white', mode: 'light' },
  { id: 'taupe', label: 'Taupe', mode: 'light' },
  { id: 'cream', label: 'Cream', mode: 'light' },
];
/* Docket's themes before Graphite, and what they became */
const OLD_THEMES = { mono: 'graphite', blue: 'dusty-blue', white: 'paper-white' };

/** The `data-theme` value Graphite expects for a theme on the given side. */
function graphiteTheme(id, mode) {
  if (id === 'graphite') return mode;
  const t = THEMES.find((x) => x.id === id);
  if (!t) return mode;
  return t.mode === mode ? id : `${id}-${mode}`;
}


/* ---------- pure helpers (no Obsidian UI) ---------- */

function pad(n) { return String(n).padStart(2, '0'); }

function todayStr(now) {
  const d = now || new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return todayStr(new Date(y, m - 1, d + n));
}

function normDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return todayStr(v);
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function isDone(v) { return v === true || v === 'true'; }

/** "HH:MM" from "7:30", "07:30", "7.30", "7h30", or a YAML sexagesimal number (450 = 07:30). */
function normTime(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' && isFinite(v)) {
    const h = Math.floor(v / 60);
    const m = v % 60;
    return h < 24 ? `${pad(h)}:${pad(m)}` : null;
  }
  const m = String(v).trim().match(/^(\d{1,2})[:.h](\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${pad(Number(m[1]))}:${m[2]}`;
}

/** Splits a leading time off a typed task: "07:30 dentista" → { time: "07:30", name: "dentista" }. */
function splitTime(raw) {
  const m = String(raw || '').trim().match(/^(\d{1,2}[:.h]\d{2})\s+(.+)$/);
  const time = m ? normTime(m[1]) : null;
  return time ? { time, name: m[2] } : { time: null, name: raw };
}

function normDates(v) {
  const list = Array.isArray(v) ? v : v == null ? [] : [v];
  return list.map(normDate).filter(Boolean);
}

/** Timed items first (by time), then the rest in their existing order. */
function byTime(items) {
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => {
      const ta = a.it.node.time;
      const tb = b.it.node.time;
      if (ta && tb) return ta.localeCompare(tb) || a.i - b.i;
      if (ta) return -1;
      if (tb) return 1;
      return a.i - b.i;
    })
    .map((x) => x.it);
}

/** #tags in a line of text: letters, digits, _ - / (Obsidian's rule; a tag can't be only digits). */
const TAG_RE = /(^|[\s(\[,;])#([\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*)/gu;
function splitTags(text) {
  // Tags leading or trailing the name are taken out ("#urgent Fix sink", "Buy milk #errands");
  // a tag inside the sentence keeps its word ("Call #mum about" → "Call mum about").
  const tags = [];
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const tagOf = (w) => { TAG_RE.lastIndex = 0; const m = TAG_RE.exec(w); return m && m.index === 0 && m[0].length === w.length ? m[2] : null; };
  let a = 0, b = words.length;
  while (a < b && tagOf(words[a])) tags.push(tagOf(words[a++]));
  const tail = [];
  while (b > a && tagOf(words[b - 1])) tail.unshift(tagOf(words[--b]));
  const mid = words.slice(a, b).map((w) => {
    const g = tagOf(w);
    if (g) { tags.push(g); return g; }
    return w;
  });
  tags.push(...tail);
  return { text: mid.join(' '), tags: [...new Set(tags)] };
}
function tagKey(tag) { return String(tag).replace(/^#/, '').toLowerCase(); }

/** A task's tags: its `tags` property and #tags in its note (Obsidian's own parse), one per key. */
function tagsOf(app, file) {
  const cache = app.metadataCache.getFileCache(file);
  const raw = (cache && obsidian.getAllTags ? obsidian.getAllTags(cache) : []) || [];
  const seen = new Map();
  for (const t of raw) { const shown = String(t).replace(/^#/, ''); const k = tagKey(shown); if (k && !seen.has(k)) seen.set(k, shown); }
  return [...seen.entries()].map(([key, label]) => ({ key, label }));
}

/** The contract agents read: AGENTS.md in the planner folder. */
function agentsDoc(settings, version) {
  const root = settings.rootFolder;
  const access = { add: 'add tasks only', edit: 'add and change tasks, never delete', full: 'everything, including delete' }[settings.agentAccess] || settings.agentAccess;
  return `# Docket — notes for agents

This folder (\`${root}/\`) is a planner run by **Docket**, an Obsidian plugin (version ${version}). Every task is one Markdown note. Docket writes this file; changes to it are overwritten when Docket updates.

**Prefer Docket's actions over editing files by hand** (see *Changing things*). They keep the rules below for you.

## Where things are

| Path | What |
|---|---|
| \`${root}/<Task>.md\` | A task in the **Inbox** (no \`date\`) or on the **Planner** (with a \`date\`). |
| \`${root}/<Task>/<Task>.md\` | A task **with sub-tasks**: a folder named like the task, holding the task's own note and its sub-tasks (each a note, or a folder again). |
| \`${root}/Lists/<List>/\` | A **list** (Books, Movies…). Its tasks are notes inside; dates are optional. |
| \`${root}/Archive/\` | **Finished** tasks (done, won't do), one flat folder. |
| \`${root}/.docket/state.json\` | A **snapshot of every task** (read this instead of walking the notes). |
| \`${root}/.docket/queue.md\` | The **queue**: write actions here and Docket runs them. |
| \`${root}/.docket/log.md\` | The **activity log** of actions, newest at the bottom. |

A task's **name is its file name** (no \`.md\`). File names can't contain \`# \\ / : * ? " < > | ^ [ ]\`.

## Frontmatter

\`\`\`yaml
id: k3f9a2xq        # stable id, set by Docket; use it to refer to a task
date: 2027-01-02    # day it's planned for (YYYY-MM-DD); empty = Inbox / undated
time: "09:30"       # optional; makes it an event (○)
done: false         # true once done
cancelled: true     # won't do (only present when true)
tags: [errands]     # tags; #words in the note text count too
migrated: [2026-12-30]  # days it was moved away from (kept by Docket)
archived: 2026-12-31    # day it went to the Archive (set by Docket)
archivedFrom: ${root}   # folder it came from, used to restore it
source: agent       # set on tasks an agent made
review: true        # an agent's task waiting for the person to accept it
\`\`\`

## Rules

- **Finishing a task moves it.** Done or won't-do tasks go to \`Archive/\` with \`archived\` and \`archivedFrom\`. On the Planner they stay visible on their day; in the Inbox and lists, for the rest of that day.
- **Sub-tasks**: to give a task sub-tasks it becomes a folder (\`X.md\` → \`X/X.md\`). Never put a sub-task next to a task that is still a plain file.
- **Dates** are local days, \`YYYY-MM-DD\`. A past \`date\` on an open task makes it late (shown under *Pending*).
- **Tags** in a name are taken out of the file name and stored in \`tags\`.
- Don't edit \`id\`, \`migrated\`, \`archived\` or \`archivedFrom\` yourself.

## Changing things

Agents may: **${access}** (the person sets this in Docket's settings).${settings.agentReview ? ' Tasks agents add are marked `review: true` until the person accepts them.' : ''}

### 1. The queue (recommended for agents with file access)

Append lines to \`${root}/.docket/queue.md\`, one action per line. Docket picks them up within seconds on the device that runs agent jobs, removes them, and records each result in \`log.md\` (✓ or ✗ with the reason).

\`\`\`
add: Call the dentist #health | date: tomorrow
add: Dune | list: Books
add: Book flights | parent: k3f9a2xq | date: 2027-01-10 | notes: Window seat
complete: k3f9a2xq
cancel: Old idea
schedule: k3f9a2xq | date: friday
schedule: k3f9a2xq | date: none
migrate: k3f9a2xq
move: Dune | to: Movies
move: k3f9a2xq | to: inbox
move: k3f9a2xq | to: 2027-01-05
move: k3f9a2xq | to: task:p8d2m1zz
rename: k3f9a2xq | to: Call the dentist about the crown
restore: k3f9a2xq
accept: k3f9a2xq
delete: k3f9a2xq
\`\`\`

A task is named by its **id** (best) or its **exact name** when only one task has it.
Days can be \`today\`, \`tomorrow\`, \`+3\`, a weekday (\`friday\`, the next one), \`YYYY-MM-DD\`, or \`none\`.

### 2. The link

The same actions as an Obsidian URL, for Shortcuts and automations:

\`\`\`
obsidian://docket?action=add&name=Call%20mum&date=tomorrow&source=agent
obsidian://docket?action=complete&id=k3f9a2xq&source=agent
obsidian://docket?add=Buy%20milk%20%23errands
obsidian://docket?mode=inbox
\`\`\`

Add \`source=agent\` when an agent sends it, \`show=no\` to stay where you are.

### 3. Editing notes directly

If you must, keep the rules above: new tasks need \`date\`, \`done: false\` and preferably no \`id\` (Docket adds one). Never move a note into or out of \`Archive/\` by hand; use \`complete\`, \`cancel\` and \`restore\`.

## Reading

- \`${root}/.docket/state.json\` has every task: \`id, name, path, status, archived, date, time, list, tags, parent, hasNotes, source, review, created\`, plus \`lists\` and \`tags\`. It's rewritten a few seconds after any change. Check \`generated\`.
- \`log.md\` shows what happened, by whom (\`user\`, \`link\`, \`agent\`, \`docket\`).

## Good jobs for an agent

- **Daily plan**: late tasks (open, \`date\` before today) → \`migrate\` or \`schedule\`; pick today's top three.
- **Inbox triage**: undated Inbox tasks → \`move\` to a list or \`schedule\` by their tags.
- **Break down**: a task's note text → \`add … | parent: <id>\` sub-tasks.
- **Weekly review**: summarise \`Archive/\` tasks with \`archived\` in the last 7 days.
`;
}

/** Short, stable task id: 8 characters of base-36. */
function newId() {
  const a = new Uint8Array(6);
  (window.crypto || {}).getRandomValues ? window.crypto.getRandomValues(a) : a.forEach((_, i) => { a[i] = Math.random() * 256; });
  return [...a].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 8);
}

/** "today", "tomorrow", "+3", "monday", "2027-01-02" → YYYY-MM-DD; "none"/"" → null; unknown → undefined. */
function parseDay(v) {
  if (v == null) return undefined;
  const s = String(v).trim().toLowerCase();
  if (!s || s === 'none' || s === 'inbox' || s === 'null') return null;
  const today = todayStr();
  if (s === 'today') return today;
  if (s === 'tomorrow') return addDays(today, 1);
  if (s === 'yesterday') return addDays(today, -1);
  if (/^[+-]\d+$/.test(s)) return addDays(today, Number(s));
  const iso = normDate(s);
  if (iso) return iso;
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const i = days.findIndex((d) => d.startsWith(s) && s.length >= 3);
  if (i >= 0) { const now = new Date(`${today}T12:00:00`).getDay(); return addDays(today, ((i - now + 7) % 7) || 7); }
  return undefined;
}

function sanitizeName(name) {
  return String(name || '')
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Build the task tree from a folder. */
function collect(app, folder, isRoot, skipPath) {
  const out = [];
  for (const child of folder.children) {
    if (skipPath && child.path === skipPath) continue; // the archive is read separately
    if (child instanceof TFile) {
      if (child.extension !== 'md') continue;
      if (child.name === AGENTS_FILE) continue;                // the agents' contract, not a task
      if (!isRoot && child.basename === folder.name) continue; // the folder's own note
      out.push(makeNode(app, child, null, []));
    } else if (child instanceof TFolder) {
      const note = child.children.find(
        (c) => c instanceof TFile && c.extension === 'md' && c.basename === child.name,
      );
      const kids = collect(app, child, false, skipPath);
      if (note) out.push(makeNode(app, note, child, kids));
      else out.push(...kids); // folder without its note: treat as transparent
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

function makeNode(app, file, folder, children) {
  const cache = app.metadataCache.getFileCache(file);
  const fm = (cache && cache.frontmatter) || {};
  return {
    file, folder, children,
    name: file.basename,
    date: normDate(fm.date),
    done: isDone(fm.done),
    cancelled: isDone(fm.cancelled),
    time: normTime(fm.time),
    migrated: normDates(fm.migrated), // days this task was moved away from
    archived: normDate(fm.archived), // day it went to the archive (done, won't do or deleted)
    from: typeof fm.archivedFrom === 'string' ? fm.archivedFrom : null, // folder it came from
    created: (file.stat && file.stat.ctime) || 0,
    tags: tagsOf(app, file),
    id: fm.id != null ? String(fm.id) : null,             // stable id (survives renames and moves)
    source: typeof fm.source === 'string' ? fm.source : null, // "agent" when an agent made it
    review: isDone(fm.review),                              // waiting for you to accept it
    // Anything in the note besides its frontmatter counts as notes.
    hasNotes: !!(cache && cache.sections && cache.sections.some((s) => s.type !== 'yaml')),
  };
}

function archivePathOf(rootPath) { return normalizePath(`${rootPath}/${ARCHIVE_DIR}`); }

/** Every task in the archive folder (with its sub-tasks). */
function archiveNodes(app, rootPath) {
  const dir = app.vault.getAbstractFileByPath(archivePathOf(rootPath));
  return dir instanceof TFolder ? collect(app, dir, true) : [];
}

/**
 * Archived tasks still shown where they came from: a dated one stays on its day for good,
 * an undated one (inbox, list, sub-task) only on the day it was archived.
 */
function stillShown(node, today) {
  return !!node.date || node.archived === today;
}

/** Puts archived tasks back under the task or folder they came from, below `basePath`. */
function attachArchived(nodes, archived, basePath, today) {
  const byFolder = new Map();
  const index = (list) => { for (const n of list) { if (n.folder) byFolder.set(n.folder.path, n); index(n.children); } };
  index(nodes);
  for (const a of archived) {
    if (!a.from || !stillShown(a, today)) continue;
    if (a.from !== basePath && !a.from.startsWith(`${basePath}/`)) continue;
    const parent = byFolder.get(a.from);
    if (parent) parent.children.push(a);
    // A sub-task whose parent task isn't here (archived too) stays hidden with it;
    // tasks of the base folder or of a list go on top.
    else if (a.from === basePath || a.from.split('/').slice(0, -1).join('/') === `${basePath}/${LISTS_DIR}`) nodes.push(a);
  }
  return nodes;
}

/** Every task under the planner folder: open ones (lists included) and archived ones, with the trail of parents. */
function allTasks(app, rootPath) {
  rootPath = normalizePath(rootPath);
  const out = [];
  const walk = (nodes, archived, trail) => {
    for (const n of nodes) { out.push({ node: n, archived, trail }); walk(n.children, archived, trail.concat(n.name)); }
  };
  const root = app.vault.getAbstractFileByPath(rootPath);
  if (root instanceof TFolder) {
    const tree = collect(app, root, true, archivePathOf(rootPath));
    tagLists(tree, `${rootPath}/${LISTS_DIR}/`);
    walk(tree, false, []);
  }
  const arch = archiveNodes(app, rootPath);
  tagLists(arch, `${rootPath}/${LISTS_DIR}/`);
  walk(arch, true, []);
  return out;
}

/** Where a task lives, for search and tag results: DONE/DROPPED, list, date or INBOX, parent, ARCHIVE. */
function whereOf(e) {
  const n = e.node;
  const parts = [];
  if (e.archived) parts.push(n.cancelled ? 'DROPPED' : 'DONE');
  if (n.list) parts.push(up(n.list));
  else if (n.date) parts.push(fmt(n.date, 'DD.MM'));
  else if (!e.archived && !e.trail.length) parts.push('INBOX'); // a sub-task shows its parent instead
  if (e.archived) parts.push('ARCHIVE');
  if (e.trail.length) parts.push(up(e.trail.join(' / ')));
  return parts.join(' · ');
}

/** Every tag in use, alphabetical, with how many tasks carry it and its place in the colour order. */
function tagIndex(tasks) {
  const map = new Map();
  for (const e of tasks) for (const g of e.node.tags) {
    if (!map.has(g.key)) map.set(g.key, { key: g.key, label: g.label, count: 0, open: 0 });
    const m = map.get(g.key);
    m.count += 1;
    if (!e.archived && !e.node.done && !e.node.cancelled) m.open += 1;
  }
  const list = [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
  list.forEach((m, i) => { m.index = i; });
  return { list, byKey: map };
}

function byCreation(a, b) { return (a.created - b.created) || a.name.localeCompare(b.name); }

function buildTree(app, rootPath, today) {
  const root = app.vault.getAbstractFileByPath(normalizePath(rootPath));
  if (!(root instanceof TFolder)) return [];
  const tree = collect(app, root, true, archivePathOf(root.path));
  attachArchived(tree, archiveNodes(app, root.path), root.path, today || todayStr());
  tagLists(tree, `${root.path}/${LISTS_DIR}/`);
  return tree;
}

/** Marks every task stored under Planner/Lists/<name>/ with `list: <name>`. */
function tagLists(nodes, prefix) {
  for (const n of nodes) {
    const path = n.from ? `${n.from}/` : n.file.path; // archived tasks keep the list they came from
    n.list = path.startsWith(prefix) ? path.slice(prefix.length).split('/')[0] : null;
    tagLists(n.children, prefix);
  }
}

/**
 * Walk the tree; a node matching `pred` is returned (with its whole subtree,
 * shown nested) and not descended into. `trail` = names of ancestors not shown.
 * `skip(n)` prunes a node and everything below it.
 */
function pick(nodes, pred, skip, trail) {
  const out = [];
  for (const n of nodes) {
    if (skip && skip(n)) continue;
    if (pred(n)) out.push({ node: n, trail });
    else out.push(...pick(n.children, pred, skip, trail.concat(n.name)));
  }
  return out;
}

function selectForDate(tree, day) {
  return pick(tree, (n) => n.date === day, null, []);
}

function selectForDay(tree, day) {
  const scheduled = selectForDate(tree, day);
  if (scheduled.length) return { mode: 'today', items: scheduled };
  const overdue = pick(tree, (n) => !n.done && !n.cancelled && !!n.date && n.date < day, null, []);
  return { mode: 'overdue', items: overdue };
}

function selectUnscheduled(tree) {
  // Undated tasks outside lists, oldest first. Finished ones are here only while still shown
  // (archived today). Anything dated is pruned with its subtree, so sub-tasks of scheduled
  // tasks don't leak into the inbox.
  const finished = (n) => (n.done || n.cancelled) && !n.archived;
  return pick(tree, (n) => !n.date && !n.list && !finished(n),
    (n) => !!n.date || !!n.list || finished(n), [])
    .sort((a, b) => byCreation(a.node, b.node));
}

/** Where an archived task came from, for the archive screen: a list's name, SCHEDULE or INBOX. */
function archiveGroup(node, listsPrefix) {
  if (node.from && `${node.from}/`.startsWith(listsPrefix)) return node.from.slice(listsPrefix.length).split('/')[0];
  return node.date ? 'Schedule' : 'Inbox';
}

/**
 * Notes captured from outside Obsidian (e.g. an iOS Shortcut) carry their name in a
 * `title:` frontmatter line, because the Shortcut can't reliably name the file.
 * Returns { title, text } with the cleaned-up note text, or null if there's no title.
 * Tolerates the misspelling `tittle:` and a closing `---` glued to the last line.
 */
function parseTitledNote(raw) {
  const lines = String(raw).replace(/\r\n?/g, '\n').split('\n');
  if (!lines.length || lines[0].trim() !== '---') return null;
  let end = -1;
  for (let i = 1; i < lines.length; i++) if (lines[i].trim() === '---') { end = i; break; }
  let fm;
  let body = '';
  if (end === -1) {
    fm = lines.slice(1).map((l) => l.replace(/\s*-{3}\s*$/, ''));
  } else {
    fm = lines.slice(1, end);
    body = lines.slice(end + 1).join('\n');
  }
  const isTitle = (l) => /^\s*(title|tittle)\s*:/i.test(l);
  const titleLine = fm.find(isTitle);
  if (titleLine == null) return null;
  let title = titleLine.replace(/^[^:]*:\s*/, '').trim();
  if (/^(["']).*\1$/.test(title)) title = title.slice(1, -1).trim();
  if (!sanitizeName(title)) return null;
  const keep = fm.filter((l) => !isTitle(l) && l.trim() !== '');
  if (!keep.some((l) => /^\s*date\s*:/.test(l))) keep.unshift('date:');
  if (!keep.some((l) => /^\s*done\s*:/.test(l))) keep.push('done: false');
  return { title, text: ['---', ...keep, '---', ''].join('\n') + body.replace(/^\n+/, '') };
}

function fmt(day, pattern) {
  const m = obsidian.moment;
  return m ? m(day, 'YYYY-MM-DD').format(pattern) : day;
}

/* ---------- modals ---------- */

class NameModal extends Modal {
  constructor(app, title, onSubmit, value) {
    super(app);
    this.titleText = title;
    this.onSubmit = onSubmit;
    this.value = value || '';
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass('docket-modal');
    contentEl.createEl('h3', { text: this.titleText });
    const input = contentEl.createEl('input', { type: 'text', cls: 'docket-modal-input' });
    input.placeholder = 'Name';
    input.value = this.value;
    const btn = contentEl.createEl('button', { text: 'Add', cls: 'mod-cta' });
    const submit = () => {
      const v = input.value;
      this.close();
      if (sanitizeName(v)) this.onSubmit(v);
    };
    btn.onclick = submit;
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    setTimeout(() => input.focus(), 50);
  }
  onClose() { this.contentEl.empty(); }
}

class DateModal extends Modal {
  constructor(app, title, value, onSubmit) {
    super(app);
    this.titleText = title;
    this.value = value;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass('docket-modal');
    contentEl.createEl('h3', { text: this.titleText });
    const input = contentEl.createEl('input', { type: 'date', cls: 'docket-modal-input' });
    input.value = this.value || todayStr();
    const row = contentEl.createDiv({ cls: 'docket-modal-buttons' });
    const save = row.createEl('button', { text: 'Save', cls: 'mod-cta' });
    save.onclick = () => { const v = input.value; this.close(); if (v) this.onSubmit(v); };
  }
  onClose() { this.contentEl.empty(); }
}

class ConfirmModal extends Modal {
  constructor(app, { title, message, confirm, onConfirm }) {
    super(app);
    this.opts = { title, message, confirm, onConfirm };
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass('docket-modal');
    contentEl.createEl('h3', { text: this.opts.title });
    contentEl.createEl('p', { text: this.opts.message });
    const row = contentEl.createDiv({ cls: 'docket-modal-buttons' });
    row.createEl('button', { text: 'Cancel' }).onclick = () => this.close();
    const ok = row.createEl('button', { text: this.opts.confirm, cls: 'mod-warning' });
    ok.onclick = () => { this.close(); this.opts.onConfirm(); };
  }
  onClose() { this.contentEl.empty(); }
}

/* ---------- UI components ----------
 * Small render functions that every screen is built from. Each one creates a
 * `dk-<name>` element styled only through the design tokens in styles.css.
 * See DESIGN.md for the catalogue.
 */

const ui = {
  /** Screen header: big title and an optional sub-line. */
  header(parent, { title, sub }) {
    const el = parent.createDiv({ cls: 'dk-header' });
    el.createDiv({ cls: 'dk-title', text: title });
    if (sub) el.createDiv({ cls: 'dk-sub', text: sub });
    return el;
  },

  /** Section: muted label above a list. Returns { el, list }. */
  /**
   * A full-width band with its own ground: `tone` is how much ink goes into the paper (0–100),
   * or 'accent' for today.
   */
  band(parent, { label, tone, onMenu, open, onToggle }) {
    const el = parent.createDiv({ cls: 'dk-band' });
    if (tone === 'accent') el.addClass('is-accent');
    else el.style.setProperty('--dk-tone', `${tone}%`);
    const head = el.createDiv({ cls: 'dk-band-head' });
    head.createDiv({ cls: 'dk-section-label', text: label });
    let count = null;
    if (onToggle) {
      // Accordion: tapping the band's label row opens or closes it; no icon, a count when closed.
      el.addClass('is-accordion');
      el.toggleClass('is-closed', !open);
      head.setAttr('role', 'button');
      head.setAttr('aria-expanded', String(!!open));
      count = head.createDiv({ cls: 'dk-band-count' });
      head.addEventListener('click', () => {
        const nowOpen = el.classList.contains('is-closed');
        el.addClass('is-animating'); // clip only while it folds, so sliding rows aren't cut otherwise
        window.clearTimeout(el.dkAnim);
        el.dkAnim = window.setTimeout(() => el.removeClass('is-animating'), 240);
        el.toggleClass('is-closed', !nowOpen);
        head.setAttr('aria-expanded', String(nowOpen));
        onToggle(nowOpen);
      });
    }
    if (onMenu) {
      const more = gIcon(head.createDiv({ cls: 'dk-more' }), 'more');
      more.setAttr('role', 'button');
      more.setAttr('aria-label', 'List actions');
      more.addEventListener('click', (e) => { e.stopPropagation(); onMenu(e); });
    }
    const fold = el.createDiv({ cls: 'dk-band-body' });   // grid row that eases between 0fr and 1fr
    const body = fold.createDiv({ cls: 'dk-band-inner' });
    const list = body.createDiv({ cls: 'dk-list' });
    return { el, body, list, count };
  },

  /** Ink share for band i of n: deepest first (28%), fading toward the paper (5%). */
  tone(i, n) {
    return n <= 1 ? 28 : Math.round(28 - (23 * i) / (n - 1));
  },

  section(parent, label) {
    const el = parent.createDiv({ cls: 'dk-section' });
    if (label) el.createDiv({ cls: 'dk-section-label', text: label });
    const list = el.createDiv({ cls: 'dk-list' });
    return { el, list };
  },

  /** Bullet-journal mark: • open, × done (won't-do is the same × with the line struck). */
  mark(parent, node, onToggle, ghost) {
    const hit = parent.createDiv({ cls: 'dk-mark' });
    let state = node.cancelled ? 'cancelled' : node.done ? 'done' : node.time ? 'event' : 'open';
    if (ghost) state = 'migrated';
    const GLYPH = { open: '•', event: '○', done: '×', cancelled: '×', migrated: '>' };
    const LABEL = { open: 'Task', event: 'Event', done: 'Done', cancelled: 'Won’t do', migrated: 'Migrated' };
    hit.addClass(`is-${state}`);
    hit.setAttr('aria-label', LABEL[state]);
    hit.createSpan({ cls: 'dk-mark-glyph', text: GLYPH[state] });
    if (!ghost) {
      hit.setAttr('role', 'checkbox');
      hit.setAttr('aria-checked', String(state === 'done' || state === 'cancelled'));
      hit.onclick = (e) => {
        haptic();
        const glyph = hit.querySelector('.dk-mark-glyph');
        if (state === 'open' || state === 'event') glyph.setText('×'); // show the result at once
        play(hit, 'is-popping');
        window.setTimeout(() => onToggle(e), reducedMotion() ? 0 : 140);
      };
    }
    return hit;
  },

  /** One task line: bujo mark, title (+ notes glyph), optional meta line, ··· menu.
   *  `age` tints the row: 'late-1' (due yesterday) or 'late-2' (older). */
  /**
   * Swipe a row sideways to reveal icon buttons behind it. `start` buttons sit at the left
   * edge (swipe right), `end` buttons at the right edge (swipe left).
   * Each button: { icon, label, run, tone: 'danger' }.
   */
  swipe(wrap, row, start, end) {
    const W = 44; // one button's width
    const sides = {};
    const bars = {};
    for (const [side, btns] of [['start', start], ['end', end]]) {
      if (!btns || !btns.length) continue;
      const bar = wrap.createDiv({ cls: `dk-actions is-${side}` });
      for (const b of btns) {
        const el = gIcon(bar.createDiv({ cls: `dk-action${b.tone ? ` is-${b.tone}` : ''}` }), b.icon);
        el.setAttr('role', 'button');
        el.setAttr('aria-label', b.label);
        el.addEventListener('click', async (e) => {
          e.stopPropagation();
          haptic(b.tone === 'danger' ? 'medium' : 'light');
          ui.closeSwipe();
          if (b.leaves) await leave(wrap);
          b.run();
        });
      }
      sides[side] = btns.length * W;
      bars[side] = bar;
    }
    if (!sides.start && !sides.end) return;
    // One line: [start buttons][row][end buttons]. The bars sit just outside the row's edges in the
    // same flex line, and the whole line slides, so they always end exactly where the row ended.
    const track = document.createElement('div');
    track.className = 'dk-track';
    wrap.insertBefore(track, row);
    // Width and margin set together, so a bar takes exactly no room until the line slides.
    if (bars.start) { Object.assign(bars.start.style, { width: `${sides.start}px`, marginInlineStart: `-${sides.start}px` }); track.appendChild(bars.start); }
    track.appendChild(row);
    if (bars.end) { Object.assign(bars.end.style, { width: `${sides.end}px`, marginInlineEnd: `-${sides.end}px` }); track.appendChild(bars.end); }
    let x0 = 0, y0 = 0, base = 0, dx = 0, dragging = false, decided = false, id = null;
    const set = (v, anim) => {
      const tr = anim ? 'transform .2s cubic-bezier(.2,.8,.2,1)' : 'none';
      track.style.transition = tr;
      track.style.transform = v ? `translateX(${v}px)` : '';
      // Each button appears only once its whole place is uncovered, so none is ever cut.
      const shown = Math.abs(v);
      for (const [side, bar] of Object.entries(bars)) {
        const open = (side === 'start' && v > 0) || (side === 'end' && v < 0);
        const btns = [...bar.children];
        const order = side === 'start' ? btns : btns.slice().reverse(); // nearest the screen edge first
        order.forEach((b, i) => b.toggleClass('is-shown', open && shown >= (i + 1) * W - 4));
      }
      wrap.toggleClass('is-open-start', v > 0);
      wrap.toggleClass('is-open-end', v < 0);
      wrap.dkOffset = v;
    };
    wrap.dkClose = () => set(0, true);
    row.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (ui.openSwipe && ui.openSwipe !== wrap) ui.closeSwipe();
      x0 = e.clientX; y0 = e.clientY; base = wrap.dkOffset || 0; dx = 0;
      dragging = true; decided = false; id = e.pointerId;
    });
    row.addEventListener('pointermove', (e) => {
      if (wrap.dkDragging) { dragging = false; return; }
      if (!dragging || e.pointerId !== id) return;
      const mx = e.clientX - x0, my = e.clientY - y0;
      if (!decided) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        decided = true;
        if (Math.abs(my) > Math.abs(mx)) { dragging = false; return; } // a scroll, not a swipe
        wrap.addClass('is-swiping');
        try { row.setPointerCapture(id); } catch (_) {}
      }
      dx = mx;
      let v = base + dx;
      v = Math.max(-(sides.end || 0) - 24, Math.min((sides.start || 0) + 24, v));
      set(v, false);
    });
    const finish = (e) => {
      if (!dragging || (e && e.pointerId !== id)) return;
      dragging = false;
      if (!decided) return;
      const v = base + dx;
      let to = 0;
      if (v > 0 && sides.start && v > sides.start / 2) to = sides.start;
      if (v < 0 && sides.end && -v > sides.end / 2) to = -sides.end;
      set(to, true);
      if (to && !base) haptic();
      ui.openSwipe = to ? wrap : null;
      row.dkJustSwiped = true; // the click that follows a drag is not a tap
      window.setTimeout(() => { row.dkJustSwiped = false; wrap.removeClass('is-swiping'); }, 50);
    };
    row.addEventListener('pointerup', finish);
    row.addEventListener('pointercancel', finish);
    row.addEventListener('click', (e) => {
      if (row.dkJustSwiped || wrap.dkOffset) { e.stopPropagation(); e.preventDefault(); if (wrap.dkOffset && !row.dkJustSwiped) ui.closeSwipe(); }
    }, true);
  },

  /** Round button that closes the keyboard (blurs whatever Docket field has focus). */
  kbHide(parent) {
    const b = gIcon(parent.createDiv({ cls: 'dk-kb-hide' }), 'down');
    b.setAttr('role', 'button');
    b.setAttr('aria-label', 'Close keyboard');
    // pointerdown keeps the field from losing focus before the tap lands; then blur on purpose.
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => { const a = document.activeElement; if (a && a.blur) a.blur(); });
    return b;
  },

  /** Hold still about half a second to start dragging a row; any earlier movement cancels it. */
  longPress(wrap, row, onLongPress) {
    let timer = null, x0 = 0, y0 = 0;
    const cancel = () => { window.clearTimeout(timer); timer = null; };
    row.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('.dk-tag, .dk-more, .dk-mark')) return;
      x0 = e.clientX; y0 = e.clientY;
      cancel();
      timer = window.setTimeout(() => {
        timer = null;
        if (wrap.dkOffset) return; // its buttons are open
        wrap.dkDragging = true;
        row.dkJustSwiped = true;   // the click that ends the press is not a tap
        onLongPress({ x: x0, y: y0, wrap });
      }, 450);
    });
    row.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) cancel(); });
    row.addEventListener('pointerup', cancel);
    row.addEventListener('pointercancel', cancel);
    row.addEventListener('contextmenu', (e) => e.preventDefault());
  },

  openSwipe: null,
  closeSwipe() {
    if (ui.openSwipe && ui.openSwipe.dkClose) ui.openSwipe.dkClose();
    ui.openSwipe = null;
  },

  /**
   * A tag pill in a category colour. Tags past the sixth reuse the six colours in lighter shades.
   * Ink is the darker of the theme's two colours, readable on every shade.
   */
  tagPill(parent, tag, index, onTap, opts = {}) {
    const LIFTS = [0, 45, 70, 22, 58, 82];
    const i = Math.max(0, index || 0);
    const pill = parent.createSpan({ cls: `dk-tag${opts.big ? ' is-big' : ''}`, text: `#${tag.label}` });
    pill.style.setProperty('--dk-tag-cat', `var(--cat-${(i % 6) + 1})`);
    pill.style.setProperty('--dk-tag-lift', `${LIFTS[Math.floor(i / 6) % LIFTS.length]}%`);
    if (opts.count != null) pill.createSpan({ cls: 'dk-tag-count', text: String(opts.count) });
    if (onTap) {
      pill.setAttr('role', 'button');
      pill.addEventListener('click', (e) => { e.stopPropagation(); onTap(tag.key); });
    }
    return pill;
  },

  task(parent, node, { depth = 0, meta, age, ghost, onToggle, onOpen, onMenu, swipeStart, swipeEnd, onTag, tagIdx, onLongPress }) {
    const wrap = parent.createDiv({ cls: 'dk-swipe' });
    if (node.file) wrap.dataset.path = node.file.path;
    const row = wrap.createDiv({ cls: 'dk-task' });
    if (ghost) row.addClass('is-migrated');
    else if (node.cancelled) row.addClass('is-cancelled');
    else if (node.done) row.addClass('is-done');
    if (age) row.addClass(`is-${age}`);
    row.style.setProperty('--dk-depth', String(depth)); // sub-task level; CSS turns it into the indent
    ui.mark(row, node, onToggle, ghost);
    const main = row.createDiv({ cls: 'dk-task-main' });
    const title = main.createDiv({ cls: 'dk-task-title' });
    if (node.time && !ghost) title.createSpan({ cls: 'dk-time', text: node.time });
    title.createSpan({ text: node.name });
    if (node.hasNotes) title.createSpan({ cls: 'dk-notes', text: '≡', attr: { 'aria-label': 'Has notes' } });
    if (node.tags && node.tags.length) {
      const tags = main.createDiv({ cls: 'dk-task-tags' });
      for (const g of node.tags) {
        const m = tagIdx && tagIdx.byKey.get(g.key);
        ui.tagPill(tags, g, m ? m.index : 0, onTag);
      }
    }
    if (meta) main.createDiv({ cls: 'dk-meta', text: meta });
    main.onclick = onOpen;
    const more = gIcon(row.createDiv({ cls: 'dk-more' }), 'more');
    more.setAttr('role', 'button');
    more.setAttr('aria-label', 'Task actions');
    more.onclick = onMenu;
    if (age) wrap.addClass(`is-${age}`);
    if (!ghost) ui.swipe(wrap, row, swipeStart, swipeEnd);
    if (!ghost && onLongPress) ui.longPress(wrap, row, onLongPress);
    return row;
  },

  /** Empty task row at the end of a list: a muted mark and blank text.
   *  Tapping anywhere on the row starts typing; Enter adds and keeps the row ready for the next. */
  addRow(parent, { glyph = '•', label = 'Add task', onSubmit }) {
    const row = parent.createDiv({ cls: 'dk-task dk-addrow' });
    const mark = row.createDiv({ cls: 'dk-mark is-add' });
    mark.createSpan({ cls: 'dk-mark-glyph', text: glyph });
    const input = row.createEl('input', { type: 'text', cls: 'dk-add' });
    input.setAttr('aria-label', label);
    input.setAttr('enterkeyhint', 'done');
    row.addEventListener('click', (e) => { if (e.target !== input) input.focus(); });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const v = input.value;
      if (!sanitizeName(v)) return;
      input.value = '';
      onSubmit(v);
    });
    return input;
  },

  /** Collapsible group line (a day or a list): "WED 23.12 ........ 2 ···".
   *  `onMenu` adds a ··· button. Returns { row, count }. */
  dayRow(parent, { label, open, onToggle, onMenu }) {
    const row = parent.createDiv({ cls: 'dk-day' });
    if (open) row.addClass('is-open');
    row.setAttr('role', 'button');
    row.setAttr('aria-expanded', String(!!open));
    gIcon(row.createSpan({ cls: 'dk-chev' }), open ? 'down' : 'right');
    row.createSpan({ cls: 'dk-day-label', text: label });
    const end = row.createSpan({ cls: 'dk-day-end' });
    const count = end.createSpan({ cls: 'dk-day-count' });
    if (onMenu) {
      const more = gIcon(row.createDiv({ cls: 'dk-more' }), 'more'); // same element and place as on task rows
      more.setAttr('role', 'button');
      more.setAttr('aria-label', 'List actions');
      more.addEventListener('click', (e) => { e.stopPropagation(); onMenu(e); });
    }
    row.onclick = onToggle;
    return { row, count };
  },

  /** Top bar: invisible overlay in the top-right corner holding icon buttons. */
  topbar(parent, items, onSelect) {
    const bar = parent.createDiv({ cls: 'dk-topbar' });
    for (const it of items) {
      const b = bar.createDiv({ cls: 'dk-top-btn' });
      gIcon(b, it.icon);
      b.setAttr('role', 'button');
      b.setAttr('aria-label', it.aria);
      b.onclick = () => onSelect(it.id);
    }
    return bar;
  },

  /** Bottom toolbar of icon buttons (text buttons for items without `icon`). */
  toolbar(parent, items, onSelect) {
    const bar = parent.createDiv({ cls: 'dk-toolbar' });
    const els = {};
    for (const it of items) {
      const b = bar.createDiv({ cls: it.icon ? 'dk-tool is-icon' : 'dk-tool' });
      if (it.icon) gIcon(b, it.icon); else b.setText(it.label);
      b.setAttr('role', 'button');
      b.setAttr('aria-label', it.aria || it.label);
      b.onclick = () => onSelect(it.id);
      b.dataset.tool = it.id;
      els[it.id] = b;
    }
    return els;
  },
};

/* ---------- the app view ---------- */

const TOOLS = [
  { id: 'capture', icon: 'inbox', aria: 'Inbox' },
  { id: 'week', icon: 'calendar', aria: 'Planner' },
  { id: 'lists', icon: 'list', aria: 'Lists' },
  { id: 'spotlight', icon: 'search', aria: 'Spotlight' },
];
const MODES = ['capture', 'week', 'lists', 'archive', 'tags', 'tag'];

const up = (s) => String(s).toUpperCase();

function daysAgo(day, today) {
  const [y1, m1, d1] = day.split('-').map(Number);
  const [y2, m2, d2] = today.split('-').map(Number);
  const n = Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 86400000);
  if (n === 1) return 'YESTERDAY';
  return `${n} DAYS AGO`;
}

class DocketView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.mode = 'week';
    this.expanded = new Set(); // upcoming days the user opened
    this.openLists = new Set(); // list folders the user opened
    this.closedArchive = new Set(); // archive groups the user closed
    this.slots = null;
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return 'Docket'; }
  getIcon() { return 'calendar-days'; }

  getState() { return { mode: this.mode, tag: this.tagKey || null }; }

  async setState(state, result) {
    if (state && MODES.includes(state.mode)) this.mode = state.mode;
    if (state && state.tag) this.tagKey = state.tag;
    if (this.mode === 'tag' && !this.tagKey) this.mode = 'tags';
    if (this.scrollEl) this.render();
    return super.setState(state, result);
  }

  async onOpen() {
    const c = this.contentEl;
    c.empty();
    c.addClass('docket-root');
    ui.topbar(c, [{ id: 'settings', icon: 'settings', aria: 'Settings' }], () => this.plugin.openSettings());
    // The screen scrolls up and down; the page inside it clips sideways, so nothing ever scrolls horizontally.
    this.screenEl = c.createDiv({ cls: 'dk-screen' });
    this.scrollEl = this.screenEl.createDiv({ cls: 'dk-page' });
    this.screenEl.addEventListener('scroll', () => ui.closeSwipe(), { passive: true });
    this.bindScreenSwipe();
    c.addEventListener('pointerdown', (e) => {
      if (ui.openSwipe && !ui.openSwipe.contains(e.target)) ui.closeSwipe();
    }, true);
    // Keyboard: while a Docket field has focus, the root gets `is-typing` and `--dk-kb`, the keyboard's
    // height over the layout (0 when the web view itself shrinks to make room).
    ui.kbHide(c.createDiv({ cls: 'dk-kb-float' }));
    // The height comes from whichever source reports it: the app shell's keyboard events (Obsidian's
    // iOS app sends keyboardWillShow / keyboardDidShow with keyboardHeight), the visual viewport, or a
    // --keyboard-height variable. If none does, the root gets `is-kb-unknown` and the search bar moves
    // to the top while typing, so it can't hide behind the keyboard.
    const vv = window.visualViewport;
    let shellKb = 0;
    let lastKb = 0;          // the keyboard's height last time it was known: used at once on the next focus
    let typingSince = 0;
    const track = () => {
      const a = document.activeElement;
      const typing = !!a && c.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName);
      const fromViewport = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
      const fromVar = parseFloat(getComputedStyle(document.body).getPropertyValue('--keyboard-height')) || 0;
      let kb = Math.max(shellKb, fromViewport, fromVar);
      if (kb) lastKb = kb;
      if (typing && !typingSince) typingSince = Date.now();
      if (!typing) typingSince = 0;
      if (typing && !kb && lastKb) kb = lastKb;
      // The top fallback only when no height has turned up for a while, so the bar doesn't jump.
      const unknown = typing && !kb && document.body.classList.contains('is-mobile') && Date.now() - typingSince > 600;
      c.toggleClass('is-typing', typing);
      c.toggleClass('is-kb-unknown', unknown);
      c.style.setProperty('--dk-kb', `${typing ? kb : 0}px`);
    };
    const shellShow = (e) => { shellKb = Number(e && (e.keyboardHeight || (e.detail && e.detail.keyboardHeight))) || shellKb; track(); };
    const shellHide = () => { shellKb = 0; track(); };
    for (const ev of ['keyboardWillShow', 'keyboardDidShow', 'native.keyboardshow']) this.registerDomEvent(window, ev, shellShow);
    for (const ev of ['keyboardWillHide', 'keyboardDidHide', 'native.keyboardhide']) this.registerDomEvent(window, ev, shellHide);
    this.registerDomEvent(c, 'focusin', () => { window.setTimeout(track, 0); window.setTimeout(track, 350); window.setTimeout(track, 700); });
    this.registerDomEvent(c, 'focusout', () => window.setTimeout(track, 0));
    if (vv) { this.registerDomEvent(vv, 'resize', track); this.registerDomEvent(vv, 'scroll', track); }
    this.toolEls = ui.toolbar(c, TOOLS, (id) => {
      if (id === 'spotlight') { if (this.spotEl) this.closeSpotlight(); else this.openSpotlight(); return; }
      this.closeSpotlight();
      this.setMode(id);
    });
    this.render();
  }

  async onClose() { this.contentEl.empty(); }

  /* ----- spotlight: search every task (lists, archive and note text too), or create what was typed ----- */

  async openSpotlight() {
    if (this.spotEl) { this.spotInput.focus(); return; }
    ui.closeSwipe();
    const plugin = this.plugin;
    const root = this.contentEl;
    const spot = root.createDiv({ cls: 'dk-spot' });
    this.spotEl = spot;
    root.addClass('has-spot');
    play(spot, 'is-entering');
    // Top bar: the way into Tags.
    const top = spot.createDiv({ cls: 'dk-spot-top' });
    // Top bar: Tags, Archive, Settings.
    for (const [icon, label, run] of [
      ['hash', 'Tags', () => this.goTo('tags')],
      ['archive', 'Archive', () => this.goTo('archive')],
      ['settings', 'Settings', () => { this.closeSpotlight(); plugin.openSettings(); }],
    ]) {
      const b = gIcon(top.createDiv({ cls: 'dk-top-btn' }), icon);
      b.setAttr('role', 'button');
      b.setAttr('aria-label', label);
      b.onclick = run;
    }
    const results = spot.createDiv({ cls: 'dk-spot-results' });
    // The search bar docks at the bottom: over the keyboard while typing, over the toolbar otherwise.
    const dock = spot.createDiv({ cls: 'dk-spot-dock' });
    const bar = dock.createDiv({ cls: 'dk-spot-bar' });
    gIcon(bar.createDiv({ cls: 'dk-spot-icon' }), 'search');
    const input = bar.createEl('input', { cls: 'dk-spot-input', attr: { type: 'text', placeholder: 'Search, go to, or add', enterkeyhint: 'go', autocapitalize: 'sentences' } });
    this.spotInput = input;
    const close = gIcon(bar.createDiv({ cls: 'dk-spot-close' }), 'close');
    close.setAttr('role', 'button');
    close.setAttr('aria-label', 'Close spotlight');
    close.onclick = () => this.closeSpotlight();
    ui.kbHide(dock);
    this.markTools();

    const rootPath = normalizePath(plugin.settings.rootFolder);
    const all = allTasks(this.app, rootPath);
    const tags = tagIndex(all);
    const lists = plugin.listFolders();
    const bodies = new Map();
    Promise.all(all.map(async (e) => {
      try {
        const raw = await this.app.vault.cachedRead(e.node.file);
        bodies.set(e.node.file.path, raw.replace(/^---\n[\s\S]*?\n---\n?/, '').replace(/^\s*(title|tittle):.*$/im, '').trim());
      } catch (_) { /* unreadable: names only */ }
    })).then(() => draw());

    // Screens and actions, found by name.
    const tomorrow = addDays(todayStr(), 1);
    const commands = [
      { icon: 'inbox', label: 'Inbox', words: 'inbox capture', run: () => this.goTo('capture') },
      { icon: 'calendar', label: 'Planner', words: 'planner week today calendar schedule', run: () => this.goTo('week') },
      { icon: 'list', label: 'Lists', words: 'lists', run: () => this.goTo('lists') },
      { icon: 'hash', label: 'Tags', words: 'tags', run: () => this.goTo('tags') },
      { icon: 'archive', label: 'Archive', words: 'archive done finished', run: () => this.goTo('archive') },
      { icon: 'settings', label: 'Settings', words: 'settings preferences theme', run: () => plugin.openSettings() },
      { icon: 'next', label: 'Update Docket', words: 'update docket upgrade version', run: () => plugin.updateDocket() },
      { icon: 'settings', label: plugin.settings.showObsidian ? 'Hide Obsidian interface' : 'Show Obsidian interface', words: 'obsidian interface show hide', run: () => plugin.setShowObsidian(!plugin.settings.showObsidian) },
      ...lists.map((f) => ({ icon: 'list', label: f.name, meta: 'LIST', words: `${f.name} list`, run: () => this.goTo('lists', { openList: f.path }) })),
    ];
    const matches = (words, q) => words.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || words.toLowerCase().startsWith(q);

    let rows = [];
    const draw = () => {
      results.empty();
      rows = [];
      const q = input.value.trim();
      const tagQuery = q.startsWith('#') ? q.slice(1).toLowerCase() : null;
      const ql = (tagQuery != null ? tagQuery : q).toLowerCase();
      const group = (label) => {
        if (label) results.createDiv({ cls: 'dk-spot-label', text: label });
        return results.createDiv({ cls: 'dk-spot-group' });
      };
      const row = (box, { icon, glyph, label, meta, snippet, run, cls }) => {
        const r = box.createDiv({ cls: `dk-spot-row${cls ? ` ${cls}` : ''}` });
        const g = r.createDiv({ cls: `dk-spot-glyph${glyph ? ' is-mark' : ''}` });
        if (icon) gIcon(g, icon); else g.setText(glyph || '');
        const main = r.createDiv({ cls: 'dk-spot-main' });
        main.createDiv({ cls: 'dk-spot-name', text: label });
        if (meta) main.createDiv({ cls: 'dk-spot-meta', text: meta });
        if (snippet) main.createDiv({ cls: 'dk-spot-snippet', text: snippet });
        r.onclick = () => run();
        rows.push(r);
        return r;
      };

      // Go to: screens, lists, actions.
      if (q && tagQuery == null) {
        const hits = commands.filter((c) => matches(c.words, ql));
        if (hits.length) {
          const box = group('GO TO');
          for (const c of hits.slice(0, 6)) row(box, { icon: c.icon, label: c.label, meta: c.meta, run: () => { this.closeSpotlight(); c.run(); } });
        }
      }
      // Tags.
      const tagHits = q ? tags.list.filter((m) => m.key.includes(ql)).sort((a, b) => (b.key.startsWith(ql) - a.key.startsWith(ql)) || (b.count - a.count)) : [];
      if (tagHits.length) {
        const box = group('TAGS');
        const cloud = box.createDiv({ cls: 'dk-spot-tags' });
        for (const m of tagHits.slice(0, 12)) {
          const pill = ui.tagPill(cloud, m, m.index, (key) => this.openTag(key), { count: m.count });
          rows.push(pill);
        }
      }
      // Tasks.
      if (tagQuery == null) {
        const hits = [];
        for (const e of all) {
          const name = e.node.name.toLowerCase();
          const body = bodies.get(e.node.file.path) || '';
          let score = -1, snippet = '';
          if (!q) score = e.archived ? -1 : 0;
          else if (name.startsWith(ql)) score = 3;
          else if (name.includes(ql)) score = 2;
          else {
            const i = body.toLowerCase().indexOf(ql);
            if (i >= 0) {
              score = 1;
              const a = Math.max(0, i - 24);
              snippet = `${a ? '…' : ''}${body.slice(a, i + ql.length + 40).replace(/\s+/g, ' ')}${i + ql.length + 40 < body.length ? '…' : ''}`;
            }
          }
          if (score >= 0) hits.push({ e, score, snippet });
        }
        hits.sort((a, b) => (b.score - a.score) || (a.e.archived - b.e.archived) || (b.e.node.created - a.e.node.created));
        const shown = q ? hits.slice(0, 50) : hits.filter((h) => !h.e.node.done && !h.e.node.cancelled).slice(0, 12);
        if (shown.length) {
          const box = group(q ? 'TASKS' : 'RECENT');
          for (const { e, snippet } of shown) {
            const n = e.node;
            const r = row(box, {
              glyph: n.cancelled || n.done ? '×' : n.time ? '○' : '•',
              label: n.name, meta: whereOf(e), snippet,
              cls: n.cancelled ? 'is-cancelled' : '',
              run: () => { this.closeSpotlight(); plugin.openNote(n.file); },
            });
            if (n.tags.length) {
              const box2 = r.querySelector('.dk-spot-main').createDiv({ cls: 'dk-task-tags' });
              for (const g of n.tags) { const m = tags.byKey.get(g.key); ui.tagPill(box2, g, m ? m.index : 0, (key) => this.openTag(key)); }
            }
          }
        } else if (q) {
          results.createDiv({ cls: 'dk-spot-label', text: 'NO TASKS FOUND' });
        }
        // Add: the typed text as a new task (its #tags become tags).
        if (q) {
          const box = group('ADD');
          const add = (icon, label, folder, date) => row(box, { icon, label, run: async () => { this.closeSpotlight(); await plugin.createTask(folder, q, date, true); } });
          add('plus', `Add “${q}” to Inbox`, rootPath, null);
          add('sun', `Add “${q}” to today`, rootPath, todayStr());
          add('right', `Add “${q}” to tomorrow`, rootPath, tomorrow);
          for (const f of lists) add('list', `Add “${q}” to ${f.name}`, f.path, null);
          row(box, { icon: 'plus', label: `New list “${sanitizeName(q)}”`, run: async () => { this.closeSpotlight(); await plugin.createList(q); this.goTo('lists'); } });
        }
      }
    };
    input.addEventListener('input', draw);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); this.closeSpotlight(); }
      if (e.key === 'Enter') {
        e.preventDefault();
        const q = input.value.trim();
        if (q.startsWith('#')) {
          // "#tag" + return: that tag's screen (exact name first, else the best match).
          const k = tagKey(q.slice(1));
          const m = tags.byKey.get(k) || tags.list.find((x) => x.key.startsWith(k)) || tags.list.find((x) => x.key.includes(k));
          if (m) this.openTag(m.key);
          return;
        }
        if (rows[0]) rows[0].click();
      }
    });
    draw();
    window.setTimeout(() => input.focus(), 30);
  }

  /* ----- dragging a task: onto another task (sub-task), a list, a day, or the Inbox ----- */

  startDrag(node, { x, y, wrap }) {
    if (this.drag) return;
    haptic('medium');
    ui.closeSwipe();
    const c = this.contentEl;
    const src = wrap.querySelector('.dk-task');
    const r = src.getBoundingClientRect();
    const ghost = c.createDiv({ cls: 'dk-drag-ghost' });
    ghost.appendChild(src.cloneNode(true));
    ghost.style.width = `${r.width}px`;
    const off = { x: x - r.left, y: y - r.top };
    wrap.addClass('is-dragged');
    c.addClass('is-dragging');
    const d = this.drag = { node, wrap, ghost, off, x, y, target: null, hoverTool: null, hoverSince: 0, raf: 0 };

    const place = () => { ghost.style.transform = `translate(${d.x - off.x}px, ${d.y - off.y}px)`; };
    place();
    const move = (px, py) => { d.x = px; d.y = py; place(); this.dragHover(); };
    const onPointer = (e) => move(e.clientX, e.clientY);
    const onTouch = (e) => { if (e.touches[0]) { e.preventDefault(); move(e.touches[0].clientX, e.touches[0].clientY); } };
    const end = () => this.endDrag();
    d.off_ = () => {
      document.removeEventListener('pointermove', onPointer);
      document.removeEventListener('touchmove', onTouch);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', end);
    };
    document.addEventListener('pointermove', onPointer);
    document.addEventListener('touchmove', onTouch, { passive: false });
    document.addEventListener('pointerup', end);
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
    // Scroll near the top and bottom edges while dragging.
    const tick = () => {
      if (!this.drag) return;
      const box = this.screenEl.getBoundingClientRect();
      if (d.y < box.top + 90) this.screenEl.scrollTop -= 8;
      else if (d.y > box.bottom - 140) this.screenEl.scrollTop += 8;
      d.raf = window.requestAnimationFrame(tick);
    };
    d.raf = window.requestAnimationFrame(tick);
    this.dragHover();
  }

  /** What's under the finger: a task, a band (list or day), the Inbox, or a toolbar screen. */
  dragTargetAt(x, y) {
    const d = this.drag;
    const el = document.elementFromPoint(x, y);
    if (!el || !this.contentEl.contains(el)) return null;
    const tool = el.closest('.dk-tool');
    if (tool) return { kind: 'tool', el: tool, id: tool.dataset.tool };
    const w = el.closest('.dk-swipe');
    if (w && w !== d.wrap && w.dataset.path) {
      const own = d.node.folder && w.dataset.path.startsWith(`${d.node.folder.path}/`);
      const target = this.nodeByPath.get(w.dataset.path);
      if (!own && target && !target.archived) return { kind: 'task', el: w, node: target };
    }
    const band = el.closest('[data-drop]');
    if (band) return { kind: band.dataset.drop, el: band, date: band.dataset.date, path: band.dataset.path };
    return null;
  }

  dragHover() {
    const d = this.drag;
    if (!d) return;
    const t = this.dragTargetAt(d.x, d.y);
    if (d.target && (!t || t.el !== d.target.el)) d.target.el.removeClass('is-drop-target');
    if (t && (!d.target || t.el !== d.target.el)) { t.el.addClass('is-drop-target'); if (t.kind !== 'tool') haptic(); }
    d.target = t;
    // Holding over a toolbar screen opens it, so a task can travel between screens.
    const id = t && t.kind === 'tool' && t.id !== 'spotlight' ? t.id : null;
    if (id !== d.hoverTool) { d.hoverTool = id; d.hoverSince = Date.now(); window.clearTimeout(d.toolTimer);
      if (id && id !== this.mode) d.toolTimer = window.setTimeout(() => { if (this.drag && this.drag.hoverTool === id) { haptic(); this.setMode(id); } }, 650);
    }
  }

  async endDrag() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    d.off_();
    window.cancelAnimationFrame(d.raf);
    window.clearTimeout(d.toolTimer);
    if (d.target) d.target.el.removeClass('is-drop-target');
    d.ghost.remove();
    d.wrap.removeClass('is-dragged');
    d.wrap.dkDragging = false;
    const srcRow = d.wrap.querySelector('.dk-task');
    window.setTimeout(() => { if (srcRow) srcRow.dkJustSwiped = false; }, 60);
    this.contentEl.removeClass('is-dragging');
    const t = d.target;
    if (!t) return;
    const p = this.plugin;
    try {
      if (t.kind === 'task') await p.dropOnTask(d.node, t.node);
      else if (t.kind === 'list') await p.dropOnList(d.node, t.path);
      else if (t.kind === 'day') await p.dropOnDay(d.node, t.date);
      else if (t.kind === 'inbox' || (t.kind === 'tool' && t.id === 'capture')) await p.dropOnInbox(d.node);
      else return;
      haptic();
    } catch (e) {
      new Notice(`Couldn't move “${d.node.name}”: ${e.message}`);
    }
  }

  /* ----- swiping sideways on the page (not on a task) moves between screens ----- */

  bindScreenSwipe() {
    const ORDER = ['capture', 'week', 'lists', 'tags', 'archive'];
    const page = this.screenEl;
    let x0 = 0, y0 = 0, on = false, decided = false, horizontal = false, id = null;
    page.addEventListener('pointerdown', (e) => {
      on = !e.target.closest('.dk-swipe, input, textarea, .dk-tag, .dk-band-head, .dk-cloud') && !this.drag && !this.spotEl;
      if (!on) return;
      x0 = e.clientX; y0 = e.clientY; decided = false; horizontal = false; id = e.pointerId;
    });
    page.addEventListener('pointermove', (e) => {
      if (!on || e.pointerId !== id) return;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      if (!decided && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) { decided = true; horizontal = Math.abs(dx) > Math.abs(dy) * 1.4; }
      if (decided && horizontal) this.scrollEl.style.transform = `translateX(${dx * 0.25}px)`;
    });
    const finish = (e) => {
      if (!on || (e && e.pointerId !== id)) return;
      on = false;
      this.scrollEl.style.transform = '';
      if (!horizontal) return;
      const dx = e.clientX - x0;
      if (Math.abs(dx) < 60) return;
      const cur = ORDER.indexOf(this.mode === 'tag' ? 'tags' : this.mode);
      const next = ORDER[cur + (dx < 0 ? 1 : -1)];
      if (cur < 0 || !next) return;
      haptic();
      this.slideDir = dx < 0 ? 'left' : 'right';
      this.setMode(next);
    };
    page.addEventListener('pointerup', finish);
    page.addEventListener('pointercancel', () => { on = false; this.scrollEl.style.transform = ''; });
  }

  /** Closes spotlight, then shows a screen. */
  goTo(mode, opts = {}) {
    this.closeSpotlight();
    if (opts.openList) this.openLists.add(opts.openList);
    if (this.mode === mode) this.render(); else this.setMode(mode);
  }

  markTools() {
    if (!this.toolEls) return;
    for (const [id, el] of Object.entries(this.toolEls)) el.toggleClass('is-active', id === 'spotlight' ? !!this.spotEl : !this.spotEl && id === this.mode);
  }

  closeSpotlight() {
    if (!this.spotEl) return;
    const gone = this.spotEl;
    this.spotEl = null;
    if (reducedMotion()) gone.remove();
    else { gone.addClass('is-leaving'); window.setTimeout(() => gone.remove(), 140); }
    this.contentEl.removeClass('has-spot');
    this.spotInput = null;
    this.markTools();
  }

  setMode(mode) {
    this.plugin.updateFocus();
    if (mode === 'lists') this.plugin.seedLists();
    if (this.mode !== mode) {
      this.mode = mode;
      this.render();
      this.screenEl.scrollTop = 0;
      this.app.workspace.requestSaveLayout();
    }
  }

  /** Full rebuild of the screen's structure (inputs included). */
  render() {
    if (!this.scrollEl) return;
    this.allTasksCache = allTasks(this.app, this.plugin.settings.rootFolder);
    this.tagIdx = tagIndex(this.allTasksCache);
    if (this.shownMode && this.shownMode !== this.mode) {
      // A new screen fades in; after a sideways swipe it slides in from that side.
      play(this.scrollEl, this.slideDir ? `is-sliding-${this.slideDir}` : 'is-entering');
      this.slideDir = null;
    }
    this.shownMode = this.mode;
    this.plugin.applyTheme();
    this.plugin.updateFocus();
    this.markTools();
    this.lastDay = todayStr();
    this.scrollEl.empty();
    this.slots = { days: [] };
    if (this.mode === 'capture') this.renderCapture();
    else if (this.mode === 'lists') this.renderLists();
    else if (this.mode === 'archive') this.renderArchive();
    else if (this.mode === 'tags') this.renderTags();
    else if (this.mode === 'tag') this.renderTag();
    else this.renderWeek();
    this.refresh();
  }

  renderWeek() {
    const el = this.scrollEl;
    const today = this.lastDay;
    const s = this.slots;
    ui.header(el, { title: up(fmt(today, 'dddd')), sub: up(fmt(today, 'D MMMM')) });

    // Today is one accent band: late tasks first, then today's.
    const todayBand = ui.band(el, { label: 'TODAY', tone: 'accent' });
    todayBand.el.addClass('is-first');
    Object.assign(todayBand.el.dataset, { drop: 'day', date: today });
    s.pending = ui.section(todayBand.el, 'PENDING');
    todayBand.el.insertBefore(s.pending.el, todayBand.el.firstChild); // late tasks above the TODAY label
    s.today = { el: todayBand.el, list: todayBand.list };
    ui.addRow(todayBand.body, {
      onSubmit: (v) => this.plugin.createTask(this.plugin.settings.rootFolder, v, today, true),
    });

    const n = Math.max(0, Math.min(13, Number(this.plugin.settings.daysAhead) || 0));
    for (let i = 1; i <= n; i++) {
      const day = addDays(today, i);
      const b = ui.band(el, {
        label: `${up(fmt(day, 'ddd'))} ${fmt(day, 'DD.MM')}`,
        tone: ui.tone(i - 1, n),
        open: this.expanded.has(day),
        onToggle: (o) => { if (o) this.expanded.add(day); else this.expanded.delete(day); },
      });
      ui.addRow(b.body, {
        onSubmit: (v) => this.plugin.createTask(this.plugin.settings.rootFolder, v, day, true),
      });
      Object.assign(b.el.dataset, { drop: 'day', date: day });
      s.days.push({ day, list: b.list, count: b.count });
    }
  }

  renderCapture() {
    const el = this.scrollEl;
    const s = this.slots;
    ui.header(el, { title: 'INBOX' });
    s.capture = ui.section(el, null);
    s.capture.el.dataset.drop = 'inbox';
    ui.addRow(s.capture.el, {
      onSubmit: (v) => this.plugin.createTask(this.plugin.settings.rootFolder, v, null, true),
    });
  }

  renderLists() {
    const el = this.scrollEl;
    const s = this.slots;
    const plugin = this.plugin;
    ui.header(el, { title: 'LISTS' });
    plugin.seedLists(); // first visit creates Books and Movies
    s.lists = [];
    const folders = plugin.listFolders();
    s.listNames = folders.map((f) => f.name).join('\n');
    folders.forEach((folder, i) => {
      const b = ui.band(el, {
        label: up(folder.name),
        tone: ui.tone(i, folders.length),
        onMenu: (evt) => this.showListMenu(evt, folder),
        open: this.openLists.has(folder.path),
        onToggle: (o) => { if (o) this.openLists.add(folder.path); else this.openLists.delete(folder.path); },
      });
      if (i === 0) b.el.addClass('is-first');
      Object.assign(b.el.dataset, { drop: 'list', path: folder.path });
      ui.addRow(b.body, { onSubmit: (v) => plugin.createTask(folder.path, v, null, true) });
      s.lists.push({ folder, list: b.list, count: b.count });
    });
    const after = el.createDiv({ cls: 'dk-section' });
    ui.addRow(after, { glyph: '+', label: 'New list', onSubmit: (v) => plugin.createList(v) });
  }

  /** Tags: every #tag in use, as a cloud of pills. */
  renderTags() {
    const el = this.scrollEl;
    ui.header(el, { title: 'TAGS' });
    this.slots.tags = el.createDiv({ cls: 'dk-cloud' });
  }

  fillTags(box) {
    box.empty();
    const idx = this.tagIdx;
    if (!idx.list.length) {
      box.createDiv({ cls: 'dk-empty', text: 'NO TAGS YET. WRITE #WORDS IN A TASK OR ITS NOTE.' });
      return;
    }
    for (const m of idx.list) {
      const pill = ui.tagPill(box, m, m.index, (key) => this.openTag(key), { big: true, count: m.count });
      if (!m.open) pill.addClass('is-quiet'); // only on finished tasks
    }
  }

  /** One tag: its open tasks, then its finished ones. */
  openTag(key) {
    ui.closeSwipe();
    this.tagKey = key;
    this.closeSpotlight();
    if (this.mode === 'tag') { this.render(); this.screenEl.scrollTop = 0; } else this.setMode('tag');
  }

  renderTag() {
    const el = this.scrollEl;
    const m = this.tagIdx.byKey.get(this.tagKey);
    const back = gIcon(el.createDiv({ cls: 'dk-back' }), 'back');
    back.setAttr('role', 'button');
    back.setAttr('aria-label', 'All tags');
    back.onclick = () => this.setMode('tags');
    ui.header(el, { title: `#${up(m ? m.label : this.tagKey)}`, sub: m ? `${m.count} TASK${m.count === 1 ? '' : 'S'}` : '' });
    this.slots.tagOpen = ui.section(el, null);
    this.slots.tagDone = ui.section(el, 'DONE');
  }

  fillTag() {
    const s = this.slots;
    const tasks = this.allTasksCache.filter((e) => e.node.tags.some((g) => g.key === this.tagKey));
    const finished = (e) => e.archived || e.node.done || e.node.cancelled;
    const open = tasks.filter((e) => !finished(e)).sort((a, b) => byCreation(a.node, b.node));
    const done = tasks.filter(finished).sort((a, b) => (b.node.archived || '').localeCompare(a.node.archived || ''));
    s.tagOpen.list.empty();
    s.tagDone.list.empty();
    for (const e of open) this.renderNode(s.tagOpen.list, { ...e.node, children: [] }, 0, null, whereOf(e));
    for (const e of done) this.renderNode(s.tagDone.list, { ...e.node, children: [] }, 0, null, whereOf(e));
    if (!open.length) s.tagOpen.list.createDiv({ cls: 'dk-empty', text: 'NO OPEN TASKS' });
    s.tagDone.el.toggleClass('is-hidden', !done.length);
  }

  /** Archive: every finished task, grouped by where it came from (Inbox, Schedule, each list). */
  renderArchive() {
    const el = this.scrollEl;
    ui.header(el, { title: 'ARCHIVE' });
    this.slots.archive = el.createDiv({ cls: 'dk-bands' });
  }

  fillArchive(box) {
    box.empty();
    const plugin = this.plugin;
    const prefix = `${plugin.listsPath()}/`;
    const groups = new Map([['Inbox', []], ['Schedule', []]]);
    for (const n of archiveNodes(this.app, plugin.settings.rootFolder)) {
      const g = archiveGroup(n, prefix);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(n);
    }
    const lists = [...groups.keys()].slice(2).sort((a, b) => a.localeCompare(b));
    const names = ['Inbox', 'Schedule', ...lists];
    names.forEach((name, i) => {
      const items = groups.get(name).sort((a, b) => (b.archived || '').localeCompare(a.archived || '') || byCreation(a, b));
      const b = ui.band(box, { label: up(name), tone: ui.tone(i, names.length) });
      if (i === 0) b.el.addClass('is-first');
      const list = b.list;
      if (!items.length) list.createDiv({ cls: 'dk-empty', text: 'NOTHING HERE' });
      for (const node of items) {
        const parts = [];
        if (node.date) parts.push(fmt(node.date, 'DD.MM'));
        if (node.archived) parts.push(`${node.cancelled ? 'DROPPED' : 'DONE'} ${fmt(node.archived, 'DD.MM')}`);
        this.renderNode(list, node, 0, null, parts.join(' · '));
      }
    });
  }

  showListMenu(evt, folder) {
    const plugin = this.plugin;
    const menu = new Menu();
    menu.addItem((i) => i.setTitle('Rename list…').setIcon('pencil')
      .onClick(() => new NameModal(this.app, 'Rename list', (name) => plugin.renameList(folder, name), folder.name).open()));
    menu.addItem((i) => {
      i.setTitle('Delete list…').setIcon('trash-2').onClick(() => plugin.confirmDeleteList(folder));
      if (i.setWarning) i.setWarning(true);
    });
    menu.showAtMouseEvent(evt);
  }

  /** Refill lists only, so inputs keep focus while typing. */
  refresh() {
    const s = this.slots;
    if (!s) return;
    const today = this.lastDay;
    this.allTasksCache = allTasks(this.app, this.plugin.settings.rootFolder);
    this.tagIdx = tagIndex(this.allTasksCache);
    if (s.tags) { this.fillTags(s.tags); return; }
    if (s.tagOpen) { this.fillTag(); return; }
    if (s.archive) { this.fillArchive(s.archive); return; }
    const tree = buildTree(this.app, this.plugin.settings.rootFolder, today);

    if (s.capture) {
      this.fill(s.capture.list, selectUnscheduled(tree), null);
      return;
    }

    if (s.lists) {
      // A list was added, renamed or removed: rebuild the rows.
      if (this.plugin.listFolders().map((f) => f.name).join('\n') !== s.listNames) { this.render(); return; }
      const archived = archiveNodes(this.app, this.plugin.settings.rootFolder);
      for (const l of s.lists) {
        const items = l.folder.children ? collect(this.app, l.folder, true) : [];
        attachArchived(items, archived, l.folder.path, today);
        items.sort(byCreation); // oldest first, like the inbox
        const openTasks = items.filter((n) => !n.done && !n.cancelled).length;
        l.count.setText(openTasks ? String(openTasks) : '');
        this.fill(l.list, items, null, null, null, null, true);
      }
      return;
    }

    const pending = pick(tree, (n) => !n.done && !n.cancelled && !!n.date && n.date < today, null, []);
    s.pending.el.toggleClass('is-hidden', !pending.length);
    this.fill(s.pending.list, pending, null,
      (node) => `${fmt(node.date, 'DD.MM')} · ${daysAgo(node.date, today)}`,
      (node) => (node.date === addDays(today, -1) ? 'late-1' : 'late-2'));
    const ghostsFor = (day) => pick(tree, (n) => n.migrated.includes(day) && n.date !== day && !n.cancelled, null, []);
    this.fill(s.today.list, selectForDate(tree, today), today, null, null, ghostsFor(today));

    for (const d of s.days) {
      const items = selectForDate(tree, d.day);
      const openTasks = items.filter((x) => !(x.node || x).done && !(x.node || x).cancelled).length;
      d.count.setText(openTasks ? String(openTasks) : '');
      this.fill(d.list, items, d.day, null, null, ghostsFor(d.day));
    }
  }

  /** Renders picked items (with their sub-tasks) into a list. */
  fill(list, items, ctxDay, metaFor, ageFor, ghosts, inList) {
    list.empty();
    const picked = items.length && items[0].node ? items : items.map((node) => ({ node, trail: [] }));
    for (const { node, trail } of (ctxDay ? byTime(picked) : picked)) {
      const parts = [];
      if (node.list && !inList) parts.push(up(node.list));
      if (trail && trail.length) parts.push(up(trail.join(' / ')));
      if (metaFor) parts.push(metaFor(node));
      this.renderNode(list, node, 0, ctxDay, parts.join('  '), ageFor ? ageFor(node) : null);
    }
    for (const { node } of ghosts || []) {
      ui.task(list, node, {
        ghost: true,
        meta: node.date ? `→ ${fmt(node.date, 'DD.MM')}` : '→ INBOX',
        onOpen: () => this.plugin.openNote(node.file),
        onMenu: (evt) => this.showMenu(evt, node),
      });
    }
    // Rows that weren't in this list a moment ago slide in.
    const keys = new Set([...list.querySelectorAll('.dk-swipe')].map((w) => w.dataset.path));
    if (list.dkKeys) for (const w of list.querySelectorAll('.dk-swipe')) if (!list.dkKeys.has(w.dataset.path)) play(w, 'is-entering');
    list.dkKeys = keys;
  }

  renderNode(list, node, depth, ctxDay, meta, age) {
    const plugin = this.plugin;
    (this.nodeByPath = this.nodeByPath || new Map()).set(node.file.path, node);
    let ownMeta = meta || (node.date && node.date !== ctxDay ? fmt(node.date, 'DD.MM') : '');
    if (node.review) ownMeta = ['FROM AGENT · REVIEW', ownMeta].filter(Boolean).join(' · ');
    ui.task(list, node, {
      depth,
      meta: ownMeta,
      age,
      onToggle: () => (node.archived ? plugin.restoreTask(node) : plugin.archiveTask(node, 'done')),
      onOpen: () => plugin.openNote(node.file),
      onMenu: (evt) => this.showMenu(evt, node),
      onTag: (key) => this.openTag(key),
      tagIdx: this.tagIdx,
      onLongPress: node.archived ? null : (p) => this.startDrag(node, p),
      ...this.swipesFor(node),
    });
    for (const child of node.children) this.renderNode(list, child, depth + 1, ctxDay, '');
  }

  /**
   * Swipe right: Schedule (undated), Today (undated or in the future) or Migrate (today or late),
   * and Sub-task. Swipe left: Won't do and Delete. Finished tasks: Restore / Delete.
   */
  swipesFor(node) {
    const plugin = this.plugin;
    const today = todayStr();
    const del = { icon: 'trash', label: 'Delete', tone: 'danger', run: () => plugin.confirmDelete(node) };
    if (node.archived) {
      return {
        swipeStart: [{ icon: 'undo', label: 'Restore', run: () => plugin.restoreTask(node) }],
        swipeEnd: [del],
      };
    }
    const start = [];
    if (node.review) start.push({ icon: 'check', label: 'Accept', run: () => plugin.perform({ action: 'accept', id: node.id || node.name }, 'user') });
    if (!node.date) {
      start.push({ icon: 'calendar', label: 'Schedule', run: () => new DateModal(this.app, node.name, null, (v) => plugin.setDate(node.file, v)).open() });
    }
    if (!node.date || node.date > today) {
      start.push({ icon: 'sun', label: 'Move to today', leaves: true, run: () => plugin.setDate(node.file, today) });
    } else {
      start.push({ icon: 'right', label: 'Migrate to next day', leaves: true, run: () => plugin.setDate(node.file, addDays(today, 1)) });
    }
    start.push({ icon: 'plus', label: 'Add sub-task', run: () => new NameModal(this.app, `Sub-task of “${node.name}”`, (name) => plugin.addSubtask(node, name)).open() });
    return {
      swipeStart: start,
      swipeEnd: [{ icon: 'minus', label: 'Won’t do', run: () => plugin.archiveTask(node, 'cancelled') }, del],
    };
  }

  showMenu(evt, node) {
    const plugin = this.plugin;
    const menu = new Menu();
    if (node.archived) {
      menu.addItem((i) => i.setTitle('Restore task').setIcon('rotate-ccw').onClick(() => plugin.restoreTask(node)));
      menu.addItem((i) => i.setTitle('Open note').setIcon('file-text').onClick(() => plugin.openNote(node.file)));
      menu.addSeparator();
      menu.addItem((i) => {
        i.setTitle('Delete for good…').setIcon('trash-2').onClick(() => plugin.confirmDelete(node));
        if (i.setWarning) i.setWarning(true);
      });
      menu.showAtMouseEvent(evt);
      return;
    }
    menu.addItem((i) => i.setTitle(node.date ? 'Change date…' : 'Schedule…').setIcon('calendar')
      .onClick(() => new DateModal(this.app, node.name, node.date,
        (v) => plugin.setDate(node.file, v)).open()));
    if (node.date) {
      menu.addItem((i) => i.setTitle('Unschedule').setIcon('calendar-x')
        .onClick(() => plugin.setDate(node.file, null)));
    }
    // Today for undated and future tasks; migrate for today's and late ones. Time is the note's `time` property.
    if (!node.date || node.date > todayStr()) {
      menu.addItem((i) => i.setTitle('Move to today').setIcon('calendar-check')
        .onClick(() => plugin.setDate(node.file, todayStr())));
    } else {
      menu.addItem((i) => i.setTitle('Migrate to next day').setIcon('chevron-right')
        .onClick(() => plugin.setDate(node.file, addDays(todayStr(), 1))));
    }
    menu.addItem((i) => i.setTitle('Add sub-task…').setIcon('plus')
      .onClick(() => new NameModal(this.app, `Sub-task of “${node.name}”`,
        (name) => plugin.addSubtask(node, name)).open()));
    menu.addItem((i) => i.setTitle('Open note').setIcon('file-text')
      .onClick(() => plugin.openNote(node.file)));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle('Won’t do').setIcon('ban')
      .onClick(() => plugin.archiveTask(node, 'cancelled')));
    menu.addItem((i) => {
      i.setTitle('Delete…').setIcon('trash-2').onClick(() => plugin.confirmDelete(node));
      if (i.setWarning) i.setWarning(true);
    });
    menu.showAtMouseEvent(evt);
  }
}

/* ---------- settings ---------- */

class DocketSettingTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName('Update Docket')
      .setDesc(`Installed: ${this.plugin.manifest.version}. Gets the newest release from GitHub and reloads Docket.`)
      .addButton((b) => b.setButtonText('Update').setCta().onClick(() => this.plugin.updateDocket()));
    containerEl.createEl('h3', { text: 'Agents' });
    new Setting(containerEl)
      .setName('Run agent jobs on this device')
      .setDesc('Reads the queue, keeps state.json and the log up to date, writes AGENTS.md and gives tasks ids. Turn it on for one device only (usually your Mac). Saved per device.')
      .addToggle((tg) => tg.setValue(this.plugin.isAgentDevice()).onChange((v) => this.plugin.setAgentDevice(v)));
    new Setting(containerEl)
      .setName('What agents may do')
      .setDesc('Applies to the queue and to links sent with source=agent.')
      .addDropdown((d) => d
        .addOption('add', 'Add tasks only')
        .addOption('edit', 'Add and change, never delete')
        .addOption('full', 'Everything, including delete')
        .setValue(this.plugin.settings.agentAccess)
        .onChange(async (v) => { this.plugin.settings.agentAccess = v; await this.plugin.saveSettings(); this.plugin.writeAgentsFile(true); }));
    new Setting(containerEl)
      .setName('Review tasks agents add')
      .setDesc('They show “FROM AGENT · REVIEW” until you accept them (swipe right).')
      .addToggle((tg) => tg.setValue(!!this.plugin.settings.agentReview).onChange(async (v) => { this.plugin.settings.agentReview = v; await this.plugin.saveSettings(); this.plugin.writeAgentsFile(true); }));
    new Setting(containerEl)
      .setName('AGENTS.md')
      .setDesc(`${this.plugin.settings.rootFolder}/AGENTS.md tells agents how Docket works; queue, snapshot and log are in ${this.plugin.settings.rootFolder}/.docket/.`)
      .addButton((b) => b.setButtonText('Write it now').onClick(async () => { await this.plugin.writeAgentsFile(true); await this.plugin.writeSnapshot(); new Notice('Docket: AGENTS.md and state.json written.'); }));
    containerEl.createEl('h3', { text: 'Docket' });
    new Setting(containerEl)
      .setName('Archive')
      .setDesc('Finished, dropped and deleted tasks, grouped by Inbox, Schedule and each list.')
      .addButton((b) => b.setButtonText('Open archive').onClick(() => {
        if (this.app.setting && this.app.setting.close) this.app.setting.close();
        this.plugin.openApp('archive');
      }));
    new Setting(containerEl)
      .setName('Planner folder')
      .setDesc('Folder in this vault that holds the task files.')
      .addText((t) => t
        .setPlaceholder('Planner')
        .setValue(this.plugin.settings.rootFolder)
        .onChange(async (v) => {
          this.plugin.settings.rootFolder = normalizePath(v.trim() || 'Planner');
          await this.plugin.saveSettings();
          this.plugin.refreshViews(true);
        }));
    new Setting(containerEl)
      .setName('Theme')
      .setDesc('Graphite themes. Each has a light and a dark side, which follows Obsidian.')
      .addDropdown((d) => {
        for (const th of THEMES) d.addOption(th.id, th.label);
        d.setValue(this.plugin.settings.theme || 'mono');
        d.onChange(async (v) => {
          this.plugin.settings.theme = v;
          await this.plugin.saveSettings();
          this.plugin.applyTheme();
        });
      });
    new Setting(containerEl)
      .setName('Show Obsidian interface')
      .setDesc('On: Obsidian’s tabs, menus and buttons stay visible. Off: Docket is full screen.')
      .addToggle((tg) => tg
        .setValue(!!this.plugin.settings.showObsidian)
        .onChange((v) => this.plugin.setShowObsidian(v)));
    // Obsidian 1.16+ on phones draws its navigation natively, which no plugin can hide.
    // Where this Obsidian exposes that setting, offer it here.
    const nativeKey = this.plugin.nativeInterfaceKey();
    if (nativeKey) {
      new Setting(containerEl)
        .setName('Obsidian native interface')
        .setDesc('Its buttons stay on top of Docket. Turn it off for a clean full screen, then restart Obsidian.')
        .addToggle((tg) => tg
          .setValue(!!this.app.vault.getConfig(nativeKey))
          .onChange((v) => {
            this.app.vault.setConfig(nativeKey, v);
            new Notice('Restart Obsidian to apply the interface change.');
          }));
    }
    new Setting(containerEl)
      .setName('Days after today')
      .setDesc('How many upcoming days the Planner screen lists below today (0–13).')
      .addText((t) => t
        .setValue(String(this.plugin.settings.daysAhead))
        .onChange(async (v) => {
          const n = parseInt(v, 10);
          if (isNaN(n)) return;
          this.plugin.settings.daysAhead = Math.max(0, Math.min(13, n));
          await this.plugin.saveSettings();
          this.plugin.refreshViews(true);
        }));
  }
}

/* ---------- plugin ---------- */

class DocketPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this.refreshTimer = null;

    this.registerEvent(this.app.workspace.on('css-change', () => this.applyTheme()));
    this.registerView(VIEW_TYPE, (leaf) => new DocketView(leaf, this));

    this.addRibbonIcon('calendar-days', 'Open Docket', () => this.openApp('week'));
    this.addCommand({ id: 'open-week', name: 'Open Planner', callback: () => this.openApp('week') });
    this.addCommand({ id: 'open-capture', name: 'Open Inbox', callback: () => this.openApp('capture') });
    this.addCommand({ id: 'open-lists', name: 'Open Lists', callback: () => this.openApp('lists') });
    this.addCommand({ id: 'show-obsidian', name: 'Toggle Obsidian interface', callback: () => this.setShowObsidian(!this.settings.showObsidian) });

    this.addSettingTab(new DocketSettingTab(this.app, this));

    // Launch link: obsidian://docket  or  obsidian://docket?mode=capture
    // Actions: obsidian://docket?action=add&name=Call%20mum&date=tomorrow  (see AGENTS.md)
    // Shorthand: obsidian://docket?add=Buy%20milk%20%23errands
    this.registerObsidianProtocolHandler('docket', (params) => {
      const go = async () => {
        const p = Object.assign({}, params);
        if (p.add && !p.action) { p.action = 'add'; p.name = p.add; }
        const act = p.action && p.action !== 'docket' ? String(p.action) : null;
        if (act && act !== 'open') {
          const source = p.source === 'agent' ? 'agent' : 'link';
          await this.perform({ ...p, action: act }, source);
          if (p.show !== 'no') this.openApp(this.modeFor(p));
          return;
        }
        this.openApp(this.modeFor(p));
      };
      if (this.app.workspace.layoutReady) go(); else this.app.workspace.onLayoutReady(go);
    });
    this.startAgentJobs();

    const r = () => { this.refreshViews(false); this.scheduleSnapshot(); };
    this.registerEvent(this.app.vault.on('create', r));
    this.registerEvent(this.app.vault.on('delete', r));
    this.registerEvent(this.app.vault.on('rename', r));
    this.registerEvent(this.app.metadataCache.on('changed', r));
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.updateFocus()));
    this.registerEvent(this.app.workspace.on('layout-change', () => this.updateFocus()));
    this.registerEvent(this.app.workspace.on('resize', () => this.updateFocus()));
    // Obsidian can re-create its floating buttons (e.g. after scrolling): keep checking while focused.
    this.registerInterval(window.setInterval(() => this.hideStrays(), 1500));
    this.app.workspace.onLayoutReady(() => {
      this.applyTheme();
      this.updateFocus();
      // Name captured notes once the vault is loaded, then whenever one arrives or changes
      // (iCloud often creates the file first and fills it a moment later).
      this.scanCaptured();
      window.setTimeout(() => this.sweepFinished(), 10000);
      const onFile = (f) => this.queueCaptured(f);
      this.registerEvent(this.app.vault.on('create', onFile));
      this.registerEvent(this.app.vault.on('modify', onFile));
    });

    // Keep the clock current; rebuild when the day rolls over.
    this.registerInterval(window.setInterval(() => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
        const v = leaf.view;
        if (!(v instanceof DocketView)) continue;
        if (v.lastDay !== todayStr()) v.render(); else v.refresh();
      }
    }, 30 * 1000));
  }

  /** Graphite theme on Docket's own elements; the side follows Obsidian's light or dark mode. */
  applyTheme() {
    if (OLD_THEMES[this.settings.theme]) this.settings.theme = OLD_THEMES[this.settings.theme];
    if (!THEMES.some((x) => x.id === this.settings.theme)) this.settings.theme = 'graphite';
    const mode = document.body.classList.contains('theme-dark') ? 'dark' : 'light';
    const value = graphiteTheme(this.settings.theme, mode);
    document.querySelectorAll('.docket-root, .dk-note-bar').forEach((el) => el.setAttribute('data-theme', value));
    for (const th of THEMES) document.body.removeClass(`docket-theme-${th.id}`); // classes from before Graphite
  }

  onunload() {
    this.placeOverlay(false);
    this.clearStrays();
    if (this.overlayEl) this.overlayEl.remove();
    document.body.removeClass(FOCUS_CLASS);
    document.body.removeClass(MORE_CLASS);
    document.body.removeClass(EDITING_CLASS);
    document.querySelectorAll('.docket-note-bar').forEach((el) => el.remove());
    document.querySelectorAll('.docket-note-leaf').forEach((el) => el.removeClass('docket-note-leaf'));
  }

  async saveSettings() { await this.saveData(this.settings); }

  async openApp(mode) {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (leaf) {
      workspace.revealLeaf(leaf);
      workspace.setActiveLeaf(leaf, { focus: true });
      if (leaf.view instanceof DocketView) leaf.view.setMode(mode);
    } else {
      leaf = workspace.getLeaf('tab');
      await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { mode } });
      workspace.revealLeaf(leaf);
    }
    this.updateFocus();
  }

  updateFocus() {
    const ws = this.app.workspace;
    if (this.noteLeaf && !this.isLeafAlive(this.noteLeaf)) this.noteLeaf = null;
    const view = ws.getActiveViewOfType(DocketView);
    const editing = !!this.noteLeaf && ws.activeLeaf === this.noteLeaf;
    // On phones Obsidian doesn't always report Docket as the active view (newer mobile
    // layouts), so also treat a Docket view that is actually on screen as active.
    const shown = document.body.hasClass('is-mobile') && ws.getLeavesOfType(VIEW_TYPE).some((l) => {
      const el = l.view && l.view.containerEl;
      return !!el && el.isConnected && el.getClientRects().length > 0;
    });
    const on = (!!view || shown || editing) && !this.settings.showObsidian;
    document.body.toggleClass(MORE_CLASS, !!this.settings.showObsidian || document.body.classList.contains('has-native-chrome'));
    document.body.toggleClass(FOCUS_CLASS, on);
    document.body.toggleClass(EDITING_CLASS, on && editing);
    if (editing) this.decorateNoteLeaf(this.noteLeaf);
    this.placeOverlay(on && !editing);
    if (on) this.scheduleStrays(); else this.clearStrays();
  }

  /* ----- full-screen layer -----
   * In focus mode Docket's content is moved into a layer attached to <body>, outside
   * Obsidian's workspace, so no container, padding or transform of Obsidian's can
   * shift or clip it. It goes back into its leaf when focus mode ends. */
  placeOverlay(show) {
    if (!this.overlayEl) this.overlayEl = document.body.createDiv({ cls: 'docket-overlay' });
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    const view = leaf && leaf.view instanceof DocketView ? leaf.view : null;
    if (!view) { this.overlayEl.removeClass('is-shown'); return; }
    const content = view.contentEl;
    if (show) {
      if (content.parentElement !== this.overlayEl) this.overlayEl.appendChild(content);
      this.overlayEl.addClass('is-shown');
    } else {
      if (content.parentElement === this.overlayEl) view.containerEl.appendChild(content);
      this.overlayEl.removeClass('is-shown');
    }
  }

  /** The element that must stay visible: Docket's layer, or the note being edited. */
  focusRoot() {
    if (document.body.hasClass(EDITING_CLASS) && this.noteLeaf && this.noteLeaf.view) return this.noteLeaf.view.containerEl;
    return this.overlayEl;
  }

  /** Points across the screen, used to find anything drawn on top of Docket. */
  samplePoints() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const xs = [6, w * 0.12, w * 0.3, w * 0.5, w * 0.7, w * 0.88, w - 6];
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const y = i === 0 ? 6 : i === 12 ? h - 6 : (h * i) / 12;
      for (const x of xs) pts.push([x, y]);
    }
    return pts;
  }

  /** Walks up from `el` to the biggest ancestor that doesn't contain Docket. */
  strayFor(el, root) {
    if (!el || !root || root.contains(el)) return null;
    if (el.closest(STRAY_KEEP)) return null;
    let node = el;
    while (node.parentElement && node.parentElement !== document.body
      && node.parentElement !== document.documentElement && !node.parentElement.contains(root)) {
      node = node.parentElement;
    }
    if (node.contains(root) || node === document.body || node === document.documentElement) return null;
    return node;
  }

  /** Hides whatever Obsidian draws over Docket (floating navigation, buttons), by position, not by name. */
  hideStrays() {
    if (!document.body.hasClass(FOCUS_CLASS)) return;
    const root = this.focusRoot();
    for (let pass = 0; pass < 3; pass++) {
      let found = false;
      for (const [x, y] of this.samplePoints()) {
        const stray = this.strayFor(document.elementFromPoint(x, y), root);
        if (stray && !stray.hasClass(STRAY_CLASS)) { stray.addClass(STRAY_CLASS); found = true; }
      }
      if (!found) break;
    }
  }

  scheduleStrays() {
    window.requestAnimationFrame(() => this.hideStrays());
    window.setTimeout(() => this.hideStrays(), 400);
  }

  clearStrays() {
    document.querySelectorAll(`.${STRAY_CLASS}`).forEach((el) => el.removeClass(STRAY_CLASS));
  }


  isLeafAlive(leaf) {
    let alive = false;
    this.app.workspace.iterateAllLeaves((l) => { if (l === leaf) alive = true; });
    return alive;
  }

  /** Adds the "‹ Docket" bar to the leaf that shows a task note opened from Docket. */
  decorateNoteLeaf(leaf) {
    const el = leaf && leaf.view && leaf.view.containerEl;
    if (!el) return;
    el.addClass('docket-note-leaf');
    if (el.querySelector(':scope > .docket-note-bar')) return;
    const bar = createDiv({ cls: 'docket-note-bar dk-note-bar' });
    el.prepend(bar);
    const back = gIcon(bar.createDiv({ cls: 'dk-note-back' }), 'back');
    back.setAttr('role', 'button');
    back.setAttr('aria-label', 'Back to Docket');
    back.onclick = () => this.backToDocket();
  }

  async backToDocket() {
    const ws = this.app.workspace;
    const noteLeaf = this.noteLeaf;
    this.noteLeaf = null;
    if (noteLeaf && this.isLeafAlive(noteLeaf)) noteLeaf.detach();
    const leaf = ws.getLeavesOfType(VIEW_TYPE)[0];
    if (leaf) {
      ws.revealLeaf(leaf);
      ws.setActiveLeaf(leaf, { focus: true });
    } else {
      await this.openApp('week');
    }
    this.updateFocus();
  }

  /** Name of Obsidian's (undocumented) native-interface setting, if this version has one. */
  nativeInterfaceKey() {
    const cfg = (this.app.vault && this.app.vault.config) || {};
    return Object.keys(cfg).find((k) => /native/i.test(k) && /interface|ui|chrome/i.test(k) && typeof cfg[k] === 'boolean') || null;
  }

  async setShowObsidian(show) {
    this.settings.showObsidian = !!show;
    await this.saveSettings();
    this.updateFocus();
  }

  openSettings() {
    const s = this.app.setting;
    if (s && s.open && s.openTabById) {
      s.open();
      s.openTabById(this.manifest.id);
    } else {
      new Notice('Open Settings → Docket');
    }
  }

  /** Opens a task note in Obsidian's editor while keeping Docket's full-screen mode. */
  async openNote(file) {
    const ws = this.app.workspace;
    const leaf = this.noteLeaf && this.isLeafAlive(this.noteLeaf) ? this.noteLeaf : ws.getLeaf('tab');
    this.noteLeaf = leaf;
    await leaf.openFile(file, { active: true });
    ws.setActiveLeaf(leaf, { focus: true });
    this.decorateNoteLeaf(leaf);
    this.updateFocus();
  }

  refreshViews(full) {
    window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
        const v = leaf.view;
        if (!(v instanceof DocketView)) continue;
        if (full) v.render(); else v.refresh();
      }
    }, 150);
  }

  inRoot(file) {
    const root = normalizePath(this.settings.rootFolder);
    return file instanceof TFile && file.extension === 'md'
      && (file.path === root || file.path.startsWith(`${root}/`));
  }

  scanCaptured() {
    for (const f of this.app.vault.getMarkdownFiles()) this.queueCaptured(f);
  }

  queueCaptured(file) {
    if (!this.inRoot(file)) return;
    this.captureTimers = this.captureTimers || new Map();
    window.clearTimeout(this.captureTimers.get(file.path));
    this.captureTimers.set(file.path, window.setTimeout(() => {
      this.captureTimers.delete(file.path);
      this.nameCaptured(file);
    }, 400));
  }

  async nameCaptured(file) {
    this.busy = this.busy || new Set();
    if (this.busy.has(file) || !this.inRoot(file)) return;
    this.busy.add(file);
    try {
      const raw = await this.app.vault.read(file);
      const parsed = parseTitledNote(raw);
      if (!parsed) return;
      await this.app.vault.modify(file, parsed.text);
      const split = splitTags(parsed.title);
      if (split.tags.length) {
        await this.app.fileManager.processFrontMatter(file, (fm) => {
          const have = Array.isArray(fm.tags) ? fm.tags : fm.tags ? [fm.tags] : [];
          fm.tags = [...new Set([...have, ...split.tags])];
        });
      }
      const name = sanitizeName(split.text || split.tags.join(' '));
      const folder = file.parent ? file.parent.path : this.settings.rootFolder;
      if (file.basename !== name) {
        const base = this.uniqueBase(folder, name);
        await this.app.fileManager.renameFile(file, normalizePath(`${folder}/${base}.md`));
      }
    } catch (e) {
      console.error('Docket: could not name captured note', file.path, e);
    } finally {
      this.busy.delete(file);
    }
  }

  async ensureFolder(path) {
    const p = normalizePath(path);
    if (!this.app.vault.getAbstractFileByPath(p)) await this.app.vault.createFolder(p);
    return p;
  }

  uniqueBase(folderPath, name) {
    const v = this.app.vault;
    let base = name;
    let i = 2;
    while (v.getAbstractFileByPath(normalizePath(`${folderPath}/${base}.md`))
        || v.getAbstractFileByPath(normalizePath(`${folderPath}/${base}`))) {
      base = `${name} ${i++}`;
    }
    return base;
  }

  async createTask(folderPath, rawName, date, parseTime, extra = {}) {
    let time = null;
    if (parseTime) ({ time, name: rawName } = splitTime(rawName));
    const split = splitTags(rawName); // "Buy milk #errands" → name "Buy milk", tags [errands]
    rawName = split.text || split.tags.join(' '); // a name that is only a tag keeps the tag's word
    const name = sanitizeName(rawName);
    if (!name) return null;
    const folder = await this.ensureFolder(folderPath);
    const base = this.uniqueBase(folder, name);
    const path = normalizePath(`${folder}/${base}.md`);
    try {
      const timeLine = time ? `time: "${time}"\n` : '';
      const allTags = [...new Set([...split.tags, ...(extra.tags || [])])];
      const tagLines = allTags.length ? `tags:\n${allTags.map((g) => `  - ${g}`).join('\n')}\n` : '';
      const extraLines = `${extra.source ? `source: ${extra.source}\n` : ''}${extra.review ? 'review: true\n' : ''}`;
      const body = extra.notes ? `${String(extra.notes).trim()}\n` : '';
      return await this.app.vault.create(path, `---\nid: ${newId()}\ndate:${date ? ` ${date}` : ''}\n${timeLine}${tagLines}${extraLines}done: false\n---\n${body}`);
    } catch (e) {
      new Notice(`Couldn't create “${base}”: ${e.message}`);
      return null;
    }
  }

  /** The folder that holds a task's sub-tasks, turning "X.md" into "X/X.md" if needed. */
  async taskFolder(node) {
    if (node.folder) return node.folder.path;
    const file = node.file;
    const folderPath = normalizePath(`${file.parent.path}/${file.basename}`);
    try {
      await this.ensureFolder(folderPath);
      await this.app.fileManager.renameFile(file, normalizePath(`${folderPath}/${file.name}`));
      return folderPath;
    } catch (e) {
      new Notice(`Couldn't convert “${file.basename}” into a folder: ${e.message}`);
      return null;
    }
  }

  async addSubtask(node, rawName) {
    const folderPath = await this.taskFolder(node);
    if (folderPath) await this.createTask(folderPath, rawName, null);
  }

  modeFor(p) {
    const m = p && p.mode;
    return m === 'capture' || m === 'inbox' ? 'capture' : m === 'lists' ? 'lists' : m === 'tags' ? 'tags' : m === 'archive' ? 'archive' : 'week';
  }

  /* ----- agents: one action engine behind the link, the queue file and Docket's own UI ----- */

  agentDir() { return normalizePath(`${this.settings.rootFolder}/${AGENT_DIR}`); }

  /** This device runs agent jobs (queue, snapshot, log, AGENTS.md, ids)? Stored per device, not synced. */
  isAgentDevice() {
    const v = this.app.loadLocalStorage ? this.app.loadLocalStorage('docket-agent-device') : window.localStorage.getItem('docket-agent-device');
    if (v === 'on' || v === true || v === 'true') return true;
    if (v === 'off' || v === false || v === 'false') return false;
    return !obsidian.Platform || !obsidian.Platform.isMobile; // default: desktops yes, phones no
  }
  setAgentDevice(on) {
    const v = on ? 'on' : 'off';
    if (this.app.saveLocalStorage) this.app.saveLocalStorage('docket-agent-device', v); else window.localStorage.setItem('docket-agent-device', v);
    if (on) this.startAgentJobs();
  }

  async ensureAgentDir() {
    const a = this.app.vault.adapter;
    const dir = this.agentDir();
    if (!(await a.exists(dir))) await a.mkdir(dir);
    return dir;
  }

  /** Appends one line to .docket/log.md: when, who, what, and whether it worked. */
  async logAction(source, text, ok = true) {
    if (!this.isAgentDevice() && source !== 'agent') return;
    try {
      const dir = await this.ensureAgentDir();
      const path = `${dir}/log.md`;
      const a = this.app.vault.adapter;
      const stamp = obsidian.moment ? obsidian.moment().format('YYYY-MM-DD HH:mm') : new Date().toISOString().slice(0, 16).replace('T', ' ');
      const line = `- ${stamp} · ${source} · ${text} ${ok ? '✓' : '✗'}\n`;
      if (await a.exists(path)) await a.append(path, line);
      else await a.write(path, `# Docket activity log\n\nNewest at the bottom. Written by Docket; safe to read, don't edit.\n\n${line}`);
    } catch (_) { /* logging never blocks an action */ }
  }

  /** Finds a task by id, or by its exact name (case-insensitive) when the name is unique. */
  findTask(ref) {
    if (!ref) throw new Error('no task given (use id or name)');
    const all = allTasks(this.app, this.settings.rootFolder);
    const s = String(ref).trim();
    const byId = all.find((e) => e.node.id === s);
    if (byId) return byId;
    const named = all.filter((e) => e.node.name.toLowerCase() === s.toLowerCase());
    const open = named.filter((e) => !e.archived);
    if (open.length === 1) return open[0];
    if (named.length === 1) return named[0];
    if (!named.length) throw new Error(`no task “${s}”`);
    throw new Error(`${named.length} tasks are called “${s}”: use the id`);
  }

  listPathFor(name) {
    const f = this.listFolders().find((x) => x.name.toLowerCase() === String(name).trim().toLowerCase());
    if (!f) throw new Error(`no list “${name}”`);
    return f.path;
  }

  /**
   * Runs one action. `a` = { action, id | name, ... }. Actions:
   * add (name, date, time, list, parent, tags, notes) · complete · cancel · restore · delete ·
   * schedule (date) · migrate · move (to: inbox | <list> | <day> | task:<id>) · rename (to) · accept · open (mode)
   * `source` is "agent", "link" or "user"; agents are held to the access setting.
   */
  async runAction(a, source = 'agent') {
    const action = String(a.action || '').toLowerCase().trim();
    const LEVEL = { add: 1, accept: 2, complete: 2, cancel: 2, restore: 2, schedule: 2, migrate: 2, move: 2, rename: 2, delete: 3, open: 0 };
    if (!(action in LEVEL)) throw new Error(`unknown action “${action}”`);
    const allowed = { add: 1, edit: 2, full: 3 }[this.settings.agentAccess] || 2;
    if (source === 'agent' && LEVEL[action] > allowed) throw new Error(`“${action}” isn't allowed for agents (access: ${this.settings.agentAccess})`);
    const root = normalizePath(this.settings.rootFolder);
    const label = (e) => `“${e.node.name}”${e.node.id ? ` (${e.node.id})` : ''}`;

    if (action === 'open') { await this.openApp(['capture', 'week', 'lists', 'tags', 'archive'].includes(a.mode) ? a.mode : a.mode === 'inbox' ? 'capture' : 'week'); return 'opened'; }

    if (action === 'add') {
      const name = a.name || a.text;
      if (!name) throw new Error('add needs a name');
      let folder = root;
      if (a.parent) folder = await this.taskFolder(this.findTask(a.parent).node);
      else if (a.list) folder = this.listPathFor(a.list);
      const date = a.date != null ? parseDay(a.date) : null;
      if (date === undefined) throw new Error(`can't read the date “${a.date}”`);
      const time = a.time ? normTime(a.time) : null;
      const tags = a.tags ? String(a.tags).split(/[,\s]+/).map((x) => x.replace(/^#/, '')).filter(Boolean) : [];
      const file = await this.createTask(folder, time ? `${time} ${name}` : name, date, true, {
        tags, notes: a.notes,
        source: source === 'agent' ? 'agent' : null,
        review: source === 'agent' && this.settings.agentReview,
      });
      if (!file) throw new Error(`couldn't add “${name}”`);
      const fm = (this.app.metadataCache.getFileCache(file) || {}).frontmatter || {};
      return `added “${file.basename}”${fm.id ? ` (${fm.id})` : ''}`;
    }

    const e = this.findTask(a.id || a.name || a.task);
    const n = e.node;
    switch (action) {
      case 'complete': if (e.archived) return `${label(e)} was already finished`; await this.archiveTask(n, 'done'); return `completed ${label(e)}`;
      case 'cancel': if (e.archived) return `${label(e)} was already finished`; await this.archiveTask(n, 'cancelled'); return `dropped ${label(e)}`;
      case 'restore': if (!e.archived) return `${label(e)} is open`; await this.restoreTask(n); return `restored ${label(e)}`;
      case 'delete': await this.deleteTask(n); return `deleted ${label(e)}`;
      case 'accept': await this.app.fileManager.processFrontMatter(n.file, (fm) => { delete fm.review; }); return `accepted ${label(e)}`;
      case 'schedule': {
        const d = parseDay(a.date);
        if (d === undefined) throw new Error(`can't read the date “${a.date}”`);
        await this.setDate(n.file, d);
        return d ? `scheduled ${label(e)} for ${d}` : `unscheduled ${label(e)}`;
      }
      case 'migrate': { const d = addDays(todayStr(), 1); await this.setDate(n.file, d); return `migrated ${label(e)} to ${d}`; }
      case 'rename': {
        const name = sanitizeName(a.to || a.newName || '');
        if (!name) throw new Error('rename needs a new name (to)');
        await this.renameTask(n, name);
        return `renamed ${label(e)} to “${name}”`;
      }
      case 'move': {
        const to = String(a.to || '').trim();
        if (!to) throw new Error('move needs a target (to)');
        if (/^inbox$/i.test(to)) { await this.dropOnInbox(n); return `moved ${label(e)} to the Inbox`; }
        if (/^task:/i.test(to)) { const p = this.findTask(to.slice(5)); await this.dropOnTask(n, p.node); return `moved ${label(e)} under “${p.node.name}”`; }
        const d = parseDay(to);
        if (d) { await this.dropOnDay(n, d); return `moved ${label(e)} to ${d}`; }
        await this.dropOnList(n, this.listPathFor(to));
        return `moved ${label(e)} to ${to}`;
      }
    }
    throw new Error(`unknown action “${action}”`);
  }

  /** runAction with logging and a notice for people. */
  async perform(a, source) {
    try {
      const msg = await this.runAction(a, source);
      await this.logAction(source, msg, true);
      if (source !== 'agent') new Notice(`Docket: ${msg}`);
      return { ok: true, msg };
    } catch (err) {
      await this.logAction(source, `${a.action || '?'} ${a.id || a.name || ''}: ${err.message}`, false);
      new Notice(`Docket: ${err.message}`);
      return { ok: false, msg: err.message };
    }
  }

  async renameTask(node, name) {
    const parent = (node.folder ? node.folder.parent : node.file.parent).path;
    const base = this.uniqueBase(parent, name);
    if (node.folder) {
      await this.app.fileManager.renameFile(node.folder, normalizePath(`${parent}/${base}`));
      await this.app.fileManager.renameFile(node.file, normalizePath(`${parent}/${base}/${base}.md`));
    } else {
      await this.app.fileManager.renameFile(node.file, normalizePath(`${parent}/${base}.md`));
    }
  }

  /**
   * The queue: one action per line in .docket/queue.md, e.g.
   *   add: Call the dentist #health | date: tomorrow
   *   complete: k3f9a2xq
   *   move: Dune | to: Movies
   * Lines run in order and leave the file; results go to the log.
   */
  parseQueueLine(line) {
    const parts = line.split('|').map((p) => p.trim()).filter(Boolean);
    const first = parts.shift();
    const m = first.match(/^([a-z]+)\s*:\s*(.*)$/i);
    if (!m) throw new Error(`can't read “${line}”`);
    const a = { action: m[1].toLowerCase() };
    if (m[2]) {
      if (a.action === 'add') a.name = m[2];
      else if (a.action === 'open') a.mode = m[2];
      else a.id = m[2];
    }
    for (const p of parts) {
      const kv = p.match(/^([a-z]+)\s*:\s*(.*)$/i);
      if (kv) a[kv[1].toLowerCase()] = kv[2];
    }
    return a;
  }

  async runQueue() {
    if (this.queueBusy || !this.isAgentDevice()) return;
    this.queueBusy = true;
    try {
      const a = this.app.vault.adapter;
      const dir = await this.ensureAgentDir();
      const path = `${dir}/queue.md`;
      const HEADER = '# Docket queue\n\nOne action per line; Docket runs them in order, removes them, and writes the results to log.md.\nSee ../AGENTS.md for the actions. Example: `add: Call the dentist #health | date: tomorrow`\n\n';
      if (!(await a.exists(path))) { await a.write(path, HEADER); return; }
      const raw = await a.read(path);
      const lines = raw.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('<!--') && !/^one action per line|^see \.\.\/agents/i.test(l));
      const todo = lines; // anything that isn't the header is an action; unreadable ones are logged ✗
      if (!todo.length) return;
      await a.write(path, HEADER); // take them off first, so another pass can't run them twice
      for (const l of todo) {
        let act;
        try { act = this.parseQueueLine(l.replace(/^[-*]\s+/, '')); } catch (err) { await this.logAction('agent', `queue: ${err.message}`, false); continue; }
        await this.perform(act, 'agent');
      }
      this.scheduleSnapshot();
    } catch (err) {
      console.error('Docket: queue', err);
    } finally {
      this.queueBusy = false;
    }
  }

  /** .docket/state.json: every task in one file, for agents to read instead of walking the notes. */
  scheduleSnapshot() {
    if (!this.isAgentDevice()) return;
    window.clearTimeout(this.snapTimer);
    this.snapTimer = window.setTimeout(() => this.writeSnapshot(), 2500);
  }

  async writeSnapshot() {
    try {
      const root = normalizePath(this.settings.rootFolder);
      const all = allTasks(this.app, root);
      const byPath = new Map(all.map((e) => [e.node.folder ? e.node.folder.path : null, e.node]).filter(([k]) => k));
      const tasks = all.map((e) => {
        const n = e.node;
        const container = (n.folder ? n.folder.parent : n.file.parent).path;
        const parent = byPath.get(container);
        return {
          id: n.id, name: n.name, path: n.file.path,
          status: n.cancelled ? 'cancelled' : n.done ? 'done' : 'open',
          archived: e.archived, archivedOn: n.archived || null, archivedFrom: n.from || null,
          date: n.date, time: n.time, list: n.list || null,
          tags: n.tags.map((g) => g.label), parent: parent ? parent.id : null,
          hasNotes: n.hasNotes, source: n.source, review: n.review,
          created: n.created ? new Date(n.created).toISOString() : null,
        };
      });
      const state = {
        docket: this.manifest.version,
        generated: new Date().toISOString(),
        today: todayStr(),
        root,
        lists: this.listFolders().map((f) => ({ name: f.name, path: f.path })),
        tags: tagIndex(all).list.map((m) => ({ tag: m.label, count: m.count, open: m.open })),
        tasks,
      };
      const dir = await this.ensureAgentDir();
      await this.app.vault.adapter.write(`${dir}/state.json`, JSON.stringify(state, null, 2));
    } catch (err) {
      console.error('Docket: snapshot', err);
    }
  }

  /** Gives every task an id (once, on the agent device). */
  async assignIds() {
    const all = allTasks(this.app, this.settings.rootFolder).filter((e) => !e.node.id);
    for (const e of all) {
      try { await this.app.fileManager.processFrontMatter(e.node.file, (fm) => { if (!fm.id) fm.id = newId(); }); } catch (_) { /* skip */ }
    }
    if (all.length) await this.logAction('docket', `gave ids to ${all.length} task${all.length === 1 ? '' : 's'}`);
  }

  /** Writes AGENTS.md when it's missing or from another Docket version. */
  async writeAgentsFile(force) {
    const path = normalizePath(`${this.settings.rootFolder}/${AGENTS_FILE}`);
    const a = this.app.vault.adapter;
    const marker = `<!-- docket ${this.manifest.version} -->`;
    if (!force && (await a.exists(path)) && (await a.read(path)).includes(marker)) return;
    await a.write(path, agentsDoc(this.settings, this.manifest.version) + `\n${marker}\n`);
  }

  startAgentJobs() {
    if (!this.isAgentDevice() || this.agentJobs) return;
    this.agentJobs = true;
    this.app.workspace.onLayoutReady(async () => {
      await this.ensureAgentDir();
      await this.writeAgentsFile();
      window.setTimeout(() => this.assignIds().then(() => this.writeSnapshot()), 12000);
      await this.runQueue();
      this.registerInterval(window.setInterval(() => this.runQueue(), 4000));
    });
  }

  /* ----- drag and drop ----- */

  /** The folder a task sits in (its own folder's parent when it has sub-tasks). */
  containerOf(node) { return (node.folder ? node.folder.parent : node.file.parent).path; }

  /** True when the task sits directly in the planner folder or in a list (not under another task). */
  isTopLevel(node) {
    const c = this.containerOf(node);
    const root = normalizePath(this.settings.rootFolder);
    return c === root || c.split('/').slice(0, -1).join('/') === this.listsPath();
  }

  /** Into a list (or out of a parent task into it). Keeps its date. */
  async dropOnList(node, listPath) {
    if (this.containerOf(node) !== listPath) await this.moveTask(node, listPath);
  }

  /** Onto a day: sets the date; a sub-task dragged out of its parent comes up to the planner folder. */
  async dropOnDay(node, date) {
    if (!this.isTopLevel(node)) await this.moveTask(node, normalizePath(this.settings.rootFolder));
    if (node.date !== date) await this.setDate(node.file, date);
  }

  /** Into the Inbox: the planner folder, undated, out of any list or parent task. */
  async dropOnInbox(node) {
    const root = normalizePath(this.settings.rootFolder);
    if (this.containerOf(node) !== root) await this.moveTask(node, root);
    if (node.date) await this.app.fileManager.processFrontMatter(node.file, (fm) => { fm.date = null; });
  }

  /** Under another task, as its sub-task. */
  async dropOnTask(node, target) {
    if (node.file.path === target.file.path) return;
    if (node.folder && target.file.path.startsWith(`${node.folder.path}/`)) return; // not into its own sub-task
    const dest = await this.taskFolder(target);
    if (dest && this.containerOf(node) !== dest) await this.moveTask(node, dest);
  }

  async setDone(file, done) {
    await this.app.fileManager.processFrontMatter(file, (fm) => { fm.done = !!done; });
  }

  listsPath() {
    return normalizePath(`${this.settings.rootFolder}/${LISTS_DIR}`);
  }

  /** Folders under Planner/Lists, by name. */
  listFolders() {
    const dir = this.app.vault.getAbstractFileByPath(this.listsPath());
    if (!(dir instanceof TFolder)) return [];
    return dir.children.filter((c) => c instanceof TFolder).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Creates the starter lists once; deleting them later doesn't bring them back. */
  async seedLists() {
    if (this.settings.listsSeeded) return;
    this.settings.listsSeeded = true;
    await this.saveSettings();
    if (this.listFolders().length) return;
    for (const name of ['Books', 'Movies']) await this.ensureFolder(`${this.listsPath()}/${name}`);
  }

  async createList(rawName) {
    const name = sanitizeName(rawName);
    if (!name) return;
    const path = normalizePath(`${this.listsPath()}/${name}`);
    if (this.app.vault.getAbstractFileByPath(path)) { new Notice(`A list called “${name}” already exists.`); return; }
    await this.ensureFolder(this.listsPath());
    await this.app.vault.createFolder(path);
    this.refreshViews(true);
  }

  async renameList(folder, rawName) {
    const name = sanitizeName(rawName);
    if (!name || name === folder.name) return;
    const path = normalizePath(`${this.listsPath()}/${name}`);
    if (this.app.vault.getAbstractFileByPath(path)) { new Notice(`A list called “${name}” already exists.`); return; }
    await this.app.fileManager.renameFile(folder, path);
    this.refreshViews(true);
  }

  confirmDeleteList(folder) {
    const n = collect(this.app, folder, true).reduce((a, node) => a + 1 + this.countTasks(node), 0);
    new ConfirmModal(this.app, {
      title: 'Delete list?',
      message: n
        ? `“${folder.name}” and its ${n} task${n === 1 ? '' : 's'} will be moved to the trash.`
        : `The list “${folder.name}” will be moved to the trash.`,
      confirm: 'Delete',
      onConfirm: async () => {
        try {
          if (this.app.fileManager.trashFile) await this.app.fileManager.trashFile(folder);
          else await this.app.vault.trash(folder, true);
        } catch (e) { new Notice(`Couldn't delete “${folder.name}”: ${e.message}`); }
        this.refreshViews(true);
      },
    }).open();
  }

  archivePath() { return archivePathOf(normalizePath(this.settings.rootFolder)); }

  /**
   * Fetches the newest release from GitHub and reloads Docket with it. The files go into this
   * plugin's own folder, the same ones BRAT writes.
   */
  async updateDocket() {
    const repo = 'Bourscheid/docket';
    const note = new Notice('Docket: checking for updates…', 0);
    try {
      const rel = await obsidian.requestUrl({ url: `https://api.github.com/repos/${repo}/releases/latest`, headers: { Accept: 'application/vnd.github+json' } });
      const latest = String(rel.json.tag_name || '').replace(/^v/, '');
      const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
      if (!latest || !newer(latest, this.manifest.version)) { note.setMessage(`Docket ${this.manifest.version} is up to date.`); window.setTimeout(() => note.hide(), 3000); return; }
      const dir = this.manifest.dir || `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
      for (const name of ['main.js', 'manifest.json', 'styles.css']) {
        const asset = (rel.json.assets || []).find((a) => a.name === name);
        if (!asset) { if (name === 'styles.css') continue; throw new Error(`release has no ${name}`); }
        const res = await obsidian.requestUrl({ url: asset.browser_download_url });
        await this.app.vault.adapter.write(`${dir}/${name}`, res.text);
      }
      note.setMessage(`Docket updated to ${latest}. Reloading…`);
      const id = this.manifest.id;
      const plugins = this.app.plugins;
      window.setTimeout(async () => {
        note.hide();
        await plugins.disablePlugin(id);
        await plugins.enablePlugin(id);
      }, 600);
    } catch (e) {
      note.setMessage(`Docket couldn't update: ${e.message}`);
      window.setTimeout(() => note.hide(), 5000);
    }
  }

  /** Moves a task (its folder, when it has sub-tasks) into `dest`, keeping the note named after its folder. */
  async moveTask(node, dest) {
    await this.ensureFolder(dest);
    const target = node.folder || node.file;
    const name = node.folder ? node.folder.name : node.file.basename;
    const base = this.uniqueBase(dest, name);
    if (node.folder) {
      await this.app.fileManager.renameFile(node.folder, normalizePath(`${dest}/${base}`));
      if (base !== name) await this.app.fileManager.renameFile(node.file, normalizePath(`${dest}/${base}/${base}.md`));
    } else {
      await this.app.fileManager.renameFile(target, normalizePath(`${dest}/${base}.md`));
    }
  }

  /** Done, won't do and delete: marks the task and moves it to the archive at once. */
  async archiveTask(node, how, day) {
    this.moving = this.moving || new Set();
    if (this.moving.has(node.file.path)) return;
    this.moving.add(node.file.path);
    const from = (node.folder ? node.folder.parent : node.file.parent).path;
    try {
      await this.app.fileManager.processFrontMatter(node.file, (fm) => {
        if (how === 'done') fm.done = true;
        if (how === 'cancelled') fm.cancelled = true;
        fm.archived = day || todayStr();
        fm.archivedFrom = from;
      });
      await this.moveTask(node, this.archivePath());
    } catch (e) {
      new Notice(`Couldn't archive “${node.name}”: ${e.message}`);
    } finally {
      this.moving.delete(node.file.path);
    }
  }

  /** Back where it came from, not done. */
  async restoreTask(node) {
    const dest = node.from || normalizePath(this.settings.rootFolder);
    try {
      await this.app.fileManager.processFrontMatter(node.file, (fm) => {
        fm.done = false;
        delete fm.cancelled;
        delete fm.archived;
        delete fm.archivedFrom;
      });
      await this.moveTask(node, dest);
    } catch (e) {
      new Notice(`Couldn't restore “${node.name}”: ${e.message}`);
    }
  }

  /**
   * Finished tasks that aren't archived yet (marked in the editor, or from before the archive):
   * moved there on startup. Notes changed in the last two minutes are left for the next start,
   * in case another device is still syncing them.
   */
  async sweepFinished() {
    const root = normalizePath(this.settings.rootFolder);
    const rootFolder = this.app.vault.getAbstractFileByPath(root);
    if (!(rootFolder instanceof TFolder)) return;
    const tree = collect(this.app, rootFolder, true, this.archivePath());
    const finished = pick(tree, (n) => (n.done || n.cancelled) && !n.archived, null, []);
    const now = Date.now();
    for (const { node } of finished) {
      const mtime = (node.file.stat && node.file.stat.mtime) || 0;
      if (now - mtime < 120000) continue;
      const day = node.date || (mtime && obsidian.moment ? obsidian.moment(mtime).format('YYYY-MM-DD') : todayStr());
      await this.archiveTask(node, null, day);
    }
  }

  async setCancelled(file, cancelled) {
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (cancelled) fm.cancelled = true; else delete fm.cancelled;
    });
  }

  countTasks(node) {
    return node.children.reduce((n, c) => n + 1 + this.countTasks(c), 0);
  }

  confirmDelete(node) {
    const subs = this.countTasks(node);
    const message = subs
      ? `“${node.name}” and its ${subs} sub-task${subs === 1 ? '' : 's'} will be deleted for good (moved to the trash).`
      : `“${node.name}” will be deleted for good (moved to the trash).`;
    new ConfirmModal(this.app, {
      title: 'Delete task?', message, confirm: 'Delete', onConfirm: () => this.deleteTask(node),
    }).open();
  }

  async deleteTask(node) {
    const target = node.folder || node.file;
    try {
      if (this.app.fileManager.trashFile) await this.app.fileManager.trashFile(target);
      else await this.app.vault.trash(target, true);
    } catch (e) {
      new Notice(`Couldn't delete “${node.name}”: ${e.message}`);
    }
  }

  /** Moving a task to a later day records the day it left in `migrated` (bujo ">"). */
  async setDate(file, date) {
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const old = normDate(fm.date);
      let migrated = normDates(fm.migrated);
      if (date && old && date > old && !migrated.includes(old)) migrated.push(old);
      if (date) migrated = migrated.filter((d) => d !== date);
      if (migrated.length) fm.migrated = migrated; else delete fm.migrated;
      fm.date = date || null;
    });
  }


}

module.exports = DocketPlugin;
module.exports._logic = {
  normTime, splitTime, byTime, daysAgo, parseTitledNote, normDate, isDone, sanitizeName, buildTree, selectForDay, selectForDate, selectUnscheduled, todayStr, addDays,
  archiveNodes, attachArchived, archiveGroup, stillShown, parseDay, newId,
};
