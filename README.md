# nature_sound — 自然環境音ジェネレーター

波・風・雨・鳥の声・虫の声・焚き火・せせらぎの環境音を、パラメータから作り出す実験プロジェクトです。

*Parametric nature-ambience generator (waves, wind, rain, birds, insects, campfire, stream): a zero-dependency Web Audio synthesizer, plus a local app that generates loopable stereo beds with Stable Audio 3 on CPU.*

**ブラウザ版をすぐに試す: <https://taikiishii.github.io/nature_sound/>**（GitHub Pages）

このリポジトリには2つの実装があり、それぞれ単独で動きます。合成音のエンジンは共通で、元は [`ai/web/dsp.js`](ai/web/dsp.js) にあります。AI版は聞き比べ用にこれを読み込み、ブラウザ版の `index.html` には同じ内容を埋め込んであります。

| | ブラウザ版（合成音） | AI版 |
| --- | --- | --- |
| 音の作り方 | Web Audio API でリアルタイムに合成 | Stable Audio 3 small-sfx で生成し、60秒のループ素材にする |
| ファイル | リポジトリ直下の [`index.html`](index.html) だけ | [`ai/`](ai/) フォルダーの中すべて |
| 必要なもの | ブラウザだけ | Python 3.12、Stable Audio 3、約3.5GBのモデル（GPU不要） |
| 動かし方 | ファイルを開く（GitHub Pages でも公開中） | ローカルのサーバーを起動して <http://127.0.0.1:8765/> を開く |
| パラメータ | 連続値のスライダーで即時に反映 | 段階で選び、選択に応じて生成（音量・距離・広がりは即時） |
| 本物らしさ | 音の高さの分布や強弱は AI 素材に近づけてある。同じ音は繰り返さない | 録音に近い音になりうる（生成結果しだい。気に入らなければ作り直せる） |
| 状態 | 動作する | 動作する（試作） |

```text
nature_sound/
├── index.html          ブラウザ版（これ1つで完結）
├── tools/embed_dsp.py  合成音のエンジンを index.html に埋め込み直す
└── ai/                 AI版
    ├── start.bat       起動用（Windows）
    ├── server.py       ローカルサーバー（生成・保存・画面の配信）
    ├── web/index.html  AI版の画面（サーバー経由で開く。直接開いても動かない）
    ├── web/dsp.js      合成音のエンジン（ブラウザ版と共通。元はこちら）
    ├── web/calibrate.html  合成音の音量をAI素材にそろえるための測定ページ
    ├── layers.py       パラメータとプロンプトの定義
    ├── looping.py      ループ化と音量の正規化
    ├── hf_login.py     Hugging Face のトークン登録
    ├── netfix.py       プロキシ環境向けの証明書対策
    ├── gen_test.py     生成のテスト
    └── cache/          生成した素材（git の管理対象外）
```

---

## ブラウザ版

GitHub Pages で公開しています: <https://taikiishii.github.io/nature_sound/>

ページを開いて「再生」を押すだけです（Edge・Chrome などで確認）。手元で使う場合は、[`index.html`](index.html) をダウンロードしてブラウザで開けば同じように動きます。インストールもサーバーも要らず、ネット接続がなくても動きます（その場合はフォントだけが標準フォントに替わります）。

- 7種類の音それぞれに、オン・オフ、音量、3〜4個のパラメータがあります
- 季節（春・夏・秋・冬）と時間帯（朝・昼・夕・夜）を選ぶと、その時に鳴く鳥と虫、背景の絵が変わります（種類が「おまかせ」のとき。種類を直接選ぶこともできます）
- 「聞こえ方」を「ヘッドホン立体」にすると、音が前後左右や頭上から聞こえます。普通のイヤホン・ヘッドホンで使えます（スピーカーでは効果が崩れます）
  - 波は正面、焚き火は足元、せせらぎは目の前、風は周り全体、トタン屋根の雨は頭上、鳥と虫は周りに散らばります
  - 左右の耳への届き方の違いを、ブラウザ標準の立体音響（Web Audio の HRTF）で計算しています。前後や上下の聞き分けには個人差があり、低い音ほど分かりにくくなります
  - ステレオより計算が重くなります。7種類を全部鳴らすなど、音が途切れるときはステレオに戻してください
