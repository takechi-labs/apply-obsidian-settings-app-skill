# テンプレート

保管庫に当てる設定の中身と、足し方の取り決め。判断ではない。
正は [template/](template/) のファイルで、保管庫の設定フォルダ `.obsidian` と同じ形に並べてある。

## 今入っているもの

| 効くこと | ファイル |
|---|---|
| `.` で始まるフォルダと、`.env` と、設定・データ・文書・プログラムのコードの拡張子（`.json`・`.toml`・`.csv`・`.docx`・`.py`・`.ts` など）のファイルが、一覧に出る | `plugins/show-hidden-entries/` |
| `.md` の拡張子が、一覧と、開いているファイルの上の名前に出る | `snippets/show-md-extension.css` |
| Obsidian が開けない種類のファイルは、上の行のもののほかは、一覧に出ない | `app.json` の `showUnsupportedFiles` |
| 貼り付けた画像や資料が、ノートと同じ階層の `file/` に入る | `app.json` の `attachmentFolderPath` |
| ノートへのリンクと、画像の埋め込みが、標準の Markdown の記法（`[文字](パス)`・`![](パス)`）と、ノートからの相対パスで書かれる。すでに書いてあるリンクは変わらない | `app.json` の `useMarkdownLinks` と `newLinkFormat` |
| ノートは、別のノートを開くたびに閲覧モードで開く。新しく作ったノートと、中身が空のノートは、編集モードで開く | `app.json` の `defaultViewMode` と `plugins/default-view-on-open/` |
| Git で管理している保管庫で、開いたときに最新を pull する。サブモジュールも最新にする。自動の commit と push はしない | `plugins/obsidian-git/`（本体はストアから入れる） |
| Ctrl＋←でファイルエクスプローラを表示し、Ctrl＋→でアウトラインペインを表示する | `hotkeys.json` |

一覧に出すファイルの名前は、`plugins/show-hidden-entries/data.json` の `files` に書く。拡張子は `*.json` の形で書く。
`.env` のほかは、拡張子の無い名前（`LICENSE`・`.gitignore` など）を入れない。
一覧でクリックすると、OS の既定のアプリで開く。

## 足し方

| 足すもの | すること |
|---|---|
| 設定の値 | `app.json`・`appearance.json` に、そろえたい項目だけを書く |
| CSS スニペット | `snippets/` に置き、`appearance.json` の `enabledCssSnippets` に、`.css` を除いた名前を足す |
| 自作のプラグイン | `plugins/<id>/` に置き、`community-plugins.json` に `<id>` を足す。中身を変えたら、`manifest.json` の `version` を上げる |
| ストアのプラグイン | 本体は置かない。そろえたい設定だけを `plugins/<id>/data.json` に書き、`community-plugins.json` に `<id>` を足す |

`workspace.json` のような、開いている画面の状態のファイルは、入れない。
