// 合成音（ai/web/dsp.js）を、指定した条件で WAV に書き出す（解析用）。
// ヘッドレスの Edge（または Chrome）を起動し、動いているミキサーのサーバーのページ上で OfflineAudioContext を使って描画する。
// 使い方（ai フォルダーで。サーバーが動いていること）:
//   node analysis/render_dsp.mjs <出力フォルダー> <秒数> <layer>:<条件JSON> ...
//   例: node analysis/render_dsp.mjs analysis/out 30 'rain:{"amount":1,"surface":0,"thunder":0}'
// 出力ファイル名は dsp_<layer>_<条件の値をつないだもの>.wav（最初の 2 秒の立ち上がりは除く）。
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const [outDir, secStr, ...specs] = process.argv.slice(2);
if (!outDir || !specs.length) { console.error('usage: node render_dsp.mjs <outDir> <seconds> <layer>:<genJSON> ...'); process.exit(2) }
const SEC = parseFloat(secStr) || 30, PORT = 9339, SERVER = process.env.NATURE_SOUND_URL || 'http://127.0.0.1:8765/';
const browsers = [
  `${process.env['ProgramFiles(x86)']}\\Microsoft\\Edge\\Application\\msedge.exe`,
  `${process.env.ProgramFiles}\\Microsoft\\Edge\\Application\\msedge.exe`,
  `${process.env.ProgramFiles}\\Google\\Chrome\\Application\\chrome.exe`];
const exe = browsers.find(p => p && existsSync(p));
if (!exe) { console.error('Edge / Chrome が見つかりません'); process.exit(1) }
mkdirSync(outDir, { recursive: true });
const prof = mkdtempSync(join(tmpdir(), 'ns-render-'));
const br = spawn(exe, ['--headless=new', '--disable-gpu', `--user-data-dir=${prof}`, `--remote-debugging-port=${PORT}`, SERVER], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  let list;
  for (let i = 0; i < 60; i++) { try { list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (list.some(t => t.type === 'page' && t.url.startsWith(SERVER))) break } catch (e) {} await sleep(300) }
  const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const pend = {};
  ws.onmessage = m => { const d = JSON.parse(m.data); if (pend[d.id]) { pend[d.id](d); delete pend[d.id] } };
  const ev = expr => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } })) });
  for (let i = 0; i < 50; i++) { const r = await ev('typeof NatureDSP'); if (r.result?.result?.value === 'object') break; await sleep(200) }
  await Promise.all(specs.map(async spec => { // 条件ごとに並行して描画する
    const k = spec.indexOf(':'), layer = spec.slice(0, k), gen = JSON.parse(spec.slice(k + 1));
    const expr = `(async()=>{const T=${SEC}+2,sr=44100,c=new OfflineAudioContext(2,Math.round(T*sr),sr),b=await NatureDSP.render(c,${JSON.stringify(layer)},${JSON.stringify(gen)},T),n=Math.round(${SEC}*sr),o=2*sr,v=new Int16Array(n*2);
      const L=b.getChannelData(0),R=b.getChannelData(1);
      for(let i=0;i<n;i++){v[2*i]=Math.max(-1,Math.min(1,L[o+i]))*32767;v[2*i+1]=Math.max(-1,Math.min(1,R[o+i]))*32767}
      let s='';const u=new Uint8Array(v.buffer);for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));
      return btoa(s)})()`;
    const r = await ev(expr), b64 = r.result?.result?.value;
    if (typeof b64 !== 'string') { console.error('描画に失敗:', spec, r.result?.exceptionDetails?.exception?.description); return }
    const pcm = Buffer.from(b64, 'base64'), hd = Buffer.alloc(44);
    hd.write('RIFF', 0); hd.writeUInt32LE(36 + pcm.length, 4); hd.write('WAVE', 8); hd.write('fmt ', 12); hd.writeUInt32LE(16, 16); hd.writeUInt16LE(1, 20); hd.writeUInt16LE(2, 22);
    hd.writeUInt32LE(44100, 24); hd.writeUInt32LE(44100 * 4, 28); hd.writeUInt16LE(4, 32); hd.writeUInt16LE(16, 34); hd.write('data', 36); hd.writeUInt32LE(pcm.length, 40);
    const f = join(outDir, `dsp_${layer}_${Object.values(gen).join('')}.wav`);
    writeFileSync(f, Buffer.concat([hd, pcm])); console.log('wrote', f);
  }));
  ws.close();
} finally { br.kill(); await sleep(500); try { rmSync(prof, { recursive: true, force: true }) } catch (e) {} }
