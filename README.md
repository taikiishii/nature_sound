# nature_sound — 自然環境音ジェネレーター

波・風・雨・虫の声・焚き火・せせらぎの環境音を、パラメータから作り出す実験プロジェクトです。

*Parametric nature-ambience generator (waves, wind, rain, insects, campfire, stream): a zero-dependency Web Audio synthesizer, plus an in-progress pipeline that generates loopable stereo beds with Stable Audio 3 on CPU.*

**ブラウザ版をすぐに試す: <https://taikiishii.github.io/nature_sound/>**（GitHub Pages）

このリポジトリには2つの実装があります。

| | ブラウザ版（信号処理） | AI版（開発中） |
| --- | --- | --- |
| 音の作り方 | Web Audio API でリアルタイムに合成 | Stable Audio 3 small-sfx で生成し、ループ素材にする |
| 必要なもの | ブラウザだけ | Python 3.12、約3.5GBのモデル（GPU不要） |
| パラメータ | 連続値のスライダーで即時に反映 | 段階で選び、選択に応じて再生成 |
| 生成にかかる時間 | なし（リアルタイム） | 60秒の素材1つにつき約1〜1.5分（CPU、生成済みならすぐ） |
| 状態 | 動作する | ローカルのサーバーと画面が動作する（試作） |

## ブラウザ版

GitHub Pages で公開しています: <https://taikiishii.github.io/nature_sound/>

ページを開いて「再生」を押すだけです（Edge・Chrome などで確認）。手元で使う場合は、[`index.html`](index.html) をダウンロードしてブラウザで開けば同じように動きます。インストールもサーバーも要らず、ネット接続がなくても動きます（その場合はフォントだけが標準フォントに替わります）。

- 6種類の音それぞれに、オン・オフ、音量、2〜3個のパラメータがあります
- プリセット: 海辺の夜／雨の山小屋／秋の夜長／キャンプ／森のせせらぎ／嵐／ランダム
- おやすみタイマー（15〜90分、終了前の30秒でフェードアウト）
- 情景の絵が設定に合わせて変化し、絵の要素をクリックするとその音をオン・オフできます
- 設定はブラウザ（localStorage）に保存されます

### 音の作り方

録音素材は使わず、ノイズ・フィルター・オシレーターと、ランダムな発音タイミング（ポアソン過程）だけで作っています。

| 音 | 仕組み | パラメータ |
| --- | --- | --- |
| 波 | ピンクノイズを低域通過フィルターに通し、周期ごとに「寄せる→砕ける→引く」の音量と明るさを動かす。砕けた後に高域の泡の音を重ねる | 波の大きさ、周期、距離 |
| 風 | 帯域通過フィルターの中心周波数と音量を、ゆっくりした揺らぎと突風で動かす。強風では細い帯域の「ヒュー」を加える | 風速、突風、音の高さ |
| 雨 | 雨粒の短い衝撃音をランダムに鳴らし、ホワイトノイズの「サー」を下に敷く | 雨量、雨粒の大きさ、当たる場所（地面／葉っぱ／トタン屋根） |
| 虫の声 | 4kHz前後のサイン波を振幅変調してパルス列にし、種類ごとのリズムで鳴かせる | 種類（スズムシ／コオロギ／混合）、数、テンポ（気温） |
| 焚き火 | ブラウンノイズの低い燃焼音を揺らし、ノイズの極短バーストで「パチッ」、低い衝撃と連鎖で「バチッ」を作る | 火の勢い、パチパチ、はぜる音 |
| せせらぎ | 水中の泡が鳴らす、音程が上がりながら減衰するサイン波（ミンナルト共鳴）を毎秒数百個重ねる | 流量、泡の大きさ、近さ |

参考: Andy Farnell『Designing Sound』（MIT Press）、K. van den Doel "Physically-based models for liquid sounds"（2005）

## AI版（開発中）

GPUのないPCでも、パラメータからAIで環境音を生成し、60秒のステレオのループ素材にして重ねて連続再生します。

```text
パラメータ（段階の選択）
  → プロンプト（ai/layers.py）
  → Stable Audio 3 small-sfx で 64秒のステレオ音声を生成（CPU）
  → 末尾4秒を先頭にクロスフェードして 60秒のループ素材にし、平均音量をそろえる（ai/looping.py）
  → ai/cache/ に保存（素材は条件ごとに 1つ。同じ条件ならすぐ再利用）
  → 画面で音の種類ごとの素材を重ね、音量・距離・広がりを即時に調整して再生（ai/web/index.html）
```

