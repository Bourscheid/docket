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
const FOCUS_CLASS = 'docket-focus';
const EDITING_CLASS = 'docket-editing';
const DEFAULT_SETTINGS = { rootFolder: 'Planner', daysAhead: 6, theme: 'mono' };

/** Themes: ids match the `docket-theme-<id>` blocks in styles.css. */
const THEMES = [
  { id: 'mono', label: 'Mono' },
  { id: 'peach', label: 'Peach' },
  { id: 'sand', label: 'Sand' },
  { id: 'sage', label: 'Sage' },
  { id: 'blue', label: 'Dusty Blue' },
  { id: 'blush', label: 'Blush' },
  { id: 'white', label: 'Paper White' },
  { id: 'taupe', label: 'Taupe' },
  { id: 'cream', label: 'Cream' },
];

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

function sanitizeName(name) {
  return String(name || '')
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Build the task tree from a folder. */
function collect(app, folder, isRoot) {
  const out = [];
  for (const child of folder.children) {
    if (child instanceof TFile) {
      if (child.extension !== 'md') continue;
      if (!isRoot && child.basename === folder.name) continue; // the folder's own note
      out.push(makeNode(app, child, null, []));
    } else if (child instanceof TFolder) {
      const note = child.children.find(
        (c) => c instanceof TFile && c.extension === 'md' && c.basename === child.name,
      );
      const kids = collect(app, child, false);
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
    // Anything in the note besides its frontmatter counts as notes.
    hasNotes: !!(cache && cache.sections && cache.sections.some((s) => s.type !== 'yaml')),
  };
}

function buildTree(app, rootPath) {
  const root = app.vault.getAbstractFileByPath(normalizePath(rootPath));
  if (!(root instanceof TFolder)) return [];
  return collect(app, root, true);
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
  // Undated, unfinished tasks. Anything dated or done is pruned with its subtree,
  // so sub-tasks of scheduled tasks don't leak into Capture.
  return pick(tree, (n) => !n.date && !n.done && !n.cancelled, (n) => !!n.date || n.done || n.cancelled, []);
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
  constructor(app, title, onSubmit) {
    super(app);
    this.titleText = title;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass('docket-modal');
    contentEl.createEl('h3', { text: this.titleText });
    const input = contentEl.createEl('input', { type: 'text', cls: 'docket-modal-input' });
    input.placeholder = 'Task name';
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

class TimeModal extends Modal {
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
    const input = contentEl.createEl('input', { type: 'time', cls: 'docket-modal-input' });
    input.value = this.value || '09:00';
    const row = contentEl.createDiv({ cls: 'docket-modal-buttons' });
    const save = row.createEl('button', { text: 'Save', cls: 'mod-cta' });
    save.onclick = () => { const v = normTime(input.value); this.close(); if (v) this.onSubmit(v); };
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
      hit.onclick = onToggle;
    }
    return hit;
  },

  /** One task line: bujo mark, title (+ notes glyph), optional meta line, ··· menu.
   *  `age` tints the row: 'late-1' (due yesterday) or 'late-2' (older). */
  task(parent, node, { depth = 0, meta, age, ghost, onToggle, onOpen, onMenu }) {
    const row = parent.createDiv({ cls: 'dk-task' });
    if (ghost) row.addClass('is-migrated');
    else if (node.cancelled) row.addClass('is-cancelled');
    else if (node.done) row.addClass('is-done');
    if (age) row.addClass(`is-${age}`);
    row.style.paddingLeft = `calc(var(--dk-indent) * ${depth})`;
    ui.mark(row, node, onToggle, ghost);
    const main = row.createDiv({ cls: 'dk-task-main' });
    const title = main.createDiv({ cls: 'dk-task-title' });
    if (node.time && !ghost) title.createSpan({ cls: 'dk-time', text: node.time });
    title.createSpan({ text: node.name });
    if (node.hasNotes) title.createSpan({ cls: 'dk-notes', text: '≡', attr: { 'aria-label': 'Has notes' } });
    if (meta) main.createDiv({ cls: 'dk-meta', text: meta });
    main.onclick = onOpen;
    const more = row.createDiv({ cls: 'dk-more', text: '···' });
    more.setAttr('role', 'button');
    more.setAttr('aria-label', 'Task actions');
    more.onclick = onMenu;
    return row;
  },

  /** Task entry line. */
  addInput(parent, { placeholder, onSubmit }) {
    const input = parent.createEl('input', { type: 'text', cls: 'dk-add' });
    input.placeholder = placeholder;
    input.setAttr('enterkeyhint', 'done');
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

  /** Collapsible day line: "WED 23.12 ........ 2". Returns { row, count }. */
  dayRow(parent, { label, open, onToggle }) {
    const row = parent.createDiv({ cls: 'dk-day' });
    if (open) row.addClass('is-open');
    row.setAttr('role', 'button');
    row.setAttr('aria-expanded', String(!!open));
    row.createSpan({ cls: 'dk-day-label', text: label });
    const count = row.createSpan({ cls: 'dk-day-count' });
    row.onclick = onToggle;
    return { row, count };
  },

  /** Top bar: a fixed strip above the screen with icon buttons on the right. */
  topbar(parent, items, onSelect) {
    const bar = parent.createDiv({ cls: 'dk-topbar' });
    for (const it of items) {
      const b = bar.createDiv({ cls: 'dk-top-btn' });
      setIcon(b, it.icon);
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
      if (it.icon) setIcon(b, it.icon); else b.setText(it.label);
      b.setAttr('role', 'button');
      b.setAttr('aria-label', it.aria || it.label);
      b.onclick = () => onSelect(it.id);
      els[it.id] = b;
    }
    return els;
  },
};

/* ---------- the app view ---------- */

const TOOLS = [
  { id: 'capture', icon: 'inbox', aria: 'Inbox' },
  { id: 'week', icon: 'calendar-days', aria: 'Planner' },
];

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
    this.slots = null;
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return 'Docket'; }
  getIcon() { return 'calendar-days'; }

  getState() { return { mode: this.mode }; }

  async setState(state, result) {
    if (state && (state.mode === 'week' || state.mode === 'capture')) this.mode = state.mode;
    if (this.scrollEl) this.render();
    return super.setState(state, result);
  }

  async onOpen() {
    const c = this.contentEl;
    c.empty();
    c.addClass('docket-root');
    ui.topbar(c, [{ id: 'settings', icon: 'settings', aria: 'Settings' }], () => this.plugin.openSettings());
    this.scrollEl = c.createDiv({ cls: 'dk-screen' });
    this.toolEls = ui.toolbar(c, TOOLS, (id) => this.setMode(id));
    this.render();
  }

  async onClose() { this.contentEl.empty(); }

  setMode(mode) {
    this.plugin.dismissed = false;
    this.plugin.updateFocus();
    if (this.mode !== mode) {
      this.mode = mode;
      this.render();
      this.scrollEl.scrollTop = 0;
      this.app.workspace.requestSaveLayout();
    }
  }

  /** Full rebuild of the screen's structure (inputs included). */
  render() {
    if (!this.scrollEl) return;
    for (const [id, el] of Object.entries(this.toolEls)) el.toggleClass('is-active', id === this.mode);
    this.lastDay = todayStr();
    this.scrollEl.empty();
    this.slots = { days: [] };
    if (this.mode === 'capture') this.renderCapture();
    else this.renderWeek();
    this.refresh();
  }

  renderWeek() {
    const el = this.scrollEl;
    const today = this.lastDay;
    const s = this.slots;
    ui.header(el, { title: up(fmt(today, 'dddd')), sub: up(fmt(today, 'D MMMM')) });

    s.pending = ui.section(el, 'PENDING');
    s.today = ui.section(el, 'TODAY');
    ui.addInput(s.today.el, {
      placeholder: 'ADD TASK',
      onSubmit: (v) => this.plugin.createTask(this.plugin.settings.rootFolder, v, today, true),
    });

    const days = el.createDiv({ cls: 'dk-days' });
    const n = Math.max(0, Math.min(13, Number(this.plugin.settings.daysAhead) || 0));
    for (let i = 1; i <= n; i++) {
      const day = addDays(today, i);
      const open = this.expanded.has(day);
      const r = ui.dayRow(days, {
        label: `${up(fmt(day, 'ddd'))} ${fmt(day, 'DD.MM')}`,
        open,
        onToggle: () => {
          if (this.expanded.has(day)) this.expanded.delete(day); else this.expanded.add(day);
          this.render();
        },
      });
      const slot = { day, count: r.count, list: null };
      if (open) {
        const body = days.createDiv({ cls: 'dk-day-body' });
        slot.list = body.createDiv({ cls: 'dk-list' });
        ui.addInput(body, {
          placeholder: 'ADD TASK',
          onSubmit: (v) => this.plugin.createTask(this.plugin.settings.rootFolder, v, day, true),
        });
      }
      s.days.push(slot);
    }
  }

  renderCapture() {
    const el = this.scrollEl;
    const s = this.slots;
    ui.header(el, { title: 'INBOX' });
    ui.addInput(el, {
      placeholder: 'ADD TASK',
      onSubmit: (v) => this.plugin.createTask(this.plugin.settings.rootFolder, v, null, true),
    });
    s.capture = ui.section(el, null);
  }

  /** Refill lists only, so inputs keep focus while typing. */
  refresh() {
    const s = this.slots;
    if (!s) return;
    const tree = buildTree(this.app, this.plugin.settings.rootFolder);
    const today = this.lastDay;

    if (s.capture) {
      this.fill(s.capture.list, selectUnscheduled(tree), null);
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
      d.count.setText(items.length ? String(items.length) : '');
      if (d.list) this.fill(d.list, items, d.day, null, null, ghostsFor(d.day));
    }
  }

  /** Renders picked items (with their sub-tasks) into a list. */
  fill(list, items, ctxDay, metaFor, ageFor, ghosts) {
    list.empty();
    for (const { node, trail } of (ctxDay ? byTime(items) : items)) {
      const parts = [];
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
  }

  renderNode(list, node, depth, ctxDay, meta, age) {
    const plugin = this.plugin;
    const ownMeta = meta || (node.date && node.date !== ctxDay ? fmt(node.date, 'DD.MM') : '');
    ui.task(list, node, {
      depth,
      meta: ownMeta,
      age,
      onToggle: () => (node.cancelled ? plugin.setCancelled(node.file, false) : plugin.setDone(node.file, !node.done)),
      onOpen: () => plugin.openNote(node.file),
      onMenu: (evt) => this.showMenu(evt, node),
    });
    for (const child of node.children) this.renderNode(list, child, depth + 1, ctxDay, '');
  }

  showMenu(evt, node) {
    const plugin = this.plugin;
    const menu = new Menu();
    menu.addItem((i) => i.setTitle(node.date ? 'Change date…' : 'Schedule…').setIcon('calendar')
      .onClick(() => new DateModal(this.app, node.name, node.date,
        (v) => plugin.setDate(node.file, v)).open()));
    if (node.date) {
      menu.addItem((i) => i.setTitle('Unschedule').setIcon('calendar-x')
        .onClick(() => plugin.setDate(node.file, null)));
    }
    if (node.date && node.date < todayStr() && !node.done) {
      menu.addItem((i) => i.setTitle('Move to today').setIcon('calendar-check')
        .onClick(() => plugin.setDate(node.file, todayStr())));
    }
    if (!node.done && !node.cancelled) {
      const base = node.date && node.date > todayStr() ? node.date : todayStr();
      menu.addItem((i) => i.setTitle('Migrate to next day').setIcon('chevron-right')
        .onClick(() => plugin.setDate(node.file, addDays(base, 1))));
    }
    menu.addItem((i) => i.setTitle(node.time ? 'Change time…' : 'Set time…').setIcon('clock')
      .onClick(() => new TimeModal(this.app, node.name, node.time,
        (v) => plugin.setTime(node.file, v)).open()));
    if (node.time) {
      menu.addItem((i) => i.setTitle('Remove time').setIcon('clock')
        .onClick(() => plugin.setTime(node.file, null)));
    }
    menu.addItem((i) => i.setTitle('Add sub-task…').setIcon('plus')
      .onClick(() => new NameModal(this.app, `Sub-task of “${node.name}”`,
        (name) => plugin.addSubtask(node, name)).open()));
    menu.addItem((i) => i.setTitle('Open note').setIcon('file-text')
      .onClick(() => plugin.openNote(node.file)));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(node.cancelled ? 'Restore task' : 'Won’t do').setIcon(node.cancelled ? 'rotate-ccw' : 'ban')
      .onClick(() => plugin.setCancelled(node.file, !node.cancelled)));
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
      .setDesc('Paper colours for Docket. Each has a light and a dark version that follows Obsidian.')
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
      .setDesc('Bring back Obsidian’s tabs and menus. Opening Planner or Inbox returns to full screen.')
      .addButton((b) => b.setButtonText('Show').onClick(() => {
        this.plugin.exitFocus();
        if (this.app.setting && this.app.setting.close) this.app.setting.close();
      }));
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
    this.dismissed = false;

    this.applyTheme();
    this.registerView(VIEW_TYPE, (leaf) => new DocketView(leaf, this));

    this.addRibbonIcon('calendar-days', 'Open Docket', () => this.openApp('week'));
    this.addCommand({ id: 'open-week', name: 'Open Planner', callback: () => this.openApp('week') });
    this.addCommand({ id: 'open-capture', name: 'Open Inbox', callback: () => this.openApp('capture') });
    this.addCommand({ id: 'show-obsidian', name: 'Show Obsidian interface', callback: () => this.exitFocus() });

    this.addSettingTab(new DocketSettingTab(this.app, this));

    // Launch link for Home Screen shortcuts: obsidian://docket  or  obsidian://docket?mode=capture
    this.registerObsidianProtocolHandler('docket', (params) => {
      const mode = params && (params.mode === 'capture' || params.mode === 'inbox') ? 'capture' : 'week';
      const go = () => this.openApp(mode);
      if (this.app.workspace.layoutReady) go(); else this.app.workspace.onLayoutReady(go);
    });

    const r = () => this.refreshViews(false);
    this.registerEvent(this.app.vault.on('create', r));
    this.registerEvent(this.app.vault.on('delete', r));
    this.registerEvent(this.app.vault.on('rename', r));
    this.registerEvent(this.app.metadataCache.on('changed', r));
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.updateFocus()));
    this.registerEvent(this.app.workspace.on('layout-change', () => this.updateFocus()));
    this.app.workspace.onLayoutReady(() => {
      this.updateFocus();
      // Name captured notes once the vault is loaded, then whenever one arrives or changes
      // (iCloud often creates the file first and fills it a moment later).
      this.scanCaptured();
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

  applyTheme() {
    const body = document.body;
    for (const th of THEMES) body.removeClass(`docket-theme-${th.id}`);
    const id = THEMES.some((th) => th.id === this.settings.theme) ? this.settings.theme : 'mono';
    if (id !== 'mono') body.addClass(`docket-theme-${id}`);
  }

  onunload() {
    for (const th of THEMES) document.body.removeClass(`docket-theme-${th.id}`);
    document.body.removeClass(FOCUS_CLASS);
    document.body.removeClass(EDITING_CLASS);
    document.querySelectorAll('.docket-note-bar').forEach((el) => el.remove());
    document.querySelectorAll('.docket-note-leaf').forEach((el) => el.removeClass('docket-note-leaf'));
  }

  async saveSettings() { await this.saveData(this.settings); }

  async openApp(mode) {
    const { workspace } = this.app;
    this.dismissed = false;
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
    const on = (!!view || editing) && !this.dismissed;
    document.body.toggleClass(FOCUS_CLASS, on);
    document.body.toggleClass(EDITING_CLASS, on && editing);
    if (editing) this.decorateNoteLeaf(this.noteLeaf);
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
    const back = bar.createDiv({ cls: 'dk-note-back', text: '< DOCKET' });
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
    this.dismissed = false;
    if (leaf) {
      ws.revealLeaf(leaf);
      ws.setActiveLeaf(leaf, { focus: true });
    } else {
      await this.openApp('week');
    }
    this.updateFocus();
  }

  exitFocus() {
    this.dismissed = true;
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
    this.dismissed = false;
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
      const name = sanitizeName(parsed.title);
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

  async createTask(folderPath, rawName, date, parseTime) {
    let time = null;
    if (parseTime) ({ time, name: rawName } = splitTime(rawName));
    const name = sanitizeName(rawName);
    if (!name) return null;
    const folder = await this.ensureFolder(folderPath);
    const base = this.uniqueBase(folder, name);
    const path = normalizePath(`${folder}/${base}.md`);
    try {
      const timeLine = time ? `time: "${time}"\n` : '';
      return await this.app.vault.create(path, `---\ndate:${date ? ` ${date}` : ''}\n${timeLine}done: false\n---\n`);
    } catch (e) {
      new Notice(`Couldn't create “${base}”: ${e.message}`);
      return null;
    }
  }

  async addSubtask(node, rawName) {
    let folderPath;
    if (node.folder) {
      folderPath = node.folder.path;
    } else {
      // Turn "X.md" into "X/X.md" so it can hold sub-tasks.
      const file = node.file;
      folderPath = normalizePath(`${file.parent.path}/${file.basename}`);
      try {
        await this.ensureFolder(folderPath);
        await this.app.fileManager.renameFile(file, normalizePath(`${folderPath}/${file.name}`));
      } catch (e) {
        new Notice(`Couldn't convert “${file.basename}” into a folder: ${e.message}`);
        return;
      }
    }
    await this.createTask(folderPath, rawName, null);
  }

  async setDone(file, done) {
    await this.app.fileManager.processFrontMatter(file, (fm) => { fm.done = !!done; });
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
      ? `“${node.name}” and its ${subs} sub-task${subs === 1 ? '' : 's'} will be moved to the trash.`
      : `“${node.name}” will be moved to the trash.`;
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

  async setTime(file, time) {
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (time) fm.time = time; else delete fm.time;
    });
  }
}

module.exports = DocketPlugin;
module.exports._logic = {
  normTime, splitTime, byTime, daysAgo, parseTitledNote, normDate, isDone, sanitizeName, buildTree, selectForDay, selectForDate, selectUnscheduled, todayStr, addDays,
};
