# 雨の比較（ai フォルダーで実行）: bash analysis/rain_pairs.sh <レポート名>
PY=${SA3_PYTHON:-$HOME/sa3/stable-audio-3/.venv/Scripts/python.exe}
node analysis/render_dsp.mjs analysis/out 30 'rain:{"amount":1,"surface":0,"thunder":0}' 'rain:{"amount":2,"surface":1,"thunder":0}' 'rain:{"amount":2,"surface":2,"thunder":0}' 'rain:{"amount":2,"surface":3,"thunder":0}' >/dev/null &&
"$PY" analysis/analyze.py "analysis/out/$1.html" \
 --pair "雨・森の葉と土" cache/d4389fd3eb899ce6f861.wav analysis/out/dsp_rain_100.wav \
 --pair "本降り・トタン屋根" cache/32e55633d230224db5f8.wav analysis/out/dsp_rain_210.wav \
 --pair "本降り・窓ガラス" cache/192b5c7e302fd7334a56.wav analysis/out/dsp_rain_220.wav \
 --pair "本降り・テント（AIは遠雷あり）" cache/d36f56c9b24bec3648aa.wav analysis/out/dsp_rain_230.wav
