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
 * Views
 *  - Today:   tasks dated today, sub-tasks nested. If nothing is dated today,
 *             shows unfinished tasks from earlier days instead.
 *  - Capture: fast entry of unscheduled tasks + the list of unscheduled ones.
 *
 * Plain JavaScript, Obsidian API only (no Node/Electron), so it runs on iPhone/iPad.
 */

const obsidian = require('obsidian');
const {
  Plugin, ItemView, PluginSettingTab, Setting, Modal, TFile, TFolder, Notice,
  normalizePath, setIcon,
} = obsidian;

const VIEW_DAY = 'md-planner-day';
const VIEW_CAPTURE = 'md-planner-capture';
const DEFAULT_SETTINGS = { rootFolder: 'Planner' };

/* ---------- pure helpers (no Obsidian UI) ---------- */

function pad(n) { return String(n).padStart(2, '0'); }

function todayStr(now) {
  const d = now || new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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

function selectForDay(tree, day) {
  const scheduled = pick(tree, (n) => n.date === day, null, []);
  if (scheduled.length) return { mode: 'today', items: scheduled };
  const overdue = pick(tree, (n) => !n.done && !!n.date && n.date < day, null, []);
  return { mode: 'overdue', items: overdue };
}

function selectUnscheduled(tree) {
  // Undated, unfinished tasks. Anything dated or done is pruned with its subtree,
  // so sub-tasks of scheduled tasks don't leak into Capture.
  return pick(tree, (n) => !n.date && !n.done, (n) => !!n.date || n.done, []);
}

/* ---------- modal for naming a sub-task ---------- */

class NameModal extends Modal {
  constructor(app, title, onSubmit) {
    super(app);
    this.titleText = title;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass('mdp-modal');
    contentEl.createEl('h3', { text: this.titleText });
    const input = contentEl.createEl('input', { type: 'text', cls: 'mdp-input' });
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

/* ---------- views ---------- */

class BasePlannerView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }

  renderRow(container, item, depth) {
    const { node, trail } = item;
    const plugin = this.plugin;
    const wrap = container.createDiv({ cls: 'mdp-item' });
    const row = wrap.createDiv({ cls: 'mdp-row' });
    row.style.paddingLeft = `${depth * 20}px`;

    const key = node.file.path;
    const hasKids = node.children.length > 0;
    const collapsed = plugin.collapsed.has(key);

    const toggle = row.createDiv({ cls: 'mdp-toggle' });
    if (hasKids) {
      setIcon(toggle, collapsed ? 'chevron-right' : 'chevron-down');
      toggle.onclick = () => {
        if (collapsed) plugin.collapsed.delete(key); else plugin.collapsed.add(key);
        this.renderList();
      };
    }

    const cb = row.createEl('input', { type: 'checkbox', cls: 'mdp-check' });
    cb.checked = node.done;
    cb.onchange = () => plugin.setDone(node.file, cb.checked);

    const main = row.createDiv({ cls: 'mdp-main' });
    if (trail && trail.length) main.createDiv({ cls: 'mdp-trail', text: trail.join(' › ') });
    const title = main.createDiv({ cls: 'mdp-title', text: node.name });
    if (node.done) title.addClass('is-done');
    title.onclick = () => this.app.workspace.getLeaf('tab').openFile(node.file);

    const date = row.createEl('input', { type: 'date', cls: 'mdp-date' });
    date.value = node.date || '';
    if (!node.date) date.addClass('is-empty');
    date.onchange = () => plugin.setDate(node.file, date.value || null);

    const add = row.createEl('button', { cls: 'mdp-add clickable-icon' });
    add.setAttr('aria-label', 'Add sub-task');
    setIcon(add, 'plus');
    add.onclick = () => new NameModal(this.app, `Sub-task of “${node.name}”`,
      (name) => plugin.addSubtask(node, name)).open();

    if (hasKids && !collapsed) {
      for (const child of node.children) this.renderRow(wrap, { node: child, trail: [] }, depth + 1);
    }
  }

  async onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass('mdp-view');
    this.buildHeader(this.contentEl);
    this.listEl = this.contentEl.createDiv({ cls: 'mdp-list' });
    this.renderList();
  }

  async onClose() { this.contentEl.empty(); }
}

class DayView extends BasePlannerView {
  getViewType() { return VIEW_DAY; }
  getDisplayText() { return 'Today'; }
  getIcon() { return 'calendar-check'; }

  buildHeader(el) {
    this.titleEl = el.createEl('h2', { cls: 'mdp-h' });
  }

  renderList() {
    if (!this.listEl) return;
    const day = todayStr();
    const m = obsidian.moment ? obsidian.moment() : null;
    this.titleEl.setText(m ? m.format('dddd, D MMMM') : day);
    this.lastDay = day;

    this.listEl.empty();
    const tree = buildTree(this.app, this.plugin.settings.rootFolder);
    const { mode, items } = selectForDay(tree, day);

    if (mode === 'overdue') {
      this.listEl.createDiv({
        cls: 'mdp-note',
        text: items.length ? 'Nothing scheduled today. Unfinished from earlier:' : 'Nothing for today.',
      });
    }
    for (const item of items) this.renderRow(this.listEl, item, 0);
  }
}

