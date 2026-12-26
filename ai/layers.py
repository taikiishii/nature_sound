"""音の種類（レイヤー）ごとの、生成用パラメータとプロンプトの定義。

生成用パラメータ（gen）は段階で選び、組み合わせからプロンプトを作る。
同じプロンプト＋シードの素材はキャッシュから再利用する。
音量・距離・広がりなどのミックス用パラメータは画面側で即時に反映するため、ここには含めない。
"""

COMMON_TAIL = "Continuous ambience, natural stereo field recording, no music, no voices."

LAYERS = [
    {
        "id": "waves",
        "name": "波",
        "gen": [
            {"id": "size", "name": "波の大きさ", "options": [
                ("凪", "A very calm sea, tiny ripples lapping softly at the shore"),
                ("穏やか", "Gentle ocean waves rolling slowly onto the shore with receding foam"),
                ("やや高い", "Strong ocean waves breaking on the shore with powerful surf"),
                ("荒れ", "A rough stormy sea, huge waves crashing and booming"),
            ], "default": 1},
            {"id": "shore", "name": "海岸", "options": [
                ("砂浜", "on a wide sandy beach"),
                ("小石の浜", "on a pebble beach, stones rattling as the water pulls back"),
                ("岩場", "against rocks, splashing and gurgling in the crevices"),
            ], "default": 0},
        ],
        "template": "TrackType: SFX. {size} {shore}. {tail}",
    },
    {
        "id": "wind",
        "name": "風",
        "gen": [
            {"id": "strength", "name": "風の強さ", "options": [
                ("そよ風", "A soft light breeze"),
                ("風", "A steady moderate wind with gentle gusts"),
                ("強風", "A strong gusty wind howling"),
                ("暴風", "A violent storm wind roaring and howling with heavy gusts"),
            ], "default": 1},
            {"id": "place", "name": "場所", "options": [
                ("松林", "blowing through pine trees, needles rustling"),
                ("草原", "sweeping across an open grassland, grass rustling"),
                ("家の外", "around a wooden house, whistling through gaps"),
            ], "default": 0},
        ],
        "template": "TrackType: SFX. {strength} {place}. {tail}",
    },
    {
        "id": "rain",
        "name": "雨",
        "gen": [
            {"id": "amount", "name": "雨量", "options": [
                ("小雨", "Light drizzle with sparse soft raindrops"),
                ("雨", "Steady moderate rain"),
                ("本降り", "Heavy rain pouring down"),
                ("豪雨", "A torrential downpour, very dense and loud rain"),
            ], "default": 1},
            {"id": "surface", "name": "当たる場所", "options": [
                ("森の葉と土", "falling on leaves and soil in a quiet forest"),
                ("トタン屋根", "drumming on a corrugated tin roof, heard from inside"),
                ("窓ガラス", "hitting a window pane, heard from inside a quiet room"),
                ("テント", "pattering on a nylon tent, heard from inside"),
            ], "default": 0},
            {"id": "thunder", "name": "遠雷", "options": [
                ("なし", "no thunder"),
                ("あり", "with occasional distant rolling thunder"),
            ], "default": 0},
        ],
        "template": "TrackType: SFX. {amount} {surface}, {thunder}. {tail}",
    },
    {
        "id": "birds",
        "name": "鳥の声",
        "gen": [
            {"id": "kind", "name": "種類", "options": [  # 並びは web/dsp.js の MAP.birds と同じ
                ("朝の森", "Many kinds of songbirds singing in a forest on a calm spring morning"),
                ("ウグイス", "A single bird holds one long steady whistle, then ends with a short sharp three-note chirp"),
                ("カッコウ", "A cuckoo calls \"cuck-oo\" repeatedly in the distance, two low hollow whistled notes, the second lower than the first"),
                ("シジュウカラ", "Great tit bird, two-note song repeated"),
                ("キジバト", "Turtle dove cooing, rhythmic four-note coo repeated"),
                ("フクロウ", "An owl hooting with deep, low, widely spaced hoots at night"),
            ], "default": 0},
            {"id": "density", "name": "数", "options": [
                ("少し", "Sparse, with natural pauses"),
                ("たくさん", "Several birds answering each other"),
            ], "default": 1},
        ],
        "template": "TrackType: SFX. {kind}. {density}.",  # 長い指示や「環境音」の文を足すと、別の小鳥の声になりやすい
    },
    {
        "id": "insects",
        "name": "虫の声",
        "gen": [
            {"id": "kind", "name": "種類", "options": [
                ("スズムシ", "Japanese bell crickets ringing with clear high-pitched trills in the grass at night"),
                ("コオロギ", "Field crickets chirping rhythmically in the grass at night"),
                ("秋の虫の合奏", "A chorus of many autumn insects, crickets and katydids chirping together in the grass at night"),
                ("ヒグラシ", "Evening cicadas calling with a melancholic descending trill in a forest at dusk in the grass at night"),  # 生成済みの素材を使い続けられるよう、文は変えない
                ("アブラゼミ", "Large brown cicadas buzzing with a loud continuous sizzling drone in trees on a hot summer afternoon"),
                ("ミンミンゼミ", "Japanese robust cicadas singing 'meeen-min-min-min-meee', a loud pulsating rhythmic cicada call in trees on a hot summer day"),
            ], "default": 2},
            {"id": "density", "name": "数", "options": [
                ("少し", "a few insects, sparse and spacious"),
                ("たくさん", "many insects, dense and lively"),
            ], "default": 1},
        ],
        "template": "TrackType: SFX. {kind}, {density}. {tail}",
    },
    {
        "id": "fire",
        "name": "焚き火",
        "gen": [
            {"id": "size", "name": "火の大きさ", "options": [
                ("小さな火", "A small campfire burning quietly"),
                ("焚き火", "A crackling campfire with soft roaring flames"),
                ("大きな火", "A large bonfire roaring loudly"),
            ], "default": 1},
            {"id": "crackle", "name": "パチパチ", "options": [
                ("控えめ", "with occasional gentle crackles"),
                ("普通", "with frequent crackles and pops of burning wood"),
                ("多い", "with constant loud crackling and sharp popping of dry wood"),
            ], "default": 1},
            {"id": "place", "name": "場所", "options": [
                ("屋外", "outdoors, close perspective"),
                ("暖炉", "in a fireplace inside a quiet wooden cabin"),
            ], "default": 0},
        ],
        "template": "TrackType: SFX. {size} {crackle}, {place}. {tail}",
    },
    {
        "id": "stream",
        "name": "せせらぎ",
        "gen": [
            {"id": "flow", "name": "流れ", "options": [
                ("ちょろちょろ", "A tiny trickling brook, water dribbling over pebbles"),
                ("小川", "A small stream babbling gently over rocks"),
                ("渓流", "A lively mountain river rushing over boulders"),
                ("滝", "A waterfall pouring and splashing into a pool"),
            ], "default": 1},
            {"id": "perspective", "name": "聞く位置", "options": [
                ("すぐそば", "very close to the water, detailed bubbling and splashing"),
                ("少し離れて", "heard from a few meters away, soft and diffuse"),
            ], "default": 0},
        ],
        "template": "TrackType: SFX. {flow}, {perspective}. {tail}",
    },
]

BY_ID = {layer["id"]: layer for layer in LAYERS}


def default_gen(layer_id: str) -> dict:
    return {p["id"]: p["default"] for p in BY_ID[layer_id]["gen"]}


def build_prompt(layer_id: str, gen: dict) -> str:
    """生成用パラメータ（各項目の選択肢番号）からプロンプトを作る。"""
    layer = BY_ID[layer_id]
    parts = {}
    for p in layer["gen"]:
        i = int(gen.get(p["id"], p["default"]))
        i = max(0, min(len(p["options"]) - 1, i))
        parts[p["id"]] = p["options"][i][1]
    return layer["template"].format(tail=COMMON_TAIL, **parts)


def ui_schema() -> list:
    """画面に渡す定義（プロンプト文は渡さず、選択肢の表示名だけ）。"""
    return [
        {
            "id": layer["id"],
            "name": layer["name"],
            "gen": [
                {"id": p["id"], "name": p["name"], "options": [o[0] for o in p["options"]], "default": p["default"]}
                for p in layer["gen"]
            ],
        }
        for layer in LAYERS
    ]