### 使い方

セットアップ（下記）が済んでいれば、`ai/start.bat` をダブルクリックするとサーバーが起動し、ブラウザで <http://127.0.0.1:8765/> が開きます。

1. プリセットを選ぶか、音の種類ごとにオン・オフと条件（雨量、波の大きさなど）を選ぶ
2. 「未生成の素材をまとめて生成」か、各カードの「この設定で生成」を押す（1件ずつ順番に生成）
3. 「再生」を押す。生成が終わった素材から、2秒のクロスフェードで切り替わって鳴り始める
4. 音量・距離・広がりのスライダーは再生成なしですぐ反映。気に入らない素材は「作り直す」で、確認のうえ新しい素材に置き換える（作り直している間は今の素材が鳴り続ける）
5. 「60秒のミックスを書き出す」で、今の組み合わせを継ぎ目なくループできる WAV として保存できる

テスト環境（Intel Core Ultra 7 165U、GPUなし、メモリ32GB）での実測値:

| 項目 | 時間 |
| --- | --- |
| 初回のモデルのダウンロードと読み込み | 約12分 |
| 2回目以降のサーバー起動からモデルの準備完了まで | 数分 |
| 64秒の音声の生成 | 約66〜97秒 |

### ファイル

| ファイル | 内容 |
| --- | --- |
| [`ai/server.py`](ai/server.py) | ローカルサーバー（標準ライブラリのみ、127.0.0.1 のみで待ち受け）。生成の順番待ち、キャッシュ、画面の配信 |
| [`ai/web/index.html`](ai/web/index.html) | 操作画面。Web Audio API で素材を重ね、残響・距離・広がりを付けて再生、ミックスを書き出し |
| [`ai/start.bat`](ai/start.bat) | Windows 用の起動ファイル（`SA3_PYTHON` で Python の場所を変えられる） |
| [`ai/layers.py`](ai/layers.py) | 6種類の音の、段階で選ぶパラメータとプロンプトの定義 |
| [`ai/looping.py`](ai/looping.py) | ループ化（等パワークロスフェード、インペイント用の前後入れ替え）と音量の正規化 |
| [`ai/gen_test.py`](ai/gen_test.py) | 生成速度と品質を確かめるテスト。結果は `ai/out/` に保存 |
| [`ai/netfix.py`](ai/netfix.py) | TLS を中継するプロキシ環境向けの対策（Windows の証明書ストアを使う） |
| [`ai/hf_login.py`](ai/hf_login.py) | Hugging Face のトークン登録（上の対策込み） |

### セットアップ

[uv](https://github.com/astral-sh/uv) と git が必要です。

```sh
# 1. Stable Audio 3 を取得してインストール（Python 3.12 を指定）
git clone https://github.com/Stability-AI/stable-audio-3.git
cd stable-audio-3
uv sync --python 3.12
uv pip install truststore   # プロキシ環境でなければ不要

# 2. モデルの利用規約に同意する
#    https://huggingface.co/stabilityai/stable-audio-3-small-sfx を開き、ログインして同意
#    https://huggingface.co/settings/tokens で Read 権限のトークンを作成

# 3. トークンを登録（このリポジトリの ai/ で、Stable Audio 3 の仮想環境の Python を使う）
cd path/to/nature_sound/ai
path/to/stable-audio-3/.venv/Scripts/python hf_login.py   # macOS / Linux は .venv/bin/python

# 4. 起動（初回はモデル約3.5GBをダウンロード）
path/to/stable-audio-3/.venv/Scripts/python server.py
#    Windows で Stable Audio 3 を %USERPROFILE%\sa3\stable-audio-3 に置いた場合は ai/start.bat でもよい
#    モデルなしで画面だけ確かめるときは: python server.py --no-model
```

生成した素材は `ai/cache/` に 1つ約10MBで保存されます（git の管理対象外）。保存先は環境変数 `NATURE_SOUND_CACHE` で変えられます。

## ライセンス

- このリポジトリのコード: [MIT License](LICENSE)
- Stable Audio 3 のモデルとコードはこのリポジトリに含まれず、それぞれのライセンスに従います（モデルの重みは [Stability AI Community License](https://stability.ai/license)）。生成した音声の利用条件も、このライセンスを確認してください。
