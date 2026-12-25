# テンプレート

保管庫に当てる設定の中身と、足し方の取り決め。判断ではない。
正は [template/](template/) のファイルで、保管庫の設定フォルダ `.obsidian` と同じ形に並べてある。

## 今入っているもの

| 効くこと | ファイル |
|---|---|
| `.` で始まるフォルダと、`.env` と、設定・データ・文書の拡張子（`.json`・`.toml`・`.csv`・`.txt`・`.html`・`.docx` など）のファイルが、一覧に出る | `plugins/show-hidden-entries/` |
| `.md` の拡張子が、一覧と、開いているファイルの上の名前に出る | `snippets/show-md-extension.css` |
| Obsidian が開けない種類のファイルは、上の行のもののほかは、一覧に出ない | `app.json` の `showUnsupportedFiles` |

一覧に出すファイルの名前は、`plugins/show-hidden-entries/data.json` の `files` に書く。拡張子は `*.json` の形で書く。
一覧でクリックすると、OS の既定のアプリで開く。プログラムのコードの拡張子は、`.html` のほかは入れない。`.js`・`.py`・`.sh`・`.bat`・`.cmd` のように、開くだけで実行されることがあるものもある。

## 足し方

| 足すもの | すること |
|---|---|
| 設定の値 | `app.json`・`appearance.json` に、そろえたい項目だけを書く |
| CSS スニペット | `snippets/` に置き、`appearance.json` の `enabledCssSnippets` に、`.css` を除いた名前を足す |
| プラグイン | `plugins/<id>/` に置き、`community-plugins.json` に `<id>` を足す。中身を変えたら、`manifest.json` の `version` を上げる |

`workspace.json` のような、開いている画面の状態のファイルは、入れない。
