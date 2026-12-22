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
const DEFAULT_SETTINGS = { rootFolder: 'Planner', daysAhead: 6 };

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
  const overdue = pick(tree, (n) => !n.done && !!n.date && n.date < day, null, []);
  return { mode: 'overdue', items: overdue };
}

function selectUnscheduled(tree) {
  // Undated, unfinished tasks. Anything dated or done is pruned with its subtree,
  // so sub-tasks of scheduled tasks don't leak into Capture.
  return pick(tree, (n) => !n.date && !n.done, (n) => !!n.date || n.done, []);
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

/* ---------- the app view ---------- */

const TOOLS = [
  { id: 'capture', icon: 'inbox', label: 'Capture' },
  { id: 'week', icon: 'calendar-days', label: 'Week' },
  { id: 'settings', icon: 'settings', label: 'Settings' },
  { id: 'exit', icon: 'log-out', label: 'Obsidian' },
];

class DocketView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.mode = 'week';
    this.expanded = new Set(); // days (other than today) the user opened
    this.lists = [];
    this.dateEls = [];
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
    this.scrollEl = c.createDiv({ cls: 'docket-scroll' });
    this.toolbarEl = c.createDiv({ cls: 'docket-toolbar' });
    this.buildToolbar();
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

  buildToolbar() {
    this.toolEls = {};
    for (const t of TOOLS) {
      const b = this.toolbarEl.createDiv({ cls: 'docket-tool' });
      b.setAttr('role', 'button');
      b.setAttr('aria-label', t.label);
      setIcon(b.createDiv({ cls: 'docket-tool-icon' }), t.icon);
      b.createDiv({ cls: 'docket-tool-label', text: t.label });
      b.onclick = () => {
        if (t.id === 'week' || t.id === 'capture') this.setMode(t.id);
        else if (t.id === 'settings') this.plugin.openSettings();
        else this.plugin.exitFocus();
      };
      this.toolEls[t.id] = b;
    }
  }

  /** Full rebuild: structure, inputs and lists. */
  render() {
    if (!this.scrollEl) return;
    for (const [id, el] of Object.entries(this.toolEls)) el.toggleClass('is-active', id === this.mode);
    this.lastDay = todayStr();
    this.scrollEl.empty();
    this.lists = [];
    this.dateEls = [];
    if (this.mode === 'capture') this.renderCapture();
    else this.renderWeek();
    this.refresh();
  }

  renderWeek() {
    const today = this.lastDay;
    const n = Math.max(0, Math.min(13, Number(this.plugin.settings.daysAhead) || 0));
    for (let i = 0; i <= n; i++) {
      const day = addDays(today, i);
      const isToday = i === 0;
      const open = isToday || this.expanded.has(day);
      const block = this.scrollEl.createDiv({ cls: 'docket-day' });
      if (open) block.addClass('is-open');
      if (isToday) block.addClass('is-today');

      const name = block.createDiv({ cls: 'docket-day-name', text: fmt(day, 'dddd') });
      if (!isToday) {
        name.setAttr('role', 'button');
        name.onclick = () => {
          if (this.expanded.has(day)) this.expanded.delete(day); else this.expanded.add(day);
          this.render();
        };
      }
      if (!open) continue;

      const date = block.createDiv({ cls: 'docket-day-date' });
      this.dateEls.push({ el: date, day, isToday });
      const list = block.createDiv({ cls: 'docket-list' });
      this.lists.push({ el: list, kind: isToday ? 'today' : 'date', day });
      this.addInput(block, (v) => this.plugin.createTask(this.plugin.settings.rootFolder, v, day));
    }
  }

  renderCapture() {
    const block = this.scrollEl.createDiv({ cls: 'docket-day is-open is-today' });
    block.createDiv({ cls: 'docket-day-name', text: 'Capture' });
    block.createDiv({ cls: 'docket-day-date', text: 'Unscheduled' });
    this.addInput(block, (v) => this.plugin.createTask(this.plugin.settings.rootFolder, v, null), true);
    const list = block.createDiv({ cls: 'docket-list' });
    this.lists.push({ el: list, kind: 'capture' });
  }

  addInput(parent, onAdd, top) {
    const input = parent.createEl('input', { type: 'text', cls: 'docket-add' });
    if (top) input.addClass('is-top');
    input.placeholder = 'Add a new task…';
    input.setAttr('enterkeyhint', 'done');
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const v = input.value;
      if (!sanitizeName(v)) return;
      input.value = '';
      onAdd(v);
    });
    return input;
  }

  /** Refill dates and task lists only, so inputs keep focus while typing. */
  refresh() {
    if (!this.scrollEl) return;
    for (const d of this.dateEls) {
      d.el.setText(d.isToday
        ? `${fmt(d.day, 'MMMM D, YYYY')} — ${obsidian.moment ? obsidian.moment().format('HH:mm') : ''}`
        : fmt(d.day, 'MMMM D, YYYY'));
    }
    if (!this.lists.length) return;
    const tree = buildTree(this.app, this.plugin.settings.rootFolder);
    for (const l of this.lists) {
      l.el.empty();
      let items;
      if (l.kind === 'capture') {
        items = selectUnscheduled(tree);
      } else if (l.kind === 'today') {
        const r = selectForDay(tree, l.day);
        items = r.items;
        if (r.mode === 'overdue' && items.length) {
          l.el.createDiv({ cls: 'docket-note', text: 'Unfinished from earlier' });
        }
      } else {
        items = selectForDate(tree, l.day);
      }
      for (const item of items) this.renderRow(l.el, item.node, 0, item.trail);
    }
  }

  renderRow(container, node, depth, trail) {
    const plugin = this.plugin;
    const row = container.createDiv({ cls: 'docket-row' });
    row.style.paddingLeft = `${depth * 28}px`;

    const check = row.createDiv({ cls: 'docket-check' });
    check.setAttr('role', 'checkbox');
    check.setAttr('aria-checked', String(node.done));
    if (node.done) { check.addClass('is-done'); setIcon(check, 'check'); }
    check.onclick = () => plugin.setDone(node.file, !node.done);

    const main = row.createDiv({ cls: 'docket-main' });
    if (trail && trail.length) main.createDiv({ cls: 'docket-trail', text: trail.join(' › ') });
    const title = main.createDiv({ cls: 'docket-title' });
    title.createSpan({ text: node.name });
    if (node.done) title.addClass('is-done');
    if (node.hasNotes) {
      const icon = title.createSpan({ cls: 'docket-notes-icon' });
      icon.setAttr('aria-label', 'Has notes');
      setIcon(icon, 'align-left');
    }
    main.onclick = () => plugin.openNote(node.file);

    const more = row.createDiv({ cls: 'docket-more' });
    more.setAttr('role', 'button');
    more.setAttr('aria-label', 'Task actions');
    setIcon(more, 'more-horizontal');
    more.onclick = (evt) => this.showMenu(evt, node);

    for (const child of node.children) this.renderRow(container, child, depth + 1, null);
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
    menu.addItem((i) => i.setTitle('Add sub-task…').setIcon('plus')
      .onClick(() => new NameModal(this.app, `Sub-task of “${node.name}”`,
        (name) => plugin.addSubtask(node, name)).open()));
    menu.addItem((i) => i.setTitle('Open note').setIcon('file-text')
      .onClick(() => plugin.openNote(node.file)));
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
      .setName('Days after today')
      .setDesc('How many upcoming days the Week screen lists below today (0–13).')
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

    this.registerView(VIEW_TYPE, (leaf) => new DocketView(leaf, this));

    this.addRibbonIcon('calendar-days', 'Open Docket', () => this.openApp('week'));
    this.addCommand({ id: 'open-week', name: 'Open Week', callback: () => this.openApp('week') });
    this.addCommand({ id: 'open-capture', name: 'Open Capture', callback: () => this.openApp('capture') });
    this.addCommand({ id: 'show-obsidian', name: 'Show Obsidian interface', callback: () => this.exitFocus() });

    this.addSettingTab(new DocketSettingTab(this.app, this));

    // Launch link for Home Screen shortcuts: obsidian://docket  or  obsidian://docket?mode=capture
    this.registerObsidianProtocolHandler('docket', (params) => {
      const mode = params && params.mode === 'capture' ? 'capture' : 'week';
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

  onunload() {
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
    const bar = createDiv({ cls: 'docket-note-bar' });
    el.prepend(bar);
    const back = bar.createDiv({ cls: 'docket-note-back' });
    back.setAttr('role', 'button');
    back.setAttr('aria-label', 'Back to Docket');
    setIcon(back.createSpan({ cls: 'docket-note-back-icon' }), 'chevron-left');
    back.createSpan({ text: 'Docket' });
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

  async createTask(folderPath, rawName, date) {
    const name = sanitizeName(rawName);
    if (!name) return null;
    const folder = await this.ensureFolder(folderPath);
    const base = this.uniqueBase(folder, name);
    const path = normalizePath(`${folder}/${base}.md`);
    try {
      return await this.app.vault.create(path, `---\ndate:${date ? ` ${date}` : ''}\ndone: false\n---\n`);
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

  async setDate(file, date) {
    await this.app.fileManager.processFrontMatter(file, (fm) => { fm.date = date || null; });
  }
}

module.exports = DocketPlugin;
module.exports._logic = {
  parseTitledNote, normDate, isDone, sanitizeName, buildTree, selectForDay, selectForDate, selectUnscheduled, todayStr, addDays,
};
