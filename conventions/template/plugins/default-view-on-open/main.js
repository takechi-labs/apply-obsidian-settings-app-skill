'use strict';
// 設定の「新しいタブのデフォルトのビュー」（defaultViewMode）は、新しいタブにしか効かない。
// 同じタブで別のファイルを開くと、前のファイルの表示モードが引き継がれるので、開くたびに既定へ戻す。
// 新しく作ったノートは、Obsidian が編集モードを指定して開くので、そのまま通す。
// ファイルは変えない。外部と通信しない。
const { Plugin, WorkspaceLeaf } = require('obsidian');

module.exports = class DefaultViewOnOpen extends Plugin {
  onload() {
    const plugin = this;
    const proto = WorkspaceLeaf.prototype;
    const orig = proto.openFile;
    const wrapped = function (file, openState) {
      return orig.call(this, file, plugin.withMode(this, file, openState));
    };
    this.active = true;
    proto.openFile = wrapped;
    this.register(() => {
      this.active = false;
      // あとから別のプラグインが包んでいたら、外すとそちらまで消えるので、素通しにだけする。
      if (proto.openFile === wrapped) proto.openFile = orig;
    });
  }

  withMode(leaf, file, openState) {
    if (!this.active || !file || file.extension !== 'md') return openState;
    if (openState && openState.state && openState.state.mode) return openState;
    // 開いているファイルの中を移るとき（見出しへのリンクなど）は、今の表示を変えない。
    const now = leaf.getViewState();
    if (now.type === 'markdown' && now.state && now.state.file === file.path) return openState;
    // 空のファイルは、読むものが無いので、編集で開く。
    const mode = file.stat.size === 0 ? 'source' : this.app.vault.getConfig('defaultViewMode') || 'source';
    return { ...openState, state: { ...(openState && openState.state), mode } };
  }
};