- プリセット: 海辺の夜／雨の山小屋／秋の夜長／キャンプ／朝の森／夏の昼下がり／森のせせらぎ／嵐／ランダム
- おやすみタイマー（15〜90分、終了前の30秒でフェードアウト）
- 情景の絵が設定に合わせて変化し、絵の要素をクリックするとその音をオン・オフできます
- 設定はブラウザ（localStorage）に保存されます

### 音の作り方

録音素材は使わず、ノイズ・フィルター・オシレーターと、ランダムな発音タイミング（ポアソン過程）だけで作っています。

| 音 | 仕組み | パラメータ |
| --- | --- | --- |
| 波 | 途切れない遠くの波の上に、岸に沿って順に砕ける波を1つずつ重ねる。泡・小石・しぶきは1粒ずつ鳴らす | 海岸（砂浜／小石の浜／岩場）、波の大きさ、周期、距離 |
| 風 | 先に風速の変化（乱れ・突風・ゆっくりした強弱）を作り、風速に合わせて音の大きさと高さを動かす | 場所（松林／草原／家の外）、風速、突風、音の高さ |
| 雨 | 雨粒の大きさを実際の雨の分布から選び、落ちる速さと距離から1粒ずつの音を決める。遠雷は、ギザギザの稲妻の各部分から届く衝撃音を足し合わせる | 当たる場所（葉っぱ／トタン屋根／窓ガラス／テント）、雨量、雨粒の大きさ、遠雷 |
| 鳥の声 | 笛のような1音ごとに、高さと強さの動きを曲線で描いて歌にする。1羽ごとに声の高さや持ち歌が違い、森の響きが加わる | 種類（おまかせ／混合／ウグイス／カッコウ／シジュウカラ／キジバト／フクロウ）、数、距離 |
| 虫の声 | 種ごとの音の高さ・倍音・節の形で、1匹ずつ離れた場所から鳴かせる。大きなセミは、腹の膜をはじく速い音の列を体の空洞で響かせる | 種類（おまかせ／混合／スズムシ／コオロギ／ヒグラシ／アブラゼミ／ミンミンゼミ）、数、テンポ（気温） |
| 焚き火 | 炎の揺れる速さを火の大きさから決め、「パチッ」は弱い音ほど多く強い音ほどまれに鳴らす | 場所（屋外／暖炉）、火の勢い、パチパチ、はぜる音 |
| せせらぎ | ごく短い泡の音を毎秒2万個ほど重ねて流れを作り、近くの泡・「コポコポ」・しずくを1粒ずつ足す | 流量、泡の大きさ、近さ |

「おまかせ」で鳴くものは次のとおりです。数を増やすと、左から順に加わります。

| | 朝 | 昼 | 夕 | 夜 |
| --- | --- | --- | --- | --- |
| 春 | ウグイス・シジュウカラ・キジバト・カッコウ | ウグイス・シジュウカラ・キジバト | キジバト | フクロウ |
| 夏 | カッコウ・ウグイス・キジバト／ミンミンゼミ・ヒグラシ | ウグイス・カッコウ・キジバト／ミンミンゼミ・アブラゼミ | ヒグラシ・アブラゼミ | フクロウ／コオロギ・ウマオイ・スズムシ |
| 秋 | シジュウカラ・キジバト | シジュウカラ・キジバト／コオロギ | コオロギ | コオロギ・スズムシ・カンタン・ウマオイ |
| 冬 | シジュウカラ | シジュウカラ | なし | フクロウ |

エンジンを直すときは [`ai/web/dsp.js`](ai/web/dsp.js) を編集し、`python tools/embed_dsp.py` で `index.html` に埋め込み直します（`--check` でずれの確認だけもできます）。

### 参考資料

合成音は録音も AI 素材の波形も使わず、すべて計算で作っています。作るときに実際に使った資料は次のとおりです。

