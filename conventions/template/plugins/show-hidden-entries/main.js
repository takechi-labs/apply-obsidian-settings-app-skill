'use strict';
// 「.」で始まるフォルダと、設定で指定した名前のファイルを、ファイル一覧に出す。
// 隠しフォルダの中のファイルは、Obsidian で開ける種類と、指定した名前だけを載せる。
// ディスクのファイルは変えない。外部と通信しない。
// Obsidian の非公開の処理（adapter の listRecursiveChild と reconcileFile）を包むので、
// アプリの更新で動かなくなることがある。そのときは何もせず、知らせだけを出す。
const { Plugin, PluginSettingTab, Setting, Notice, normalizePath } = require('obsidian');

// 一覧に出すファイルの名前。設定の画面で変えられる。
const DEFAULTS = { files: ['.env'] };
// 中身が多すぎて、出しても読めないフォルダ。名前だけを出し、中身は載せない。
const SKIP = [/(^|\/)\.git\/objects\//];
// 載せるもの（フォルダと対象のファイル）がこの数を超える隠しフォルダは、名前だけを出す。
const MAX_FILES = 8000;
const PARALLEL = 24;
// リンクの調べ直しを、まとめて行うまでの時間（ミリ秒）と、1回の件数。
const LINK_WAIT = 500;
const LINK_CHUNK = 400;
const NEEDED = ['listRecursiveChild', 'reconcileFile', 'reconcileFileInternal', 'reconcileDeletion', 'removeFile', 'getFullRealPath', 'trigger'];

// 「*」だけを、何にでも合う印として使う。大文字と小文字は区別しない。
const toRegExp = (name) => new RegExp('^' + name.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');

// 一覧の項目ごとに何度も呼ばれるので、「*.json」の形は、正規表現を使わずに拡張子で引く。
function toMatcher(names) {
  const exts = new Set();
  const rest = [];
  for (const n of names) {
    if (/^\*\.[^.*]+$/.test(n)) exts.add(n.slice(2).toLowerCase());
    else rest.push(toRegExp(n));
  }
  return (name) => exts.has(name.slice(name.lastIndexOf('.') + 1).toLowerCase()) && name.includes('.') || rest.some((re) => re.test(name));
}

const basename = (p) => p.slice(p.lastIndexOf('/') + 1);
const dirname = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const join = (a, b) => (a === '' || a === '/' ? b : a + '/' + b);

const pause = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

// 最初に「.」で始まる所までのパス。無ければ null。
function hiddenRoot(path) {
  const parts = path.split('/');
  const i = parts.findIndex((s) => s.startsWith('.'));
  return i === -1 ? null : parts.slice(0, i + 1).join('/');
}

module.exports = class ShowHiddenEntries extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.matches = toMatcher(this.settings.files);
    this.addSettingTab(new SettingsTab(this.app, this));
    const adapter = (this.adapter = this.app.vault.adapter);
    const missing = NEEDED.filter((k) => typeof adapter[k] !== 'function');
    // キャッシュに書かせない細工ができない版で動かすと、次の起動が固まるので、動かさない。
    if (typeof this.app.metadataCache.saveFileCache !== 'function') missing.push('saveFileCache');
    if (missing.length || !adapter.files || !adapter.fsPromises) {
      new Notice('Show Hidden Entries: この版の Obsidian では動きません');
      console.error('[show-hidden-entries] missing', missing);
      return;
    }
    this.active = true;
    this.linkNames = new Set();
    this.tooBig = new Map(); // 隠しフォルダ → 大きすぎるか（の Promise）
    this.stats = { done: false, ms: 0, tooBig: [] };
    this.patch();
    this.keepOutOfCache();
    this.batchLinks();
    this.app.workspace.onLayoutReady(() => { this.patchExplorer(); this.scan(); });
    this.registerEvent(this.app.workspace.on('layout-change', () => this.patchExplorer()));
  }

  onunload() {
    if (!this.active) return;
    this.active = false;
    delete this.adapter.listRecursiveChild;
    delete this.adapter.reconcileFile;
    delete this.app.metadataCache.updateRelatedLinks;
    if (this.restoreExplorer) { this.restoreExplorer(); this.refreshExplorer(); }
    if (this.linkTimer) window.clearTimeout(this.linkTimer);
    // 1つずつ索引から外すと数分かかるので、外さずに、読み込み直しを頼む。
    new Notice('Show Hidden Entries: 隠しファイルを消すには、Obsidian を開き直してください', 10000);
  }

  // 隠しファイルの記録を、次の起動まで残るキャッシュ（IndexedDB）に書かせない。
  // 起動時の照合はプラグインより先に走り、保管庫に無い記録を1件消すたびに全メモの
  // リンクを調べ直すので、数万件残ると、Obsidian が開かなくなる。
  // オフにしたあとも残りの処理が書くことがあるので、onunload では戻さない。
  keepOutOfCache() {
    const cache = this.app.metadataCache;
    if (cache.showHiddenEntriesGuard) return;
    const orig = cache.saveFileCache;
    cache.showHiddenEntriesGuard = true;
    cache.saveFileCache = function (path, entry) {
      if (!hiddenRoot(path)) return orig.call(this, path, entry);
      if (entry) this.fileCache[path] = entry;
      else delete this.fileCache[path];
    };
  }

  // ファイルが1つ増えるたびに、全メモのリンクを調べ直すので、まとめて行わせる。
  batchLinks() {
    const cache = this.app.metadataCache;
    if (typeof cache.updateRelatedLinks !== 'function') return;
    const orig = cache.updateRelatedLinks;
    cache.updateRelatedLinks = (names) => {
      for (const n of names) this.linkNames.add(n);
      this.flushLinksSoon();
    };
    this.flushLinks = async () => {
      if (this.stats.scanning) return;
      const names = [...this.linkNames];
      this.linkNames.clear();
      for (let i = 0; i < names.length; i += LINK_CHUNK) {
        orig.call(cache, names.slice(i, i + LINK_CHUNK));
        await pause();
      }
    };
  }

  flushLinksSoon() {
    if (this.linkTimer) return;
    this.linkTimer = window.setTimeout(() => { this.linkTimer = null; this.flushLinks(); }, LINK_WAIT);
  }

  isListed(name) {
    return this.matches(name);
  }

  // 隠しフォルダの中のファイルのうち、載せるもの。
  isWanted(name) {
    if (this.isListed(name)) return true;
    const dot = name.lastIndexOf('.');
    return dot > 0 && !name.startsWith('.') && this.app.viewRegistry.isExtensionRegistered(name.slice(dot + 1).toLowerCase());
  }

  // Obsidian が開けない種類のファイルは、初めは一覧に出ない。指定した名前だけを、出す側に入れる。
  patchExplorer() {
    if (this.explorerItem || !this.active) return;
    for (const leaf of this.app.workspace.getLeavesOfType('file-explorer')) {
      const item = Object.values(leaf.view.fileItems || {}).find((i) => typeof i.isSupported === 'function');
      if (!item) continue;
      const proto = Object.getPrototypeOf(item);
      const orig = proto.isSupported;
      const plugin = this;
      // 元の関数はクラスの側にあるので、覚えておき、オフのときに戻す。
      proto.isSupported = function () { return orig.call(this) || plugin.isListed(this.file.name); };
      this.restoreExplorer = () => { proto.isSupported = orig; };
      this.explorerItem = proto;
      this.refreshExplorer();
      return;
    }
  }

  refreshExplorer() {
    for (const leaf of this.app.workspace.getLeavesOfType('file-explorer')) {
      for (const item of Object.values(leaf.view.fileItems || {})) if (item.rendered) item.updateTitle();
      if (leaf.view.updateShowUnsupportedFiles) leaf.view.updateShowUnsupportedFiles();
    }
  }

  async setFiles(names) {
    this.settings.files = names;
    this.matches = toMatcher(names);
    await this.saveData(this.settings);
    this.refreshExplorer();
    this.tooBig.clear();
    this.stats.tooBig = [];
    if (this.active) await this.scan(true);
  }

  async countOver(full) {
    const stack = [full];
    let n = 0;
    while (stack.length) {
      let entries;
      const dir = stack.pop();
      try { entries = await this.adapter.fsPromises.readdir(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        const child = dir + this.adapter.path.sep + e.name;
        if (!e.isDirectory() && !this.isWanted(e.name)) continue;
        if (++n > MAX_FILES) return true;
        if (e.isDirectory() && !SKIP.some((re) => re.test(child.split(this.adapter.path.sep).join('/') + '/'))) stack.push(child);
      }
    }
    return false;
  }

  // 載せてよいか。大きすぎる隠しフォルダは、フォルダ自身だけを載せる。
  async isAllowed(path) {
    if (!this.active || SKIP.some((re) => re.test(path))) return false;
    if (!this.isWanted(basename(path))) {
      try {
        if ((await this.adapter.fsPromises.lstat(this.adapter.getFullRealPath(path))).isFile()) return false;
      } catch { return !!this.adapter.files[path]; } // 消えたものは、載せていたときだけ、外す処理に回す
    }
    const root = hiddenRoot(path);
    if (!this.tooBig.has(root)) {
      this.tooBig.set(root, this.countOver(this.adapter.getFullRealPath(root)).then((over) => {
        if (over) this.stats.tooBig.push(root);
        return over;
      }));
    }
    return path === root || !(await this.tooBig.get(root));
  }

  patch() {
    const plugin = this;
    const adapter = this.adapter;
    const origChild = adapter.listRecursiveChild;
    const origFile = adapter.reconcileFile;

    adapter.listRecursiveChild = async function (parent, name) {
      const real = join(parent, name);
      const path = normalizePath(real);
      if (!hiddenRoot(path) || !(await plugin.isAllowed(path))) return origChild.call(this, parent, name);
      this.trigger('raw', path);
      try {
        await this.reconcileFileInternal(real, path);
      } catch (e) {
        if (e.code === 'ENOENT') await this.reconcileDeletion(real, path, true);
        else console.warn('[show-hidden-entries]', path, e.code || e);
      }
    };

    adapter.reconcileFile = async function (real, path, now = true) {
      if (!hiddenRoot(path) || !(await plugin.isAllowed(path))) return origFile.call(this, real, path, now);
      this.trigger('raw', path);
      const parent = dirname(path);
      if (parent && !this.files[parent]) await this.reconcileFile(dirname(real), parent, now);
      try {
        // 大文字と小文字だけを変えたときに、前の名前を残さない。
        const full = this.getFullRealPath(real);
        const names = await this.fsPromises.readdir(this.path.dirname(full));
        if (!names.some((n) => normalizePath(n) === path.slice(parent ? parent.length + 1 : 0))) {
          return await this.reconcileDeletion(real, path, now);
        }
        await this.reconcileFileInternal(real, path);
      } catch (e) {
        if (e.code === 'ENOENT') await this.reconcileDeletion(real, path, now);
        else console.warn('[show-hidden-entries]', path, e.code || e);
      }
    };
  }

  // ファイルが1つ増えるたびに、一覧が全項目を並べ替え直すので、読み込みの間は止める。
  // 戻す関数を返す。戻すときに、1回だけ並べ替える。
  holdSort() {
    const held = [];
    for (const { view } of this.app.workspace.getLeavesOfType('file-explorer')) {
      if (typeof view.requestSort !== 'function') continue;
      const orig = view.requestSort;
      view.requestSort = () => {};
      held.push(() => { view.requestSort = orig; view.requestSort(); });
    }
    return () => held.forEach((f) => f());
  }

  // 起動のときに、すでに索引にあるフォルダの直下から、隠しファイルと隠しフォルダを探す。
  // again のときは、指定が増えたあとなので、隠しフォルダの中も見直す。
  async scan(again = false) {
    const start = Date.now();
    this.stats.scanning = true;
    const release = this.holdSort();
    const files = this.adapter.files;
    const folders = Object.keys(files).filter((p) => files[p].type === 'folder' && (again || !hiddenRoot(p)));
    if (!folders.includes('/')) folders.push('/');
    let i = 0;
    const worker = async () => {
      while (this.active && i < folders.length) {
        const folder = folders[i++];
        const real = folder === '/' ? '' : files[folder]?.realpath ?? folder;
        let names;
        try { names = await this.adapter.fsPromises.readdir(this.adapter.getFullRealPath(real)); } catch { continue; }
        for (const name of names) {
          const path = normalizePath(join(real, name));
          if (this.active && hiddenRoot(path) && !files[path]) await this.adapter.listRecursiveChild(real, name);
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: PARALLEL }, worker));
    } finally {
      release();
    }
    this.stats.done = this.active;
    this.stats.ms = Date.now() - start;
    this.stats.scanning = false;
    if (this.flushLinks) await this.flushLinks();
  }
};

class SettingsTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName('一覧に出すファイルの名前')
      .setDesc('1行に1つ書く。「*」も使える（例：*.json）。クリックすると既定のアプリで開くので、開くと実行される種類（*.bat など）は書かない。隠しフォルダは、ここに書かなくても出る。')
      .addTextArea((t) => {
        t.setPlaceholder('.env').setValue(this.plugin.settings.files.join('\n'));
        t.inputEl.rows = 8;
        // 1文字ごとに読み直さないように、欄を離れたときに反映する。
        t.inputEl.addEventListener('change', () => {
          this.plugin.setFiles(t.getValue().split('\n').map((x) => x.trim()).filter(Boolean));
        });
      });
  }
}
