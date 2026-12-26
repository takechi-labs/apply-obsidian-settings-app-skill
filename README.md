# apply-obsidian-settings-app-skill

スキルに入れたテンプレートの設定（プラグイン・CSS スニペット・設定の値）を、指定した Obsidian の保管庫に当てるアプリケーションスキル。
保管庫にもとからある設定は残し、テンプレートにあるものだけをそろえる。

## 必要なもの

- [Claude Code](https://docs.claude.com/en/docs/claude-code/overview) か [Codex](https://developers.openai.com/codex)
- [Obsidian](https://obsidian.md/download) のデスクトップアプリ（インストーラーのバージョンが 1.12.7 以上）
- [uv](https://docs.astral.sh/uv/)（Python 3.10 以上）
- `SKILL.md` の frontmatter の `metadata.dependencies` に書いてある依存するスキル

## インストール

プロジェクトのフォルダで、Claude Code では `.claude/skills/` に、Codex では `.agents/skills/` にクローンする。

```bash
git clone https://github.com/takechi-labs/apply-obsidian-settings-app-skill.git .claude/skills/apply-obsidian-settings-app-skill
```

## セットアップ

1. 依存するスキルを、このスキルと同じ `skills/` フォルダに並べて置き、その README の「セットアップ」のとおりに、Obsidian の CLI を有効にする。
2. そろえたい設定を変えるなら、`conventions/template/` のファイルを直す。書き方は `conventions/template.md` にある。

テンプレートのプラグイン（Show Hidden Entries と Default View On Open）は、Obsidian の公開されていない内部の処理を使う。Obsidian の更新で動かなくなることがある。

Git で管理している保管庫には、コミュニティプラグインの [Git](https://github.com/Vinzent03/obsidian-git) もストアから入れる。PC に入っている Git を動かし、保管庫を開くたびに pull する。

## 使い方

スキル名だけを指定して呼ぶ。指名しないと、このスキルは読み込まれない。Codex では、`/` を `$` に替えて指名する。

```
/apply-obsidian-settings-app-skill
```
