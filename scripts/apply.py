"""conventions/template/ の設定を、Obsidian の保管庫の設定フォルダに当てる。

使い方：
    uv run apply.py check <保管庫のフォルダ>
    uv run apply.py apply <保管庫のフォルダ> [--overwrite <パス> ...]

check は何も書き換えない。どちらも結果を JSON で標準出力に返す。
保管庫のフォルダが無い・設定の JSON が読めないときは、何も書かずに終了コード 1 を返す。

公開する関数：
    plan(vault)：保管庫とテンプレートの違いを調べる
    apply(vault, overwrite)：plan の結果のとおりに書く
"""

import argparse
import json
import sys
from pathlib import Path

TEMPLATE = Path(__file__).resolve().parent.parent / "conventions" / "template"
CONFIG_DIR = ".obsidian"
PLUGIN_LIST = "community-plugins.json"
# Git で管理していない保管庫に入れると、開くたびに警告を出すプラグイン。
GIT_ONLY = {"obsidian-git"}


class ApplyError(Exception):
    pass


def read_json(path):
    """無いか空なら None。アプリが保存の途中で止まると、空のファイルが残ることがある。"""
    if not path.exists():
        return None
    text = path.read_text(encoding="utf-8-sig")
    if not text.strip():
        return None
    try:
        return json.loads(text)
    except json.JSONDecodeError as e:
        raise ApplyError(f"JSON として読めない: {path}（{e}）")


def merge(now, want):
    """辞書は want にあるキーだけを変え、リストは無いものだけを足す。"""
    if isinstance(want, dict):
        out = dict(now) if isinstance(now, dict) else {}
        for key, value in want.items():
            out[key] = merge(out.get(key), value)
        return out
    if isinstance(want, list):
        out = list(now) if isinstance(now, list) else []
        return out + [v for v in want if v not in out]
    return want


def same(a, b):
    """改行コードの違いは、違いとみなさない。"""
    return a.read_bytes().replace(b"\r\n", b"\n") == b.read_bytes().replace(b"\r\n", b"\n")


def version(folder):
    data = read_json(folder / "manifest.json")
    try:
        return tuple(int(x) for x in data["version"].split("."))
    except (TypeError, KeyError, ValueError):
        return None


def in_git(vault):
    """保管庫か、その上のフォルダが Git のリポジトリか。サブモジュールの .git はファイルになる。"""
    return any((p / ".git").exists() for p in (vault, *vault.parents))


def wanted(name, skip):
    """テンプレートの設定の JSON から、この保管庫に入れないプラグインを除いたもの。"""
    data = read_json(TEMPLATE / name)
    return [v for v in data if v not in skip] if name == PLUGIN_LIST else data


def plan(vault):
    vault = Path(vault).expanduser().resolve()
    if not vault.is_dir():
        raise ApplyError(f"フォルダが無い: {vault}")
    config = vault / CONFIG_DIR
    not_git = set() if in_git(vault) else GIT_ONLY
    # 本体がテンプレートに無く、保管庫にもまだ無いもの。ストアからの導入は、先に置いた
    # data.json を消すので、本体が入るまで、設定も有効の一覧も書かない。
    from_store = [
        v
        for v in wanted(PLUGIN_LIST, not_git)
        if not any((r / "plugins" / v / "manifest.json").exists() for r in (TEMPLATE, config))
    ]
    skip = not_git | set(from_store)
    result = {
        "保管庫": str(vault),
        "設定フォルダがある": config.is_dir(),
        "足すファイル": [],
        "新しい版にするファイル": [],
        "テンプレートと違うファイル": [],
        "変える設定": [],
        "ストアから入れるプラグイン": from_store,
        "Gitの管理でないので入れないプラグイン": sorted(not_git),
    }
    for src in sorted(p for p in TEMPLATE.rglob("*") if p.is_file()):
        rel = src.relative_to(TEMPLATE)
        dst = config / rel
        name = rel.as_posix()
        if rel.parts[0] == "plugins" and rel.parts[1] in skip:
            continue
        if len(rel.parts) == 1 or name.endswith("/data.json"):
            now, want = read_json(dst), wanted(name, skip)
            after = merge(now, want)
            if after == now:
                continue
            if isinstance(want, dict):
                before = now if isinstance(now, dict) else {}
                for key in want:
                    if before.get(key) != after[key]:
                        result["変える設定"].append(
                            {"ファイル": name, "キー": key, "今": before.get(key), "後": after[key]}
                        )
            else:
                result["変える設定"].append({"ファイル": name, "キー": None, "今": now, "後": after})
        elif not dst.exists():
            result["足すファイル"].append(name)
        elif same(src, dst):
            continue
        else:
            old = new = None
            if rel.parts[0] == "plugins":
                old, new = (version(r / "plugins" / rel.parts[1]) for r in (config, TEMPLATE))
            newer = old is not None and new is not None and new > old
            result["新しい版にするファイル" if newer else "テンプレートと違うファイル"].append(name)
    return result


def apply(vault, overwrite=()):
    todo = plan(vault)
    unknown = sorted(set(overwrite) - set(todo["テンプレートと違うファイル"]))
    if unknown:
        raise ApplyError(f"「テンプレートと違うファイル」に無い: {unknown}")
    config = Path(todo["保管庫"]) / CONFIG_DIR
    done = todo["足すファイル"] + todo["新しい版にするファイル"] + sorted(set(overwrite))
    skip = todo["ストアから入れるプラグイン"] + todo["Gitの管理でないので入れないプラグイン"]
    # 有効の一覧より先に本体を置く。逆だと、無いプラグインを読みに行く間ができる。
    for name in done:
        dst = config / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes((TEMPLATE / name).read_bytes())
    for name in dict.fromkeys(c["ファイル"] for c in todo["変える設定"]):
        dst = config / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        after = merge(read_json(dst), wanted(name, skip))
        dst.write_text(json.dumps(after, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")
    return {
        "保管庫": todo["保管庫"],
        "書いたファイル": done,
        "変えた設定": todo["変える設定"],
        "手を付けなかったファイル": sorted(set(todo["テンプレートと違うファイル"]) - set(overwrite)),
        "ストアから入れるプラグイン": todo["ストアから入れるプラグイン"],
        "Gitの管理でないので入れないプラグイン": todo["Gitの管理でないので入れないプラグイン"],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["check", "apply"])
    parser.add_argument("vault")
    parser.add_argument("--overwrite", nargs="*", default=[])
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        result = plan(args.vault) if args.command == "check" else apply(args.vault, args.overwrite)
    except ApplyError as e:
        print(json.dumps({"エラー": str(e)}, ensure_ascii=False))
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
