"""Hugging Face のトークンを登録する（社内ネットワーク対策込み）。

実行するとトークンの入力を求められる。入力は画面に表示されない。
登録先は %USERPROFILE%\\.cache\\huggingface\\token 。
"""

import netfix  # noqa: F401  (huggingface_hub より先に読み込む)

from huggingface_hub import login, whoami

login(add_to_git_credential=False)
print("ログインしました:", whoami().get("name"))
