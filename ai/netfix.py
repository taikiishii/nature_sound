"""社内ネットワークの TLS 中継で Python の証明書検証が失敗する問題への対策。

Windows の証明書ストアを使って検証するよう ssl を差し替える（truststore）。
大きなファイルの取得に使われる hf_xet（Rust 実装）はこの差し替えが効かないため無効にし、
通常の HTTPS ダウンロードに切り替える。huggingface_hub を import する前に読み込むこと。
"""

import os

os.environ.setdefault("HF_HUB_DISABLE_XET", "1")

try:
    import truststore

    truststore.inject_into_ssl()
except ImportError:  # truststore が無い環境ではそのまま
    pass
