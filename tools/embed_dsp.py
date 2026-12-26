"""合成音エンジン（ai/web/dsp.js）を、ブラウザ版の index.html に埋め込む。

ブラウザ版を 1 ファイルで動くままにするため、エンジンを <script id="dsp"> の中に写している。
dsp.js を直したら、リポジトリの直下で次を実行する:
    python tools/embed_dsp.py           埋め込み直す
    python tools/embed_dsp.py --check   ずれていないかだけを調べる（ずれていれば終了コード 1）
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "index.html"
BLOCK = re.compile(r'(<script id="dsp">\n).*?(</script>)', re.S)


def main():
    page = PAGE.read_text(encoding="utf-8")
    engine = (ROOT / "ai/web/dsp.js").read_text(encoding="utf-8")
    if "</script" in engine:
        sys.exit("dsp.js に </script が含まれていて埋め込めません")
    new, n = BLOCK.subn(lambda m: m[1] + engine.rstrip("\n") + "\n" + m[2], page)
    if n != 1:
        sys.exit('index.html に <script id="dsp"> が 1 つだけ必要です')
    if new == page:
        print("一致しています")
    elif "--check" in sys.argv:
        sys.exit("ずれています。python tools/embed_dsp.py を実行してください")
    else:
        PAGE.write_text(new, encoding="utf-8", newline="\n")
        print("埋め込み直しました")


if __name__ == "__main__":
    main()