- 雨: 雨粒の大きさの分布は Marshall–Palmer の式、落下速度は Atlas ほか（1973）の近似式。場所ごとの音色は AI 素材の周波数分布に合わせて補正（`ai/analysis/`）
- 遠雷: ギザギザの稲妻の道すじの各部分から N 字形の圧力波が出て、時間差で重なるという考え方は、[Fineberg ほか（2022）](https://arxiv.org/pdf/2204.08026)が紹介している物理モデルから。道すじの向きで「ドーン」と「ゴロゴロ」が分かれること、遠いほど高い音が減ることは [Wikibooks の解説](https://en.wikibooks.org/wiki/Engineering_Acoustics/Thunder_acoustics)で確認。音の高さと長さは AI 素材の測定値に合わせて調整
- 風: 細い物に当たる風切り音の高さは、f=0.2×風速÷太さ（ストローハルの式。[Selfridge ほか 2017](https://qmro.qmul.ac.uk/xmlui/bitstream/123456789/25915/1/Selfridge%20REAL-TIME%20PHYSICAL%202017%20Published.pdf) などで確認）。強弱の幅と場所ごとの音色は AI 素材の測定値に合わせて調整
- 波: 砕波の泡の大きさの分布は [Deane & Stokes（2002）](https://www.nature.com/articles/nature00967)、泡の音の高さはミンナルトの式。波の強弱の幅・音色・左右の動きは AI 素材の測定値に合わせて調整
- せせらぎ: 泡の音の高さと、減衰しながら音程が少し上がる動きの式は [Moss ほか「Sounding Liquids」](https://gamma.cs.unc.edu/SoundingLiquids/soundingliquids.pdf)（K. van den Doel 2005 の値 ξ≈0.1 を引用）から。どの高さの泡も約 2.5 周期で消え、大きさの分布が裾の重い 1/x になると水らしく聞こえるという実験結果は [Geffen ほか（2011）](https://www.frontiersin.org/articles/10.3389/fnint.2011.00015/full)から。音色と左右の広がりは AI 素材の測定値に合わせて調整
- 焚き火: 炎の揺れの速さは、直径 D の火の揺らぎの式 f≈1.5/√D（Trefethen & Panton 1990、Cetegen & Ahmed 1993。[引用元の論文](https://arxiv.org/pdf/1803.10400)で確認）。パチパチの強さの分布は、木が割れる音のべき乗則（[木材圧縮の研究](https://arxiv.org/pdf/1506.04563)）と AI 素材の測定値から
- 鳥の声: 録音から音の高さ・強さ・間隔を測り、その数値をもとに計算で作っています（音声そのものは使っていません）
  - ウグイス: 歌が2つの型に分かれること、前半の笛の高さは毎回変わり後半はほぼ同じこと、同じ歌を続けないことは [百瀬（1999）](https://repository.kulib.kyoto-u.ac.jp/dspace/bitstream/2433/258927/1/mfsku-bn_16_2_55.pdf)から。測定は xeno-canto の [XC286235](https://xeno-canto.org/286235)（Peter Boesman）と [XC507289](https://xeno-canto.org/507289)（Amar-Singh HSS）、どちらも北海道の録音
  - カッコウ: 測定は Wikimedia Commons の[韓国の録音](https://commons.wikimedia.org/wiki/File:뻐꾸기.ogg)と [XC546155](https://commons.wikimedia.org/wiki/File:Cuculus_canorus_-_Common_Cuckoo_XC546155.mp3)（Benoît Van Hecke）。3音の「カッカッコウ」では音が高く、間が詰まることは [2022年の論文](https://pmc.ncbi.nlm.nih.gov/articles/PMC8799703)から
  - シジュウカラ: 測定は Wikimedia Commons の[韓国の録音](https://commons.wikimedia.org/wiki/File:박새.ogg)。「ツピ」以外の持ち歌は、測った音を並べ替えて作ったもの
  - キジバト: 測定は Wikimedia Commons の[キジバトの鳴き声](https://commons.wikimedia.org/wiki/File:Streptopelia_orientalis.ogg)（boppochan）
  - フクロウ: 測定は[山階鳥類研究所の記事](https://yamashina.or.jp/blog/2013/04/sakura_fukuro/)にある我孫子市の録音。雌の低くかすれた声は記述をもとにした推定
- 虫の声: スズムシ・エンマコオロギ・カンタン・ウマオイの音程と鳴き方は、S. Hozumi, T. Inagaki, K. Fukuda, "Acoustical Analysis and Evaluation of Psychological Effect of Cricket Songs", Trans. Mater. Res. Soc. Japan 33(2), 505–508 (2008) の表1・図1から。ヒグラシは[目黒区が公開している鳴き声](https://www.city.meguro.tokyo.jp/midori/kurashi/kankyou/semi.html)を測った音程と間隔から。アブラゼミとミンミンゼミも同じページの鳴き声から、膜をはじく速さ（毎秒約208回と約168回）、響きの高さの動き、節の長さを測った値で作っています（音声そのものは使っていません）
- 季節と時間帯: 鳴く時期は Wikipedia の[ウグイス](https://ja.wikipedia.org/wiki/ウグイス)（2月初旬〜8月下旬）、[キジバト](https://ja.wikipedia.org/wiki/キジバト)（主に早朝）、[フクロウ](https://ja.wikipedia.org/wiki/フクロウ)（2〜4月の夜に盛ん）、[アブラゼミ](https://ja.wikipedia.org/wiki/アブラゼミ)（午後の日が傾くころ〜日没後）、[ミンミンゼミ](https://ja.wikipedia.org/wiki/ミンミンゼミ)（午前中）、[ヒグラシ](https://ja.wikipedia.org/wiki/ヒグラシ)（朝夕）、[スズムシ](https://ja.wikipedia.org/wiki/スズムシ)と[エンマコオロギ](https://ja.wikipedia.org/wiki/エンマコオロギ)（夏は夜だけ、秋が深まると昼も）と、[京都府の鳴く虫の資料](https://www.pref.kyoto.jp/biodic/news/documents/nakumushi_a5.pdf)から。カッコウ・シジュウカラ・カンタン・ウマオイの時期は一般的な知識によるもの

---

## AI版

GPUのないPCで、選んだ条件から Stable Audio 3 が環境音を生成し、60秒のステレオのループ素材にして、重ねて連続再生します。

```text
条件を選ぶ（例: 雨量「本降り」、当たる場所「トタン屋根」）
  → プロンプトに変換（ai/layers.py）
  → Stable Audio 3 small-sfx が 64秒のステレオ音声を生成（CPU）
  → 末尾4秒を先頭にクロスフェードして 60秒のループ素材にし、平均音量をそろえる（ai/looping.py）
  → ai/cache/ に保存（素材は条件ごとに 1つ。同じ条件なら次からはすぐ使える）
  → 画面で音の種類ごとの素材を重ね、音量・距離・広がりを調整して再生（ai/web/index.html）
```

### 必要なもの

| 項目 | 内容 |
| --- | --- |
| OS | Windows 10 / 11 で確認（macOS・Linux は未確認。手順のパスを読み替えれば動く見込み） |
| CPU / メモリ | GPU は不要。確認環境は Intel Core Ultra 7 165U、メモリ 32GB |
| ディスク | 約1.5GB（Stable Audio 3 の Python 環境）＋約3.5GB（モデル。`%USERPROFILE%\.cache\huggingface` に保存）＋生成した素材 1つ約10MB |
| ツール | [git](https://git-scm.com/)、[uv](https://docs.astral.sh/uv/)（Python も uv が用意する） |
| アカウント | [Hugging Face](https://huggingface.co/)（無料。モデルのダウンロードに必要） |

### セットアップ（Windows）

以下の例では、Stable Audio 3 を `%USERPROFILE%\sa3\stable-audio-3` に置きます。この場所なら `ai/start.bat` がそのまま使えます。数GBになるので、OneDrive などの同期フォルダーの外に置くのがおすすめです。コマンドは PowerShell で実行します。

#### 1. git と uv をインストールする

インストール済みなら不要です。

```powershell
winget install --id Git.Git -e
winget install --id astral-sh.uv -e
```

インストール後は、PowerShell を開き直してください。

#### 2. Stable Audio 3 をインストールする

```powershell
mkdir $env:USERPROFILE\sa3
cd $env:USERPROFILE\sa3
git clone https://github.com/Stability-AI/stable-audio-3.git
cd stable-audio-3
uv sync --python 3.12
```

`--python 3.12` は必ず付けてください。Stable Audio 3 が使う PyTorch 2.7.1 は、Python 3.14 などの新しい版に対応していません。

会社のネットワークなど、通信を中継するプロキシ環境では、続けて次も実行します（後述の証明書エラーの対策です）。

```powershell
uv pip install truststore
```

`uv sync` をやり直すと `truststore` は消えるので、そのときは入れ直してください。

#### 3. このリポジトリを取得する

置き場所はどこでもかまいません。

```powershell
cd $env:USERPROFILE
git clone https://github.com/taikiishii/nature_sound.git
```

#### 4. Hugging Face でモデルの利用規約に同意する

1. <https://huggingface.co/join> でアカウントを作る（お持ちなら不要）
2. <https://huggingface.co/stabilityai/stable-audio-3-small-sfx> を開き、ログインした状態でページ上部の申請欄に入力して同意する
   - Organization or Affiliation は、個人利用なら `Individual` でかまいません
   - 自動で承認され、すぐに「Files and versions」でファイルが見えるようになります
3. <https://huggingface.co/settings/tokens> で **Create new token** を押し、Token type で **Read** を選んで作成し、`hf_` で始まる文字列をコピーする
   - Fine-grained を選んだ場合は、「Read access to contents of all public gated repos you can access」にチェックが必要です

#### 5. トークンをこのPCに登録する

```powershell
cd $env:USERPROFILE\nature_sound\ai
& $env:USERPROFILE\sa3\stable-audio-3\.venv\Scripts\python.exe hf_login.py
```

トークンの入力を求められたら、右クリックで貼り付けて Enter を押します（入力しても画面には表示されません）。`ログインしました: (ユーザー名)` と出れば完了です。トークンは `%USERPROFILE%\.cache\huggingface\token` に保存されます。

#### 6. 起動する

`ai\start.bat` をダブルクリックします。黒いウィンドウでサーバーが起動し、ブラウザで <http://127.0.0.1:8765/> が開きます。

- **初回**はモデル（約3.5GB）のダウンロードがあるため、使えるようになるまで10分以上かかります（確認環境で約12分）。2回目以降は数分です
- モデルを読み込んでいる間も、画面の操作と、生成済みの素材の再生、生成の依頼はできます
- Stable Audio 3 を別の場所に置いた場合は、環境変数 `SA3_PYTHON` にその `.venv\Scripts\python.exe` のパスを設定するか、`ai` フォルダーで直接 `python.exe server.py` を実行してください

**終了するとき**は、黒いウィンドウを閉じるか、Ctrl+C を押します。生成中や順番待ちの依頼は、終了すると消えます（完成済みの素材は残ります）。

### 使い方

1. プリセットか、季節（春・夏・秋・冬）と時間帯（朝・昼・夕・夜）を選ぶ。または、音の種類ごとにオン・オフと条件（雨量、波の大きさなど）を選ぶ
2. 「未生成の素材をまとめて生成」か、各カードの「この設定で生成」を押す
   - 生成は1件ずつ順番に行います。カードに順番待ち・経過時間・目安の時間が出ます
3. 「再生」を押す。生成が終わった素材から、2秒のクロスフェードで切り替わって鳴り始める
4. 音量・距離・広がりのスライダーは、再生成なしですぐ反映されます
   - 「聞こえ方」を「ヘッドホン立体」にすると、音源が「合成音」の音だけが、ブラウザ版と同じように前後左右や頭上から聞こえます。AI生成の素材はステレオのままです。立体の音では「広がり」は使えません
5. 気に入らない素材は「作り直す」を押すと、確認のうえ新しい素材に置き換えます（作り直している間は今の素材が鳴り続けます）
6. 「60秒のミックスを書き出す」で、今の組み合わせを、継ぎ目なくループできる WAV ファイルとして保存できます

#### 季節と時間帯

季節か時間帯を選ぶと、鳥の声と虫の声が次の種類に切り替わり、鳴くものがいなければオフになります。1枚のカードで鳴らせるのは1種類なので、ブラウザ版の「おまかせ」から代表を1つずつ選んであります。切り替えたあとで、種類を自由に変えられます。

| | 朝 | 昼 | 夕 | 夜 |
| --- | --- | --- | --- | --- |
| 春 | 朝の森 | ウグイス | キジバト | フクロウ |
| 夏 | カッコウ／ミンミンゼミ | ウグイス／アブラゼミ | ヒグラシ | フクロウ／コオロギ |
| 秋 | シジュウカラ | キジバト／コオロギ | コオロギ | 秋の虫の合奏 |
| 冬 | シジュウカラ | シジュウカラ | なし | フクロウ |

#### AI生成と合成音の聞き比べ

各カードの「音源」で、その音を **AI生成** の素材で鳴らすか、ブラウザ版と同じ仕組みの **合成音** で鳴らすかを選べます。上部の「すべて AI生成」「すべて合成音」でまとめて切り替えることもできます。

- 切り替えは 0.5秒ほどで、再生したまま聞き比べられます。音量・距離・広がりのスライダーはどちらにも同じように効きます
- 合成音は生成を待たずにすぐ鳴ります。条件（雨量、波の大きさなど）は合成音のパラメータに置き換えて反映します
- 合成音も、AI 版の条件をすべて選べます。窓ガラス・テントの雨、暖炉、遠雷にも専用の音があります（窓ガラスは硬く高い「チッ」と、室内で聞く低い雨音。テントは布の鈍い「ボツッ」。暖炉は炉と部屋の短い響きと煙突の低い「ゴー」）
- 合成音の平均音量は、AI素材と同じ -20 dBFS 前後になるよう、強さの選択肢（雨量・波の大きさなど）ごとに補正しています（`ai/web/calibrate.html` で測った値）。間をあけて鳴く鳥とセミは、鳴いているときの大きさがそのくらいになるようにしています。AI素材は強さに関係なく音量をそろえてあるため、強さの違いは音量ではなく音色で聞き比べる形になります
- 合成音を選んでいる音は、「未生成の素材をまとめて生成」の対象になりません。書き出しには、選んでいる音源のほうが入ります
- プリセットを選んでも、音源の選択は変わりません
- 鳥とセミのAI素材は、種類どおりの声になるとは限りません。確認した範囲では、カッコウ・キジバト・フクロウは近い声になりましたが、ウグイスは「ホーホケキョ」にならず、別の小鳥の声になります。種類どおりの声を聞きたいときは合成音を選んでください

条件を変えてまだ素材がないときは、カードに「この設定の素材はまだありません（いまは『秋の虫の合奏・少し』を再生中）」のように、代わりに鳴っている素材の条件が表示されます。

確認環境（Intel Core Ultra 7 165U、GPUなし、メモリ32GB）での実測値:

| 項目 | 時間 |
| --- | --- |
| 初回のモデルのダウンロードと読み込み | 約12分 |
| 2回目以降のサーバー起動からモデルの準備完了まで | 数分 |
| 60秒の素材1つの生成（64秒分を生成） | 約30〜97秒（ほかの処理が少ないほど速い） |

### 生成した素材の保存

- 素材は `ai/cache/` に、条件ごとに1つ（約10MB）保存されます。`.wav` が音声、同じ名前の `.json` が条件・プロンプト・生成時間の記録です
- 素材を消したいときは、`.wav` と `.json` を削除すれば、その条件は「未生成」に戻ります
- 保存先は環境変数 `NATURE_SOUND_CACHE` で変えられます（OneDrive などの同期フォルダーを避けたいときに）
- 旧版（同じ条件で複数のバージョンを持てた版）の素材は、起動時に自動で整理されます。重複していたものは削除せず `ai/cache/old/` に移します

### 困ったとき

| 症状 | 原因と対処 |
| --- | --- |
| `CERTIFICATE_VERIFY_FAILED` | 通信を中継するプロキシ環境です。手順2の `uv pip install truststore` を実行してください |
| `GatedRepoError` / `403` | モデルの利用規約に同意していません（手順4の2）。Fine-grained トークンの場合は gated repos への読み取り権限も確認してください |
| `LocalTokenNotFoundError` / `401` | トークンが登録されていません。手順5をやり直してください |
| `start.bat` が「Python not found」と出る | Stable Audio 3 の場所が違います。`SA3_PYTHON` を設定してください |
| 画面に「サーバーに接続できません」 | サーバーが起動していません。`start.bat` のウィンドウが開いているか確認してください。`ai/web/index.html` を直接開いても動きません |
| 起動時に「アドレスは使用中」のようなエラー | すでにサーバーが動いているか、ポート 8765 を別のソフトが使っています。`start.bat --port 8766` のように別のポートを指定できます |

### コマンドラインオプション

```powershell
# ai フォルダーで、Stable Audio 3 の仮想環境の Python を使って実行
python.exe server.py --port 8766    # ポートを変える（既定は 8765）
python.exe server.py --no-browser   # 起動時にブラウザを開かない
python.exe server.py --no-model     # モデルを読み込まずに画面だけ確かめる
python.exe gen_test.py --layers rain waves fire --duration 60   # 生成のテスト（結果は ai/out/）
```

---

## ライセンス

- このリポジトリのコード: [MIT License](LICENSE)
- Stable Audio 3 のモデルとコードはこのリポジトリに含まれず、それぞれのライセンスに従います（モデルの重みは [Stability AI Community License](https://stability.ai/license)）。生成した音声の利用条件も、このライセンスを確認してください。