class CaptureView extends BasePlannerView {
  getViewType() { return VIEW_CAPTURE; }
  getDisplayText() { return 'Capture'; }
  getIcon() { return 'inbox'; }

  buildHeader(el) {
    el.createEl('h2', { cls: 'mdp-h', text: 'Capture' });
    const bar = el.createDiv({ cls: 'mdp-capture' });
    const input = bar.createEl('input', { type: 'text', cls: 'mdp-input' });
    input.placeholder = 'New task…';
    const btn = bar.createEl('button', { text: 'Add', cls: 'mod-cta' });
    const submit = async () => {
      const v = input.value;
      if (!sanitizeName(v)) return;
      input.value = '';
      input.focus();
      await this.plugin.createTopTask(v);
    };
    btn.onclick = submit;
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    this.inputEl = input;
    el.createDiv({ cls: 'mdp-section', text: 'Unscheduled' });
  }

  renderList() {
    if (!this.listEl) return;
    this.listEl.empty();
    const tree = buildTree(this.app, this.plugin.settings.rootFolder);
    const items = selectUnscheduled(tree);
    if (!items.length) this.listEl.createDiv({ cls: 'mdp-note', text: 'No unscheduled tasks.' });
    for (const item of items) this.renderRow(this.listEl, item, 0);
  }
}

/* ---------- settings ---------- */

class PlannerSettingTab extends PluginSettingTab {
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
          this.plugin.refreshViews();
        }));
  }
}

/* ---------- plugin ---------- */

class MdPlannerPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this.collapsed = new Set();
    this.refreshTimer = null;

    this.registerView(VIEW_DAY, (leaf) => new DayView(leaf, this));
    this.registerView(VIEW_CAPTURE, (leaf) => new CaptureView(leaf, this));

    this.addRibbonIcon('calendar-check', 'Docket: Today', () => this.activate(VIEW_DAY));
    this.addRibbonIcon('inbox', 'Docket: Capture', () => this.activate(VIEW_CAPTURE));
    this.addCommand({ id: 'open-today', name: 'Open Today', callback: () => this.activate(VIEW_DAY) });
    this.addCommand({ id: 'open-capture', name: 'Open Capture', callback: () => this.activate(VIEW_CAPTURE) });

    this.addSettingTab(new PlannerSettingTab(this.app, this));

    const r = () => this.refreshViews();
    this.registerEvent(this.app.vault.on('create', r));
    this.registerEvent(this.app.vault.on('delete', r));
    this.registerEvent(this.app.vault.on('rename', r));
    this.registerEvent(this.app.metadataCache.on('changed', r));
    // Roll the Today view over after midnight / when the app comes back.
    this.registerInterval(window.setInterval(() => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_DAY)) {
        if (leaf.view && leaf.view.lastDay !== todayStr()) leaf.view.renderList();
      }
    }, 60 * 1000));
  }

  async saveSettings() { await this.saveData(this.settings); }

  async activate(type) {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(type)[0];
    if (!leaf) {
      leaf = workspace.getLeaf('tab');
      await leaf.setViewState({ type, active: true });
    }
    workspace.revealLeaf(leaf);
  }

  refreshViews() {
    window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      for (const type of [VIEW_DAY, VIEW_CAPTURE]) {
        for (const leaf of this.app.workspace.getLeavesOfType(type)) {
          if (leaf.view && leaf.view.renderList) leaf.view.renderList();
        }
      }
    }, 150);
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

  async createTask(folderPath, rawName) {
    const name = sanitizeName(rawName);
    if (!name) return null;
    const folder = await this.ensureFolder(folderPath);
    const base = this.uniqueBase(folder, name);
    const path = normalizePath(`${folder}/${base}.md`);
    try {
      return await this.app.vault.create(path, '---\ndate:\ndone: false\n---\n');
    } catch (e) {
      new Notice(`Couldn't create “${base}”: ${e.message}`);
      return null;
    }
  }

  createTopTask(rawName) {
    return this.createTask(this.settings.rootFolder, rawName);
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
    this.collapsed.delete(normalizePath(`${folderPath}/${node.name}.md`));
    await this.createTask(folderPath, rawName);
  }

  async setDone(file, done) {
    await this.app.fileManager.processFrontMatter(file, (fm) => { fm.done = !!done; });
  }

  async setDate(file, date) {
    await this.app.fileManager.processFrontMatter(file, (fm) => { fm.date = date || null; });
  }
}

module.exports = MdPlannerPlugin;
module.exports._logic = { normDate, isDone, sanitizeName, buildTree, selectForDay, selectUnscheduled, todayStr };
