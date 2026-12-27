/* 合成音（信号処理）エンジン。録音は使わず、すべて計算で音を作る。
   AI 環境音ミキサー（ai/web/index.html）とブラウザ版（リポジトリ直下の index.html）の両方がこのエンジンを使う。
   ブラウザ版は 1 ファイルで動くよう、このファイルの中身を埋め込んでいる。ここを直したら tools/embed_dsp.py で埋め込み直す。
   音量・距離・広がり・残響はミキサー側でかけるので、ここでは音源だけを作る。
   使い方: const dsp = NatureDSP.create(audioContext); const e = dsp.make('rain', destNode);
           if(e.set) e.set(params); 再生中は NatureDSP.ticker で 50ms ごとに NatureDSP.pump(e, params, ctx.currentTime, 先読み秒数) を呼ぶ。 */
window.NatureDSP = (() => {
const gauss=()=>Math.sqrt(-2*Math.log(1-Math.random()))*Math.cos(2*Math.PI*Math.random());
const lerpAt=(a,z)=>{const i=Math.max(0,Math.min(a.length-1,z)),j=Math.floor(i),k=Math.min(a.length-1,j+1);return a[j]+(a[k]-a[j])*(i-j)}; // 表の値を、段階の途中（1.5 番目など）は直線でつないで読む
const R=Math.random,rr=(a,b)=>a+R()*(b-a),pick=a=>a[Math.floor(R()*a.length)];

// 1粒の泡の音。約 q 周期で 1/e に減衰し、減衰の速さの xi 倍で音程がわずかに上がる
const chirp=(f,q,xi,t)=>{const k=f*t;return Math.sin(2*Math.PI*k*(1+xi*k/q/2))*Math.exp(-k/q)*(1-Math.exp(-2.5*k))};
// 無数の泡が重なった水音を、1オクターブほどの帯ごとに作る。どの高さの泡も同じ周期数（約 2.5 周期）で消え、大きさの分布は 1/x の裾を持つ。左右の耳に届く時間も最大 0.13ms ずらす（高い音ほど左右に広がる）。
// ループの長さは帯ごとに変え、繰り返しが重ならないようにする
const BANDS=[[260,520,1500,.25],[520,1040,2400,.35],[1040,2080,3600,.55],[2080,4160,5000,.95],[4160,8320,5000,1],[8320,15500,5000,1]],WB={}; // [下限, 上限, 1秒あたりの泡の数, 左右の広がり]
function waterBands(sr){
 if(!WB[sr])WB[sr]=BANDS.map(([lo,hi,rate,wd],b)=>{const n=Math.floor(sr*(7.3+1.37*b)),L=new Float32Array(n),Rr=new Float32Array(n),m=Math.floor(rate*n/sr);
  // 先に 160 種類の泡の型を作り、時刻・大きさ・向きを変えて重ねる（1粒ずつ計算するより約6倍速い）
  const T=[...Array(160)].map((_,j)=>{const f=lo*Math.pow(hi/lo,(j+R())/160),q=rr(1.8,3.4),xi=rr(0,.15);return Float32Array.from({length:Math.ceil(4.5*q/f*sr)},(_,u)=>chirp(f,q,xi,u/sr))});
  const add=(D,v,i,g)=>{for(let u=0;u<v.length;u++){D[i]+=g*v[u];if(++i===n)i=0}};
  for(let j=0;j<m;j++){const v=pick(T),a=.2/(R()+.2)*(R()<.5?-1:1),th=(1+wd*rr(-1,1))*Math.PI/4,i=Math.floor(R()*n);
   add(L,v,i,a*Math.cos(th));add(Rr,v,(i+Math.round(rr(-1,1)*.00013*sr)+n)%n,a*Math.sin(th))}
  let e=0;for(let i=0;i<n;i++)e+=L[i]*L[i]+Rr[i]*Rr[i];e=.1/Math.sqrt(e/2/n);for(let i=0;i<n;i++){L[i]*=e;Rr[i]*=e} // 帯ごとの平均音量を -20 dBFS にそろえる
  return{n,L,R:Rr}});
 return WB[sr]}
// せせらぎの流れ方ごとの値。band: 帯ごとの音量 dB、pk: こもりの高さ、flu: 音量のゆらぎ dB、rate/f/lo/g/long: 近くの泡の数・中心の高さ・高さの下限・音量・長く響く泡の割合、
// glug/gf/gg: 「コポコポ」の頻度・高さ・音量、sp/sg: はねるしずくの数・音量、low/lf: 低い「ゴー」
const BROOK=[
 {band:[-34,-21,-17,-15,-18,-25],pk:900,flu:1.4,rate:60,f:1350,lo:480,g:.18,sp:4,sg:.35,long:.55,glug:1,gf:880,gg:.17,low:.01,lf:200},
 {band:[-22,-9,-6,-6,-10,-16],pk:800,flu:.7,rate:90,f:1200,lo:420,g:.42,sp:10,sg:1.1,long:.35,glug:.8,gf:760,gg:.32,low:.02,lf:200},
 {band:[-15,-4,-2,-3,-5,-12],pk:750,flu:.5,rate:110,f:1100,lo:360,g:.55,sp:8,sg:1.3,long:.2,glug:.5,gf:560,gg:.36,low:.08,lf:200},
 {band:[-6,-1,0,1,-1,-8],pk:600,flu:.5,rate:90,f:1000,lo:260,g:.5,sp:12,sg:1.6,long:.1,glug:.2,gf:380,gg:.35,low:.35,lf:240}];
// 流れの強さ（0〜3。途中の値は前後の段階を直線でつなぐ）と泡の音の高さの倍率から、使う値を求める
function brookAt(z,pitch){const o={};for(const k in BROOK[0])o[k]=k==='band'?BROOK[0].band.map((_,i)=>lerpAt(BROOK.map(b=>b.band[i]),z)):lerpAt(BROOK.map(b=>b[k]),z)*(k==='f'||k==='gf'||k==='pk'||k==='lo'?pitch:1);return o}

// 遠雷 1 回ぶんの波形を作る。ギザギザに折れた稲妻の道すじを 3 次元で作り、道すじの各点から出た衝撃波（N 字形の圧力波）が、
// 距離に応じた時間差で届くのを足し合わせる。道すじが聞く人に対して横向きの部分は音が一度に届いて「ドーン」、奥へ延びる部分は長く「ゴロゴロ」になる。
// 低い音しかないので 8kHz で計算し、再生時にブラウザが変換する
const TSR=8000;
function thunder(){
 const km=rr(3.5,8),pts=[],c0=340,step=2.5; // km: 稲妻までの水平距離
 // 道すじ: 向きを少しずつ変えながら進む（細かい折れ＋大きな折れ）
 const path=(x,y,z,dx,dy,dz,len,amp)=>{let bx=dx,by=dy,bz=dz,n=0,ux=dx,uy=dy,uz=dz;
  for(let d=0;d<len;d+=step){if(n--<=0){n=Math.floor(rr(6,60));ux=bx+.55*gauss();uy=by+.55*gauss();uz=bz+.35*gauss();const m=Math.hypot(ux,uy,uz)||1;ux/=m;uy/=m;uz/=m}
   x+=ux*step+.6*gauss();y+=uy*step+.6*gauss();z=Math.max(5,z+uz*step+.6*gauss());pts.push([x,y,z,amp])}
  return[x,y,z]};
 const az=rr(0,2*Math.PI),top=path(0,km*1000,5,0,0,1,rr(4000,6500),R()<.45?.35:1); // 地面から雲まで。落雷しない雲の中だけの放電も多いので、弱いときもある
 path(...top,Math.cos(az),Math.sin(az),0,rr(3000,8000),.8); // 雲の中を横へ延びる
 for(let i=0,m=Math.floor(rr(1,4));i<m;i++){const q=pts[Math.floor(R()*pts.length)],a=rr(0,2*Math.PI);path(q[0],q[1],q[2],Math.cos(a),Math.sin(a),rr(-.3,.2),rr(500,2500),rr(.25,.6))} // 枝分かれ
 let near=1e9,far=0;pts.forEach(q=>{q[4]=Math.hypot(q[0],q[1],q[2]);near=Math.min(near,q[4]);far=Math.max(far,q[4])});
 const tail=5,n=Math.ceil(((far-near)/c0+tail)*TSR),D=[new Float32Array(n),new Float32Array(n)];
 // 衝撃波が通り過ぎる長さ。遠くまで伝わるほど延びて低い音になる
 const T0=.011*Math.pow(near/3500,.25)*rr(.85,1.25),NW=[.75,.9,1.05,1.25,1.5].map(k=>{const m=Math.round(T0*k*TSR);return Float32Array.from({length:m},(_,i)=>{const u=i/(m-1);return(1-2*u)*Math.min(1,u*12,(1-u)*12)})});
 const strokes=[[0,1]];while(strokes.length<4&&R()<.5)strokes.push([strokes[strokes.length-1][0]+rr(.04,.12),rr(.3,.8)]); // 同じ道すじを続けて流れる放電
 pts.forEach(q=>{const pan=Math.max(-1,Math.min(1,q[0]/q[4]*1.3)),w=pick(NW),t=(q[4]-near)/c0;
  strokes.forEach(([dt,sa])=>{for(let e=0;e<4;e++){ // e=0 は直接届く音、ほかは空気のむら・山・地面で散って遅れて届く音
    const lag=e?-Math.log(1-R())*1.1:0;if(lag>tail-.2)continue;const a=q[3]*sa*(near/q[4])*(e?.42*(R()<.5?-1:1)*Math.exp(-lag/2.5):1),pn=e?rr(-1,1):pan;
    for(let ch=0;ch<2;ch++){const g=a*Math.sqrt((1+(ch?pn:-pn)*.8)/2),d=D[ch];let i=Math.floor((t+dt+lag+(ch?-1:1)*pn*.0004)*TSR)+4;for(let u=0;u<w.length&&i<n;u++,i++)d[i]+=g*w[u]}}})});
 // 空気に吸われて高い音が減る（遠いほど低い音だけが残る）
 const k=1-Math.exp(-2*Math.PI*(1100/(near/1000))/TSR),rise=rr(.05,.7)*TSR,h=1-Math.exp(-2*Math.PI*22/TSR);
 D.forEach(d=>{let a=0,b=0,l=0;for(let i=0;i<n;i++){a+=k*(d[i]-a);b+=k*(a-b);l+=h*(b-l);d[i]=(b-l)*Math.min(1,i/rise,(n-i)/(1.5*TSR))}});
 // いちばん大きい 1 秒の平均音量を約 -15 dBFS にそろえ、飛び出した山は丸める（大きな音でも音割れせず、小さなスピーカーでも聞こえやすい）
 let mx=0;for(let k=0;k<n;k+=TSR/4){let e=0;for(let i=k;i<Math.min(n,k+TSR);i++)e+=D[0][i]**2+D[1][i]**2;mx=Math.max(mx,e/2/TSR)}
 const z=1/(2.2*Math.sqrt(mx));D.forEach(d=>{for(let i=0;i<n;i++)d[i]=.4*Math.tanh(d[i]*z)});
 return{D,n,km}}

// 鳥の声: 1 節を「音のかけら」の並びで表し、波形にする。かけらは [時刻 秒, 高さ Hz, 強さ dB] の点をつないだ曲線。
// 鳥のさえずりの多くは倍音のほとんどない笛の音なので、高さと強さの動きだけで種類の特徴が決まる。
// かけらには声色もつけられる。h: 2 倍音から順の強さ、am: [うなる速さ Hz, 深さ]（のどを震わせる声）、n: ざらつき
const tone=(q,v)=>Object.assign(q,v);
function sing(sr,notes){
 let T=0;notes.forEach(q=>T=Math.max(T,q[q.length-1][0]));const n=Math.ceil((T+.02)*sr),d=new Float32Array(n);
 notes.forEach(q=>{const H=q.h||[.008],am=q.am,ns=q.n||0;let pa=R()*6.28,j1=0,jn=0;const a=q[0][0],b=q[q.length-1][0],i0=Math.floor(a*sr),i1=Math.min(n,Math.ceil(b*sr));let ph=R()*6.28,k=0,lf=Math.log(q[0][1]),jf=0,ja=0;
  for(let i=i0;i<i1;i++){const t=i/sr;while(k<q.length-2&&t>=q[k+1][0])k++;const u=Math.max(0,Math.min(1,(t-q[k][0])/(q[k+1][0]-q[k][0])));
   lf+=(Math.log(q[k][1])*(1-u)+Math.log(q[k+1][1])*u-lf)*.03; // 折れ目を 1ms ほどでなめらかにする
   jf+=(gauss()-jf)*.004;ja+=(gauss()-ja)*.002; // 息づかいによる、わずかな高さと強さのゆらぎ
   ph+=6.283185*Math.exp(lf)*(1+.02*jf)/sr;
   let w=Math.sin(ph),g=1+1.5*ja;for(let m=0;m<H.length;m++)w+=H[m]*Math.sin((m+2)*ph);
   if(am){pa+=6.283185*am[0]*(1+3*jf)/sr;g*=1+am[1]*Math.cos(pa)}if(ns){j1+=(gauss()-j1)*.04;jn+=(j1-jn)*.04;g*=Math.max(.2,1+ns*9.9*jn)}
   d[i]+=Math.pow(10,(q[k][2]*(1-u)+q[k+1][2]*u)/20)*g*Math.min(1,(t-a)/.004,(b-t)/.006)*w}});
 return d}
// かけら q の時刻を t0 だけずらし、時間を s 倍、高さを f 倍、強さを a dB 足す
const put=(q,t0,f=1,s=1,a=0)=>Object.assign(q.map(p=>[t0+p[0]*s,p[1]*f,p[2]+a]),{h:q.h,am:q.am,n:q.n});
// 鳥ごとの歌。関数は 1 羽ぶんの個性（持ち歌・声の高さ）を決めて {next()} を返す。i は何羽目か。lv は声の大きさ、far は聞こえる距離の倍率。next() は次の節の「音のかけら」と、歌い終わりから次までの秒数を返す
const BIRD={
 // ウグイス: 1 羽が 2〜4 種類の持ち歌を持つ。長い笛 1 本で始まる歌（ホーホケキョ）と、低く短い笛を重ねて始まる歌があり、同じ歌は続けない。
 // 前半の笛の高さは毎回変わり、後半の節回しは毎回ほぼ同じ（Momose 1999）
 'ウグイス'(){
  const own=()=>{const f=[...Array(4)].map(()=>rr(.95,1.06)),t=rr(.92,1.1);return{f,t}}, // 1 つの歌の、その鳥なりの節回し
   pt=(q,t0,o,i)=>put(q,t0,o.f[i],o.t);
  const HO=[[0,1700,-9],[.018,1240,-4],[.042,1830,-4],[.078,1590,-7],[.1,1700,-15]],KE=[[.15,2380,-7],[.163,2220,0],[.195,2000,-2],[.225,1890,-6],[.25,1880,-16]],
   KYO=[[.303,1430,-4],[.317,1560,-3],[.33,2400,-3],[.345,3850,-4],[.35,3700,-9],[.362,1850,-6],[.385,1130,-8],[.395,1090,-18]],
   KE2=[[.15,2950,-8],[.165,2650,-2],[.185,2300,-3],[.205,2250,-12]],BE=[[.235,1900,-6],[.255,1650,-3],[.28,1960,-8]],
   La=[[0,3000,-8],[.014,2400,-1],[.027,2150,0],[.04,2500,-2],[.056,3750,-7]],Lb=[[.115,1700,-6],[.133,1930,-1],[.15,1980,-1],[.168,1300,-4],[.19,1250,-8],[.215,1240,-20]];
  const whistle=(f,L)=>[[0,f*1.01,-46],[.12,f*1.005,-22],[.45*L,f*.99,-13],[.82*L,f*1.025,-8],[.97*L,f,-7],[L,f*.985,-14]];
  const high=(o,ex)=>{const f=Math.max(1150,Math.min(2150,1515+320*gauss())),L=rr(.8,1.25),t=L+rr(.015,.035);
   return ex?[whistle(f,L),pt(HO,t,o,0),pt(KE2,t,o,1),pt(BE,t,o,2),pt(KYO,t+.02,o,3)]:[whistle(f,L),pt(HO,t,o,0),pt(KE,t,o,1),pt(KYO,t,o,3)]};
  const low=o=>{const f=877*rr(.92,1.1),n=Math.floor(rr(4,7)),q=[];for(let i=0;i<n;i++){const a=-24+14*(i+1)/n;q.push([[i*.158,f*1.02,a-26],[i*.158+.028,f*1.012,a-3],[i*.158+.06,f,a],[i*.158+.1,f*.99,a-3],[i*.158+.122,f*.985,a-20]])}
   const t=n*.158+.03;return[...q,pt(La,t,o,0),pt(Lb,t,o,1)]};
  // 谷渡り（警戒の声「ケキョケキョケキョ…」）: 3 つの音の組を、間隔を少しずつ延ばしながら繰り返す
  const trill=()=>{const q=[],n=Math.floor(rr(8,20));let t=0,P=.27;for(let i=0;i<n;i++){const a=-5-6*Math.pow(i/n,2),k=1-.03*i/n;
    q.push([[t,2570*k,a-5],[t+.018,2650*k,a-1],[t+.05,2490*k,a-9]],[[t+.085*P/.28,2330*k,a-7],[t+.1*P/.28,2080*k,a-2],[t+.13*P/.28,1720*k,a-10]],[[t+.175*P/.28,2440*k,a-3],[t+.195*P/.28,2370*k,a],[t+.228*P/.28,2190*k,a-9]]);t+=P*rr(.97,1.03);P*=1.022}
   return q};
  const o=[own(),own(),own()],rep=[()=>high(o[0],false),()=>low(o[1])];if(R()<.7)rep.push(()=>high(o[2],true));let last=-1;
  return{next(){if(R()<.035)return[trill(),rr(8,16)];let k;do{k=Math.floor(R()*rep.length)}while(k===last||(k===1&&R()<.35));last=k;return[rep[k](),rr(4,7)-2.5*Math.log(1-R())]}}},
 // カッコウ: 短く山なりの「カッ」と、少し低く平らな「コウ」。1〜2 秒おきに 10 回から 20 回あまり続け、しばらく黙る
 'カッコウ'(){const f=rr(.84,1.02),h=[.014,.012],KA=tone([[0,650,-26],[.012,705,-12],[.03,765,-1],[.045,783,0],[.06,745,-5],[.075,705,-16],[.088,690,-28]],{h}),
   KO=tone([[0,628,-24],[.02,633,-8],[.045,637,-1],[.09,642,0],[.14,650,-1],[.19,651,-2],[.215,648,-7],[.245,640,-24]],{h});
  let n=0,P=1.5;return{lv:1,far:1.5,next(){if(n<=0){n=Math.floor(rr(9,24));P=rr(1.25,1.95)}n--;const g=f*rr(.992,1.008),q=R()<.03?[put(KA,0,g*1.2),put(KA,.17,g*1.14),put(KO,.36,g)]:[put(KA,0,g),put(KO,.275,g)]; // まれに「カッカッコウ」。最初の音が高くなる
   return[q,n>0?P*rr(.92,1.12)-.52:rr(10,30)]}}},
 // シジュウカラ: 「ツ」（低く、すり上がる）と「ピ」（高く、2 つの声が同時に鳴る）の組を、間をあけずに 3〜8 回くり返す。1 羽が数種類の持ち歌を持ち、同じ歌をしばらく続けてから次の歌に替える
 'シジュウカラ'(){
  const TU=[[[0,2700,-26],[.03,3100,-17],[.05,3500,-7],[.07,3850,-1],[.09,4040,0],[.105,4180,-6],[.115,4500,-13],[.122,4650,-26]],[[.093,4030,-8],[.11,3870,-9],[.135,3660,-22]]],
   PI=[[[0,7700,-26],[.01,7950,-13],[.025,7850,-12],[.045,7500,-11],[.065,7150,-12],[.085,6850,-15],[.1,6700,-24]],[[.07,6450,-20],[.095,6850,-12],[.12,6880,-14],[.15,6850,-26]],[[.045,6000,-22],[.06,5500,-11],[.075,5150,-12],[.09,5050,-15],[.11,5300,-13],[.13,5650,-24]]];
  const both=(A,t,f,s,a)=>A.map(q=>put(q,t,f,s,a)),v=rr(.95,1.05);
  // 持ち歌: 測った「ツピ」を元に、並び（ツピ・ツツピ・ピツ）と高さ・速さを変えて作る
  const own=k=>{const f=v*rr(.92,1.08),s=rr(.88,1.12);return[t=>[[...both(TU,t,f,s,0),...both(PI,t+.19*s,f,s,2)],.44*s],
   t=>[[...both(TU,t,f*1.08,s*.7,-3),...both(TU,t+.13*s,f*1.08,s*.7,-2),...both(PI,t+.27*s,f*.92,s*1.1,2)],.53*s],
   t=>[[...both(PI,t,f*.86,s*.9,1),...both(TU,t+.17*s,f*.9,s*1.15,0)],.4*s]][k]};
  const rep=[own(0),own(1),own(2)];let k=Math.floor(R()*3),n=Math.floor(rr(5,14));
  return{lv:.5,far:1,next(){if(n--<=0){k=(k+1+Math.floor(R()*2))%3;n=Math.floor(rr(5,14))}let t=0;const q=[],m=Math.floor(rr(3,8));for(let i=0;i<m;i++){const[p,d]=rep[k](t);const a=i?0:-5;p.forEach(x=>q.push(a?put(x,0,1,1,a):x));t+=d*rr(.99,1.01)} // 出だしは少し弱い
   return[q,R()<.12?rr(10,22):rr(1.8,4.5)]}}},
 // キジバト: 「デ・デー」と、澄んだ低い「ポッ・ポー」を約 1.9 秒の周期でくり返し、ふいに鳴きやむ
 'キジバト'(){const f=rr(.93,1.07),S=rr(.95,1.08),g={h:[.05,.03]},c={h:[.22,.1,.04]},
   A=tone([[0,565,-20],[.03,556,-3],[.07,550,0],[.1,535,-2],[.14,492,-7],[.17,480,-20]],g),B=tone([[0,540,-22],[.035,550,-4],[.09,552,-1],[.18,546,-1.5],[.26,540,-3],[.31,534,-8],[.34,528,-24]],g),
   C=tone([[0,370,-20],[.02,430,-7],[.045,447,-3],[.08,433,-3],[.12,432,0],[.18,431,-1],[.22,427,-7],[.25,360,-26]],c),D=tone([[0,384,-18],[.03,431,-2],[.08,428,0],[.12,410,-3],[.18,403,-4],[.24,392,-5],[.3,384,-6],[.34,376,-13],[.37,345,-28]],c);
  let n=0;return{lv:.6,far:1.1,next(){const first=n<=0;if(first)n=Math.floor(rr(5,14));n--;const p=f*rr(.992,1.008),a=(first?-5:0)+rr(-1.2,.6),s=S*rr(.985,1.015),q=[put(A,0,p,s,a),put(B,.28*s,p,s,a),put(C,.96*s,p,s,a),put(D,1.36*s,p,s,a)];
   if(n>0)return[q,(1.9-1.75)*s];return[R()<.5?q:q.slice(0,2),rr(9,26)]}}},
 // フクロウ: 「ゴッホウ」と鳴き、3.6 秒ほど間をおいて「ゴロスケゴッホウ」と続ける。2 羽目は、低くかすれた声の雌
 'フクロウ'(i){const fem=i%2===1,f=fem?rr(.8,.87):rr(.95,1.04),v=fem?{h:[.09,.05,.03],n:.15,am:[58,.1]}:{h:[.012,.006]},T=q=>tone(q,v),
   Q=[T([[0,400,-26],[.03,487,-7],[.06,514,-2],[.09,513,0],[.12,480,-5],[.148,425,-20]]),T([[.153,412,-20],[.185,470,-1],[.215,478,0],[.25,455,-3],[.29,437,-2],[.325,422,-6],[.36,401,-11],[.41,370,-28]])],
   S=[T([[0,384,-24],[.03,490,-5],[.07,514,0],[.12,514,0],[.15,481,-3],[.185,420,-20]]),T([[.31,385,-28],[.34,398,-12],[.37,396,-14],[.4,390,-22]]),T([[.402,398,-20],[.43,470,-4],[.47,491,0],[.505,474,-2],[.54,440,-12],[.565,400,-26]]),T([[.65,370,-26],[.69,391,-13],[.73,394,-15],[.78,379,-28]])];
  return{lv:.75,far:1.5,next(){const p=f*rr(.99,1.01),t=3.58*rr(.94,1.06);return[[...Q.map(q=>put(q,0,p)),...S.map(q=>put(q,t,p))],rr(12,27)]}}}
};

function create(c){
 const N={};
 const G=v=>{const g=c.createGain();g.gain.value=v;return g};
 const F=(type,f,q=.7)=>{const x=c.createBiquadFilter();x.type=type;x.frequency.value=f;x.Q.value=q;return x};
 const chain=(...n)=>{for(let i=0;i<n.length-1;i++)n[i].connect(n[i+1]);return n[n.length-1]};

 function noiseBuf(kind,sec){
  const sr=c.sampleRate,n=Math.floor(sr*sec),f=2048,b=c.createBuffer(1,n,sr),d=b.getChannelData(0);
  let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0,l=0;
  for(let i=0;i<n;i++){const w=R()*2-1;
   if(kind==='white')d[i]=w*.5;
   else if(kind==='pink'){b0=.99886*b0+w*.0555179;b1=.99332*b1+w*.0750759;b2=.969*b2+w*.153852;b3=.8665*b3+w*.3104856;b4=.55*b4+w*.5329522;b5=-.7616*b5-w*.016898;d[i]=(b0+b1+b2+b3+b4+b5+b6+w*.5362)*.11;b6=w*.115926}
   else{l=(l+.02*w)/1.02;d[i]=l*3.5}}
  for(let i=0;i<f;i++){const a=i/f;d[i]=d[i]*a+d[n-f+i]*(1-a)} // ループ継ぎ目のクロスフェード
  return{b,end:(n-f)/sr}}
 ['white','pink','brown'].forEach(k=>N[k]=noiseBuf(k,6));
 function src(kind,t=0){const s=c.createBufferSource(),z=N[kind];s.buffer=z.b;s.loop=true;s.loopEnd=z.end;s.start(t,R()*z.end*.95);return s}
 function st(kind,t=0){const m=c.createChannelMerger(2),a=src(kind,t),b=src(kind,t);a.connect(m,0,0);b.connect(m,0,1);m.halt=x=>{a.stop(x);b.stop(x)};return m}
 function mk(sec,fn){const sr=c.sampleRate,n=Math.ceil(sr*sec),b=c.createBuffer(1,n,sr),d=b.getChannelData(0);let pk=0;
  for(let i=0;i<n;i++){d[i]=fn(i/sr);pk=Math.max(pk,Math.abs(d[i]))}if(pk>0)for(let i=0;i<n;i++)d[i]/=pk;
  const fo=Math.min(64,n>>2);for(let i=0;i<fo;i++)d[n-1-i]*=i/fo;return b}
 function shot(b,t,gain,dest,rate=1,pan=rr(-.85,.85)){const s=c.createBufferSource();s.buffer=b;s.playbackRate.value=rate;chain(s,G(gain),aim(dest,pan));s.start(t)}
 function poi(o,rate,t0,t1,fn){if(rate<=0){o.h=t1;return}const s=Math.max(t0,o.h||0);
  if(o.r!==rate||!(o.nt>=s)){o.nt=s-Math.log(1-R())/rate;o.r=rate}
  while(o.nt<t1){fn(o.nt);o.nt-=Math.log(1-R())/rate}o.h=t1}
 function room(sec,tau){ // 小部屋の響き（初期反射＋短い残響、高域は早く減衰）
  const sr=c.sampleRate,n=Math.floor(sr*sec),b=c.createBuffer(2,n,sr);
  for(let ch=0;ch<2;ch++){const d=b.getChannelData(ch);let lp=0;
   for(let i=0;i<n;i++){const t=i/sr,k=Math.exp(-t/.03);lp+=((R()*2-1)-lp)*(.08+.5*k);d[i]=lp*Math.exp(-t/tau)*.6}
   for(let j=0;j<7;j++){const i=Math.floor(sr*rr(.004,.03));d[i]+=rr(.25,.6)*(R()<.5?-1:1)}}
  return b}
 // 音程のない短いノイズの破裂（減衰の時定数 0.8〜80ms を 20 段階 × 3 種類）。粒の音はこれをフィルターで削って作る
 const BT=[...Array(20)].map((_,i)=>.0008*Math.pow(100,i/19)),BU=BT.map(tau=>[0,1,2].map(()=>mk(Math.min(.5,tau*7+.001),t=>(R()*2-1)*Math.exp(-t/tau)*Math.min(1,t/.0002))));
 function burst(t,type,f,Q,tau,gain,pan,dest,dir){
  const i=Math.max(0,Math.min(19,Math.round(19*Math.log(tau/.0008)/Math.log(100)))),s=c.createBufferSource(),x=c.createBiquadFilter();
  s.buffer=pick(BU[i]);s.playbackRate.value=rr(.9,1.1);x.type=type;x.frequency.value=Math.min(f,c.sampleRate*.45);x.Q.value=Q;
  chain(s,x,G(gain*Math.sqrt(.002/BT[i])),aim(dest,pan,dir));s.start(t)} // 長い破裂ほどエネルギーが大きいので、そろえる
 // ---- 聞こえ方の切り替え ----
 // ステレオ: 左右の音量差だけで位置をつける。立体（イヤホン・ヘッドホン用）: 音の来る方向ごとに、両耳への届き方の違い（頭部伝達関数）をつける。
 // 立体の計算は重いので、音の粒ごとではなく方向ごとに 1 つだけ作り（spot）、同じ方向の音をまとめて通す。
 // 方向は [正面から右回りの角度, 見上げる角度]。stage(o,dest,map) は、dest へ入る音を立体にできるようにする。map は左右の位置（-1〜1）を方向に直す関数
 function stage(o,dest,map){const s=dest.stage={on:false,map,dest,spots:{},seats:[],sum:null};o.stages.push(s);return dest}
 const ear=(cx,[a,e],to)=>{const h=cx.createPanner(),A=a*Math.PI/180,E=e*Math.PI/180;h.panningModel='HRTF';h.rolloffFactor=0; // 距離による変化は音源の側でつけてある
  h.positionX.value=Math.sin(A)*Math.cos(E);h.positionY.value=Math.sin(E);h.positionZ.value=-Math.cos(A)*Math.cos(E);h.connect(to);return h};
 const flatten=(cx,to)=>{const p=cx.createBiquadFilter(),h=cx.createBiquadFilter();p.type='peaking';p.frequency.value=240;p.Q.value=.6;p.gain.value=-5.5;h.type='highshelf';h.frequency.value=7500;h.gain.value=2.5;p.connect(h);h.connect(to);return p}; // 全方向の平均で見た音色の変化（低い音のこもり）を打ち消す。方向による違いは残る
 function spot(s,[a,e]){a=((a+179)%360+360)%360-179;const k=a+','+e;s.sum=s.sum||flatten(c,s.dest);return s.spots[k]=s.spots[k]||ear(c,[a,e],s.sum)}
 // 鳴り続ける雑音は、dirs の各方向から別々の雑音が届いた音を先に 1 回だけ計算しておき、輪にして再生する（鳴らしながら計算するより、ずっと軽い）
 const FD={};
 function field(kind,dirs){const k=kind+dirs.join('|');return FD[k]=FD[k]||(()=>{const z=N[kind],sr=c.sampleRate,n=Math.round(z.end*sr),oc=new OfflineAudioContext(2,n*2,sr),to=flatten(oc,oc.destination);
   dirs.forEach(d=>{const x=oc.createBufferSource();x.buffer=z.b;x.loop=true;x.loopEnd=z.end;x.connect(ear(oc,d,to));x.start(0,R()*z.end*.95)});
   return oc.startRendering().then(b=>{const o=c.createBuffer(2,n,sr);[0,1].forEach(i=>o.copyToChannel(b.getChannelData(i).subarray(n),i));return FD[k].buf=o})})()} // 1 周目は響きの立ち上がりを含むので、2 周目を使う（継ぎ目なくつながる）
 function aim(dest,pan,dir){const s=dest.stage;if(s&&s.on)return spot(s,dir||s.map(pan)); // 短い音のつなぎ先
  return panTo(pan,dest)}
 // 鳴り続ける音: ステレオの経路 flat と立体の経路 deep を、初めて使うときに作り、切り替えではなめらかに入れ替える。
 // end は鳴り終わる時刻。need は先に計算しておく雑音 [種類, 方向] で、できるまではステレオのまま鳴らす
 function both(next,flat,deep,{end=Infinity,need}={}){const s=next.stage,q={end,f:null,d:null,ok:!need};
  q.go=(on,at)=>{if(on&&!q.ok){if(!q.f)q.go(false,true);q.wait=Promise.all(need.map(a=>field(...a))).then(()=>{q.ok=true;if(s.on)q.go(true)});return}
   if(on&&!q.d)q.d=deep(s);if(!on&&!q.f)q.f=flat();
   [[q.f,on?0:1],[q.d,on?1:0]].forEach(([a,x])=>a&&a.forEach(g=>{if(at)g.gain.value=x;else g.gain.setTargetAtTime(x,c.currentTime,.05)}))};
  s.seats=s.seats.filter(x=>x.end>c.currentTime);s.seats.push(q);q.go(s.on,true);return q}
 const pass=(n,to,ch)=>{const g=G(0);if(ch===undefined)n.connect(g);else n.connect(g,ch);g.connect(to);return g};
 const panTo=(x,to)=>{const p=c.createStereoPanner();p.pan.value=x;p.connect(to);return p};
 // 1 か所から出る音
 const seat=(n,next,pan,dir,end)=>both(next,()=>[pass(n,panTo(pan,next))],s=>[pass(n,spot(s,dir||s.map(pan)))],{end});
 // 左右 2ch の音。立体では左と右をそれぞれの方向に置く
 const wide=(n,next,dirs,end)=>both(next,()=>[pass(n,next)],s=>{const x=c.createChannelSplitter(2);n.connect(x);return dirs.map((d,i)=>pass(x,spot(s,d),i))},{end});
 // 鳴り続ける雑音 n。立体では dirs の各方向から届く雑音に替える。lv はそのときの倍率
 const from=(kind,dirs,lv,to)=>{const b=FD[kind+dirs.join('|')].buf,x=c.createBufferSource();x.buffer=b;x.loop=true;x.start(0,R()*b.duration*.95);return pass(chain(x,G(lv)),to)};
 const bed=(n,kind,next,dirs,lv)=>both(next,()=>[pass(n,next)],()=>[from(kind,dirs,lv,next)],{need:[[kind,dirs]]});
 const AROUND=[[-45,15],[45,15],[-135,15],[135,15]];
 // 出力 out（ゲイン K）→ dest。残響へ送る send はミキサー側にあるので、ここでは接続しない
 function layer(K,dest){const o={K,stages:[]};o.out=G(K);o.bus=G(1);o.bus.connect(o.out);o.out.connect(dest);o.send=G(0);return o}

 const MAKE={
  wave(dest){const o=layer(1.1,dest),lim=c.createDynamicsCompressor();
   o.bus.disconnect();o.bus.connect(lim);lim.connect(o.out);lim.threshold.value=-15;lim.knee.value=6;lim.ratio.value=8;lim.attack.value=.002;lim.release.value=.2;
   // 途切れない「遠くの波」: 低すぎる音と高すぎる音を落としたノイズ。左右は半分ほど共通
   const fg=G(0),fh=F('highpass',160,.5),fl=F('highshelf',1800);fl.gain.value=-11;chain(fh,fl,fg,o.bus);const fs=G(1);st('pink').connect(fs);src('pink').connect(fs);
   stage(o,o.bus,x=>[Math.round(x*2)*38,0]);stage(o,fh);bed(fs,'pink',fh,[[-76,0],[-38,0],[38,0],[76,0]],1); // 立体では、海は正面に左右いっぱい
   const rg=G(0);chain(src('brown'),F('lowpass',160),rg,o.bus);
   // 大きな波が重なった瞬間に音割れしないよう、強い音だけなめらかに抑える（ふだんの音量では素通し）
   let lt=null,x1=0,x2=0,cl=[]; // cl: 泡・小石・しぶきなど、粒の群れ
   o.set=p=>{rg.gain.setTargetAtTime(.03+.16*p.size*p.size,c.currentTime,.5)};
   o.tick=(t0,t1,p)=>{const dt=lt===null?0:Math.min(1,Math.max(0,t0-lt));lt=t0;
    x1+=-x1/5*dt+Math.sqrt(2*dt/5)*gauss();x2+=-x2/40*dt+Math.sqrt(2*dt/40)*gauss();
    fg.gain.setTargetAtTime((.022+.085*p.size)*Math.pow(10,2.5*x1/20),t0,.4);fl.frequency.setTargetAtTime(1300+1500*p.size,t0,1);
    if(!(o.nx>=t0))o.nx=t0+rr(0,.8);
    while(o.nx<t1){wave(o.nx,p,Math.pow(10,Math.min(2.5,3*x2+rr(-4,1.5))/20),rr(-.35,.35),1);o.nx+=p.period*(p.shore==='岩場'?rr(.4,1.3):rr(.6,1.35))} // 主役の波。大きい波が続く時間帯がある（x2）
    if(!(o.ny>=t0))o.ny=t0+rr(1,4);
    while(o.ny<t1){wave(o.ny,p,rr(.2,.42),(R()<.5?-1:1)*rr(.4,.7),.55);o.ny+=p.period*rr(.4,1)} // 脇で崩れる小さな波
    cl=cl.filter(k=>k.b>t0);cl.forEach(k=>{const e=Math.min(t1,k.b);if(e>k.a)poi(k,k.rate,Math.max(t0,k.a),e,u=>{const q=(u-k.a)/(k.b-k.a);if(R()<k.env(q))k.fn(u,q)})})};
   // 泡の半径（mm）: 砕波の泡の分布（1.5mm 未満は r^-3/2、それ以上は r^-10/3）。音の高さは半径に反比例（ミンナルトの式）
   function bubble(t,g,pan,lo=.35,hi=5){let r,n=0;do{r=lo*Math.pow(hi/lo,R())}while(++n<20&&R()>(r<1.5?Math.pow(r/lo,-.5):Math.pow(1.5/lo,-.5)*Math.pow(r/1.5,-7/3)));
    burst(t,'bandpass',Math.min(14000,3260/r),2.2,.0012+.0025*r,g*Math.pow(r,.6),pan,o.bus)}
   function wave(t,p,k,pan,bright){
    const rock=p.shore==='岩場',peb=p.shore==='小石の浜',z=p.size,A=(.12+.75*z)*k,up=rock?rr(.8,1.8):rr(1.6,3)*(.7+.5*z),W=rr(1.1,2)*(.6+.8*z)*(rock?.6:1);
    const dir=R()<.5?-1:1,run=rr(.5,1.6)*(rock?.4:1); // 岸沿いに砕けていく向きと時間
    [-1,0,1].forEach((d,i)=>{const s0=t+(d*dir+1)/2*run,cr=s0+up,a=A*rr(.6,1)*(d?.75:1),hi=bright*(1.1-.7*z),pn=G(1),end=cr+W+9;seat(pn,o.bus,Math.max(-.95,Math.min(.95,pan+d*.7)),null,end);
     const n=src('pink',s0),f=F('lowpass',500,.4),g=G(0);chain(n,F('highpass',rock?90:170,.5),f,g,pn);
     g.gain.setValueAtTime(.0001,s0);g.gain.exponentialRampToValueAtTime(.22*a,s0+up*.55);g.gain.exponentialRampToValueAtTime(a,cr);g.gain.setTargetAtTime(.4*a,cr+.15,rock?.35:.7);g.gain.setTargetAtTime(0,cr+W,1.1+.6*z);
     const top=(1500+3800*Math.min(1,.4+a))*bright*(1.15-.65*z);f.frequency.setValueAtTime(450,s0);f.frequency.exponentialRampToValueAtTime(900+500*z,s0+up*.7);f.frequency.exponentialRampToValueAtTime(top,cr+.1);f.frequency.setTargetAtTime(top*.45,cr+.5,1.4);
     const w=src('white',s0),h=F('bandpass',rr(4200,6000)*(.6+.4*bright),.35),wg=G(0);chain(w,h,wg,pn); // 駆け上がる水の「シャー」と、引き波の「スー」
     wg.gain.setValueAtTime(0,cr-.35);wg.gain.linearRampToValueAtTime(.2*a*hi,cr+.25);wg.gain.setTargetAtTime(.06*a*hi,cr+.4,.8);
     if(!rock){wg.gain.setTargetAtTime((peb?.13:.09)*a*hi,cr+W+.6,.5);}wg.gain.setTargetAtTime(0,cr+W+(rock?.3:2.2),.9);
     n.stop(end);w.stop(end);
     if(rock&&d===0&&z>.3){const m=src('brown',s0),mg=G(0);chain(m,F('lowpass',140+80*R(),.8),mg,pn);mg.gain.setValueAtTime(0,cr-.03);mg.gain.linearRampToValueAtTime(1.1*a*z,cr+.02);mg.gain.setTargetAtTime(0,cr+.06,.22);m.stop(cr+3)}}); // 岩に当たる「ドーン」
    const c0=t+run/2+up,wide=()=>Math.max(-.95,Math.min(.95,pan+rr(-.7,.7)));
    if(bright===1)cl.push({a:c0,b:c0+W+3,rate:60+110*z,env:q=>Math.min(1,q*8)*Math.pow(1-q,1.6),fn:u=>bubble(u,.05*A*rr(.3,1),wide())}); // 泡がはじける「シュワシュワ」
    if(z<.3&&bright===1)cl.push({a:c0-.3,b:c0+1.4,rate:9,env:q=>1-q,fn:u=>burst(u,'bandpass',rr(350,1100),4,rr(.012,.03),.35*A*rr(.2,1),wide(),o.bus)}); // 凪の「ちゃぷ」
    if(peb)cl.push({a:c0+W*.7,b:c0+W+3.4,rate:90+150*z,env:q=>Math.pow(Math.sin(Math.PI*Math.min(1,q*1.05)),1.3), // 引き波で小石がぶつかる音。小さい石ほど高い音
     fn:u=>{const d=rr(.6,3.2);burst(u,'bandpass',7500/Math.sqrt(d)/d*rr(.8,1.25)+900,2.2,.0009+.0011*d,.5*A*Math.pow(R(),2.2)*Math.sqrt(d),wide(),o.bus)}});
    if(rock){cl.push({a:c0+.1,b:c0+1.9,rate:50+90*z,env:q=>Math.pow(1-q,1.5),fn:u=>burst(u,'bandpass',rr(1200,5500),.9,rr(.002,.008),.17*A*Math.pow(R(),2),wide(),o.bus)}); // しぶきが落ちる音
     cl.push({a:c0+1.2,b:c0+5,rate:9,env:q=>1-q*.7,fn:u=>burst(u,'bandpass',rr(260,850),5,rr(.015,.04),.2*A*Math.pow(R(),1.5),wide(),o.bus)})}} // すき間の「ゴボゴボ」
   return o},

  wind(dest){const o=layer(.9,dest);
   // まず風速 U(t) を作り、左・中央・右の3か所を時間差で通り過ぎさせる。それぞれの場所で、風速に応じた音を鳴らす
   const lg=G(0);chain(src('brown'),F('lowpass',110),lg,o.bus); // 風圧の低い音
   // 立体では後ろにも3か所を足して（rear）まわり全体から鳴らし、6か所にしたぶん1か所の大きさを下げる
   stage(o,o.bus);const mkp=([x,az],rear)=>{const pn=G(1),D=[[az,0]];
    const b=F('bandpass',500,.6),bg=G(0);chain(b,bg,pn); // 風が枝葉や壁を抜ける「ゴー」「ザー」
    const h=F('bandpass',5200,.45),hg=G(0);chain(h,F('lowpass',8500,.5),hg,pn); // 葉先・草の擦れる「サー」
    both(o.bus,()=>rear?[]:[pass(src('pink'),b),pass(src('white'),h),pass(pn,panTo(x,o.bus))],()=>[from('pink',D,.71,b),from('white',D,.71,h),pass(pn,o.bus)],{need:[['pink',D],['white',D]]});
    return{x,az,rear,b,bg,h,hg,c:{}}},PT=[[-.7,-60],[0,0],[.7,60]].map(q=>mkp(q));
   o.turn=on=>{if(on&&PT.length<4)PT.push(...[[-.7,-120],[0,180],[.7,120]].map(q=>mkp(q,true)))};
   // 家の外: すき間風の笛。細い帯域のノイズなので、純粋な音程にはならない
   const WH=[[430,-.35,-135],[690,.4,45]].map(([f,x,az])=>{const b1=F('bandpass',f,22),b2=F('bandpass',f,22),g=G(0),D=[[az,0]];chain(b1,b2,g);both(o.bus,()=>[pass(src('white'),b1),pass(g,panTo(x,o.bus))],()=>[from('white',D,1,b1),pass(g,o.bus)],{need:[['white',D]]});return{f,b1,b2,g,x:0}});
   const ou=[[.7,.35],[3.5,.85],[12,.4]].map(([tau,w])=>({tau,w,x:0}));let lt=null,hist=[],dir=1,flip=0;
   o.tick=(t0,t1,p)=>{const dt=lt===null?0:Math.min(1,Math.max(0,t0-lt));lt=t0;const W=WIND[p.place]||WIND['松林'],z=p.level,tn=p.tone??1; // gust: 突風の強さ、tone: 音の高さ（どちらも 1 が標準）
    let v=0;ou.forEach(u=>{u.x+=-u.x/u.tau*dt+Math.sqrt(2*dt/u.tau)*gauss();v+=u.w*u.x}); // 速い乱れ・突風・ゆっくりした強弱（標準偏差およそ1）
    const rel=p.steady?1:Math.max(.35,Math.min(1.65,Math.exp(.23*(p.gust??1)*v)));hist.push([t0,rel]);while(hist.length>2&&hist[1][0]<t0-4)hist.shift();
    if(t0>flip){dir=R()<.5?-1:1;flip=t0+rr(15,40)}
    const at=d=>{const q=t0-d;for(let i=hist.length-1;i>=0;i--)if(hist[i][0]<=q)return hist[i][1];return hist[0][1]};
    lg.gain.setTargetAtTime(lerpAt(W.low,z)*Math.pow(rel,1.8),t0,.15);
    PT.forEach(k=>{const r=at((k.x*dir+.7)*1.1),U=p.U*r,e=Math.pow(r,2.3); // 音の強さは風速のおよそ 2.3 乗（振幅）
     k.b.frequency.setTargetAtTime(W.fc(U)*tn,t0,.2);k.bg.gain.setTargetAtTime(lerpAt(W.body,z)*e,t0,.12);
     k.h.frequency.setTargetAtTime(Math.min(12000,W.hf*tn*Math.pow(r,.25)),t0,.2);k.hg.gain.setTargetAtTime(lerpAt(W.hiss,z)*e*Math.pow(r,.6),t0,.12);
     if(W.rate&&(o.on||!k.rear))poi(k.c,Math.min(45,W.rate*U*r)*(o.on?.5:1),t0,t1,u=>burst(u,'bandpass',rr(2200,8500),1,rr(.0008,.004),lerpAt(W.grain,z)*e*Math.pow(R(),2),k.x+rr(-.25,.25),o.bus,[k.az%180?k.az:(R()<.5?-1:1)*(k.az?120:60),0]))});
    WH.forEach((w,i)=>{const r=at(i*.6);w.x+=-w.x/2*dt+Math.sqrt(dt)*gauss();const f=w.f*tn*Math.pow(r,.7)*Math.pow(p.U/5,.25)*(1+.02*w.x);
     [w.b1,w.b2].forEach(b=>b.frequency.setTargetAtTime(f,t0,.15));w.g.gain.setTargetAtTime(W.wh?lerpAt(W.wh,z)*Math.pow(Math.max(0,r-(i?.95:.75)),1.4):0,t0,.18)})};
   return o},

  rain(dest){const o=layer(.9,dest);
   const tl=F('lowpass',900,.5),tg=G(0);chain(tl,tg,o.bus); // 遠雷。雨のうねりや音色補正は通さない
   // 構成: 雨粒（1粒ずつ）＋「サー」（無数の細かい粒の重なり）＋低い「ゴー」→ うねり（flu）→ 場所ごとの音色補正（EQ）→ 出力
   const flu=G(1),eqIn=G(1),eq=EQF.map((f,i)=>{const x=c.createBiquadFilter();x.type=i===0?'lowshelf':i===EQF.length-1?'highshelf':'peaking';x.frequency.value=f;x.Q.value=1.2;x.gain.value=0;return x});
   chain(flu,eqIn,...eq,o.bus);
   const sl=F('lowpass',7000,.5),sg=G(0);const hp=stage(o,F('highpass',500,.5));chain(hp,sl,sg,flu);bed(st('white'),'white',hp,AROUND,.71); // 左右で独立した「サー」
   const pg=G(0),pl=stage(o,F('lowpass',1400,.5));chain(pl,pg,flu);bed(st('pink'),'pink',pl,AROUND,.71);
   // 立体での雨粒: トタン屋根は頭上、テントは斜め上、窓ガラスは正面、葉っぱはまわり全体
   let sf='葉っぱ';stage(o,tl);stage(o,eqIn,x=>sf==='窓ガラス'?[Math.round(x*2)*30,0]:[Math.round(x*3.3)*60,sf==='トタン屋根'?60:sf==='テント'?45:15]);
   const rg=G(0),rgf=G(1);chain(src('brown'),F('lowpass',220,.6),rg,rgf,flu); // 低い「ゴー」は1つの音源を左右共通に（低音は左右でそろう）
   const sp=q=>Object.assign({bed:1,pink:1,lp:1,rate:1,drops:1,rumble:1,flu:2},RAIN[q.surface]);
   o.set=p=>{const t=c.currentTime,a=p.amount,q=sp(p);sf=p.surface;tg.gain.setTargetAtTime((p.thunder||0)/.9,t,.3);tl.frequency.setTargetAtTime(p.surface==='葉っぱ'||p.surface==='テント'?900:260,t,.3); // 屋内では壁と屋根が高い音をさえぎる
    sg.gain.setTargetAtTime(1.1*Math.pow(a,1.3)*q.bed,t,.4);pg.gain.setTargetAtTime(.8*a*(.3+p.drop)*q.bed*q.pink,t,.4);
    sl.frequency.setTargetAtTime((9000-4500*p.drop)*q.lp,t,.4);rg.gain.setTargetAtTime(.9*a*q.rumble*(p.thunder?.2:1),t,.4); // 遠雷があるときは、埋もれないよう鳴りっぱなしの「ゴー」を下げる
    
    const e=EQ[p.surface]||[];eq.forEach((x,i)=>x.gain.setTargetAtTime(e[i]||0,t,.4))};
   // うねり: 時定数の違う2つのゆらぎ（オルンシュタイン＝ウーレンベック過程）を足して、雨脚の強弱を作る
   const ou=[{tau:4,x:0},{tau:15,x:0},{tau:6,x:0}];let lt=null;
   o.tick=(t0,t1,p)=>{if(p.thunder)roll(t0);const q=sp(p),dt=lt===null?0:Math.min(1,Math.max(0,t0-lt));lt=t0;
    ou.forEach(u=>{u.x+=-u.x/u.tau*dt+Math.sqrt(2*dt/u.tau)*gauss()});
    const m=q.flu*(.6*ou[0].x+.8*ou[1].x),k=Math.pow(10,m/20);
    flu.gain.setTargetAtTime(k,t0,.3);rgf.gain.setTargetAtTime(Math.pow(10,1.6*ou[2].x/20),t0,.5);
    const Rmm=2*Math.pow(20,(p.amount-.25)/.75); // 雨量 mm/h（小雨 2 〜 豪雨 40）
    poi(o,(3+160*Math.pow(p.amount,1.5))*q.rate*Math.sqrt(k),t0,t1,t=>drop(t,Rmm,p.surface,q.drops))};
   let tn=null; // 次に雷が鳴る時刻
   function roll(t0){if(tn===null||t0>tn+90)tn=t0+rr(3,9);if(t0<tn)return;
    const w=thunder(),b=c.createBuffer(2,w.n,TSR),s=c.createBufferSource();w.D.forEach((d,i)=>b.copyToChannel(d,i));s.buffer=b;
    const g=G(rr(.65,1.15)*Math.pow(5/w.km,.5)),az=60*Math.floor(R()*6);chain(s,g);wide(g,tl,[[az,15],[az+60,15]],t0+w.n/TSR+1);s.start(t0+.05);tn=t0+w.n/TSR*.7+rr(8,28)}
   function drop(t,Rmm,surface,dg){
    // 雨粒の直径 D（mm）: Marshall–Palmer 分布 N(D)∝exp(-ΛD)、Λ=4.1·R^-0.21 から 0.5〜5.5mm の範囲で選ぶ
    const L=4.1*Math.pow(Rmm,-.21),D=.5-Math.log(1-R()*(1-Math.exp(-L*5)))/L;
    // 当たる強さ: 運動エネルギー ∝ D^3·v^2 の平方根。終端速度 v は Atlas ほか（1973）の近似式
    const v=9.65-10.3*Math.exp(-.6*D),amp=Math.min(1.8,Math.pow(D/2,1.5)*v/6.55); // まれな大粒だけが飛び出さないよう上限を置く
    // 聞く人からの距離: 1〜5m の範囲に一様に落ちるとして、音量は距離に反比例
    const r=Math.sqrt(1+R()*24),near=1/r,pan=rr(-.9,.9),sz=2/D;
    (DROP[surface]||DROP['葉っぱ']).forEach(cp=>{const f=(typeof cp.f==='function'?cp.f(sz):cp.f)*rr(.8,1.25);
     burst(t,cp.type,f,cp.Q,cp.tau*rr(.7,1.4),dg*amp*near*cp.g*rr(.6,1),pan,eqIn)})}
   return o},

  bug(dest){const o=layer(1,dest);o.ins=[];stage(o,o.bus);
   // 1匹ずつ、種ごとの鳴き方（音程・倍音・パルスの間隔・節の形）で鳴かせる。数値の出典は README の参考資料
   const wet=G(.12),cv=c.createConvolver();cv.buffer=room(1.2,.28);o.bus.connect(cv);chain(cv,wet,o.out); // 草むら・林の響き
   const air=G(.012);chain(st('pink'),F('lowpass',1500,.4),air,o.bus); // 夜の空気のかすかな「サー」
   const wv=h=>c.createPeriodicWave(new Float32Array(h.length+1),Float32Array.from([0,...h]),{disableNormalization:true});
   const VO={ // f: 基本の音程（Hz）、h: 倍音の強さ、am: 翅の動きによる細かな震え [回/秒, 深さ]
    'スズムシ':{f:5000,h:[1,.3,.04],am:[20,.35]},'エンマコオロギ':{f:3000,h:[1,.22,.07]},'カンタン':{f:3000,h:[1,.12,.03],lv:.45},
    'ウマオイ':{noise:11500,lv:.5},'ヒグラシ':{f:2326,h:[.3,1,.35,.25]},
    // 大きなセミは、腹の膜を毎秒 rate 回はじく音が体の空洞で響く。res: 響きの高さ（Hz）、bands: その倍率・鋭さ・強さ、same: 毎回の音のそろい方（低いほどザラつく）、odd: 1回おきの強弱、hits: 膜のひだが順に鳴る細かい打撃 [秒, 強さ]
    'アブラゼミ':{rate:208,ring:.004,res:5800,same:.45,odd:.7,bands:[[1,5,1],[.86,7,.8],[1.3,3,.3],[2.3,2.5,.35]],am:[14.7,.22],lv:.45},
    'ミンミンゼミ':{rate:168,ring:.0009,hits:[[0,1],[.0011,.6],[.0025,.85],[.0036,.6],[.0048,.55]],res:4600,same:.95,jit:.06,odd:1,cut:5400,bands:[[1,5,1],[.82,5,.55],[1.4,4,.12]],lv:.55}};
   const PB={},pulses=sp=>PB[sp]=PB[sp]||(()=>{const V=VO[sp],sr=c.sampleRate,n=Math.round(V.rate*3),b=c.createBuffer(1,Math.round(n/V.rate*sr),sr),d=b.getChannelData(0),H=V.hits||[[0,1]],L=Math.floor(sr*(V.ring*4+H[H.length-1][0])),nz=()=>{const q=new Float32Array(L);H.forEach(([t,a])=>{for(let i=Math.floor(t*sr);i<L;i++)q[i]+=a*gauss()*Math.exp(-(i/sr-t)/V.ring)});return q};
     // 膜をはじく音の列（3 秒の輪）。波形 T を少しずつ変え、特定の高さの縞が残らないようにする。輪の終わりは始まりの波形に寄せて、継ぎ目の飛びをなくす
     let T=nz();for(let k=0;k<40;k++){const q=nz();T=T.map((v,i)=>.985*v+.173*q[i])}const T0=T.slice();
     for(let k=0;k<n;k++){const q=nz(),nz1=nz(),x=Math.max(0,1-(n-k)/60),a=(k%2?V.odd:1)*(1+.12*gauss()),o0=Math.floor((k+(1-V.same)*(V.jit||.12)*gauss())*sr/V.rate)+d.length;
      for(let i=0;i<L;i++){T[i]=.985*T[i]+.173*q[i];const w=Math.sqrt(1-x*x)*T[i]+x*T0[i];d[(o0+i)%d.length]+=a*(V.same*w+(1-V.same)*nz1[i])}}return b})();
   function mkBug(sp,i){const V=VO[sp],env=G(0),am=G(1),lp=F('lowpass',14000,.5),pan=rr(-.9,.9),r=i===0?rr(1,1.4):i===1?rr(1.6,2.4):Math.sqrt(6+R()*30),lv=G(.5*(V.lv||1)/r),ends=[]; // r: 距離。1匹は近く、ほかは遠く（最大6m。遠いほど小さく、高い音が草に吸われる）
    lp.frequency.value=16000/Math.pow(r,.45);let osc=null,rate=null,res=null;const f=(V.f||0)*rr(.96,1.04),tune=rr(.95,1.05);
    if(V.noise){const n=src('white'),bz=c.createOscillator(),bd=G(.45);bz.type='sawtooth';bz.frequency.value=rr(70,90);chain(bz,bd);bd.connect(am.gain);am.gain.value=.55;bz.start();
     chain(n,F('bandpass',V.noise*rr(.95,1.05),2.2),am,env);ends.push(n,bz)}
    else if(V.rate){const s=c.createBufferSource();s.buffer=pulses(sp);s.loop=true;s.start(0,R()*2.9);ends.push(s);rate=s.playbackRate;rate.value=tune;
     res=V.bands.map(([k,Q,g])=>{const b=F('bandpass',V.res*k*tune,Q);chain(s,b,G(g*Math.sqrt(Q)),am);return[b.frequency,k*tune]});
     const jn=src('white'),jf=F('lowpass',14,.5),ja=G(7),jr=G(.15);chain(jn,jf);jf.connect(ja);ja.connect(am.gain);jf.connect(jr);jr.connect(rate);ends.push(jn); // 生き物らしい不規則な揺れ（強さ 約1割、はじく速さ 約0.2%）
     const hp=F('highpass',V.res*.74*tune,.9);res.push([hp.frequency,.74*tune]); // 響きより低い側を削る。響きと一緒に動くので、「ミ」で口が開いたように聞こえる
     chain(am,hp,F('lowpass',V.cut||16000,.7),env)} // 帯が狭いほど通る音が減るぶんを √Q で戻す
    else{osc=c.createOscillator();osc.setPeriodicWave(wv(V.h));osc.frequency.value=f;osc.start();chain(osc,am,env);
     const jn=src('white'),jf=F('lowpass',150,.5),jm=G(f*.2),ja=G(4);chain(jn,jf,jm);jm.connect(osc.frequency);jf.connect(ja);ja.connect(am.gain);ends.push(osc,jn)} // 翅の歯が擦れるむら（音程 約0.5%、強さ 約1割の不規則な揺れ）
    if(V.am){const l=c.createOscillator(),d=G(V.am[1]);l.frequency.value=V.am[0]*rr(.92,1.08);am.gain.value=1-V.am[1];chain(l,d);d.connect(am.gain);l.start();ends.push(l)}
    chain(env,lp,lv);const at=seat(lv,o.bus,pan,[(pan<0?-1:1)*[40,140,90,0,180][i%5],V.rate||sp==='ヒグラシ'?30:-15]); // 立体では、左右はそのままで前・後ろ・横の順に散らす。セミは木の上、ほかは草むら
    return{sp,env:env.gain,osc,rate,tune,tone:(hz,t,k)=>res.forEach(([p,m])=>p.setTargetAtTime(hz*m,t,k)),f,left:0,sp0:rr(.93,1.07),nx:0,stop(){const t=c.currentTime;env.gain.cancelScheduledValues(t);env.gain.setTargetAtTime(0,t,.02);ends.forEach(x=>x.stop(t+.3));at.end=t+.3}}}
   const pulse=(e,t,a,len,floor=0,at=.004,rel=.01)=>{e.setTargetAtTime(a,t,at);e.setTargetAtTime(floor,t+len,rel)};
   // 1節ぶんを予約し、次の節までの秒数を返す
   const SONG={
    'スズムシ'(b,t,u){const e=b.env; // 「リーーン」: 約1.25秒ごとに鋭く立ち上がって減衰し、間も小さく鳴り続ける
     if(b.left<=0){b.left=Math.floor(rr(5,14));e.setTargetAtTime(.16,t,.12);return rr(.6,1)*u}
     const T=1.25*u*rr(.94,1.06),A=rr(.8,1);b.osc.frequency.setTargetAtTime(b.f*rr(.997,1.003),t,.05);
     e.setTargetAtTime(A,t,.008);e.setTargetAtTime(.2,t+.05,.2);e.setTargetAtTime(.3,t+T-.3*u,.12);
     if(--b.left<=0){e.setTargetAtTime(0,t+T*.8,.12);return T+rr(1.5,6)}return T},
    'エンマコオロギ'(b,t,u){const e=b.env,n=Math.floor(rr(8,13)),P=.112*u,m=Math.floor(rr(14,48)),Q=.07*u; // だんだん強くなる「コロコロ」のあと、小さく続く「リー」
     for(let j=0;j<n;j++){const s=t+j*P*rr(.98,1.02),a=Math.pow((j+1)/n,1.4)*rr(.88,1);b.osc.frequency.setValueAtTime(b.f*1.012,s);b.osc.frequency.linearRampToValueAtTime(b.f*.985,s+P*.6);pulse(e,s,a,P*.42,0,.007,.012)}
     const t2=t+n*P;for(let j=0;j<m;j++)pulse(e,t2+j*Q,.14*rr(.85,1.1)*(1-.4*j/m),Q*.4,.02,.006,.01);
     e.setTargetAtTime(0,t2+m*Q,.02);return n*P+m*Q+(R()<.25?rr(2,6):rr(.25,1.2))},
    'カンタン'(b,t,u){const e=b.env,n=20; // 「ルルルル」: 約0.053秒間隔の連続音。長く続けてから休む
     if(b.left<=0){b.left=Math.floor(rr(8,25));b.g=0}
     for(let j=0;j<n;j++){b.g+=((b.left>1?1:0)-b.g)*.08;pulse(e,t+j*.053*u,b.g*rr(.8,1),.026*u,b.g*.12,.004,.007)}
     b.left--;if(b.left<=0){e.setTargetAtTime(0,t+n*.053*u,.02);return n*.053*u+rr(2,7)}return n*.053*u},
    'ウマオイ'(b,t,u){const e=b.env,T=.85*u; // 「スィーッ」「チョン」: ふくらんで急に止み、短く1つ打つ
     if(b.left<=0)b.left=Math.floor(rr(5,12));
     e.setTargetAtTime(.9,t,.003);e.setTargetAtTime(.03,t+.02,.008);e.setTargetAtTime(.12,t+.09*u,.05);e.setTargetAtTime(1,t+.22*u,.13);e.setTargetAtTime(0,t+.6*u,.008);
     return --b.left<=0?T+rr(3,9):T},
    'ヒグラシ'(b,t,u){const e=b.env,q=b.osc.frequency,D=rr(3.8,5.5)*u,f0=b.f; // 「カナカナカナ…」: 音程が約1割下がり、間隔が 0.08→0.13秒に延び、弱まっていく
     let s=0,j=0;while(s<D){const x=s/D,P=(.08+.05*x)*u,f=f0*(1-.09*x),a=Math.min(1,.12+.2*j)*Math.pow(10,-14*x*x/20)*rr(.88,1);
      q.setValueAtTime(f*.965,t+s);q.linearRampToValueAtTime(f,t+s+.016);pulse(e,t+s,a,P*.42,a*.18,.005,.012);s+=P*rr(.97,1.03);j++}
     e.setTargetAtTime(0,t+s,.08);return s+rr(2.5,9)},
    'アブラゼミ'(b,t){const e=b.env; // 「ジッ、ジッ…」と始まり、4 秒ほどで高く大きくなって「ジリジリ」と 20 秒前後続き、最後は途切れて終わる
     if(b.left<=0){const n=Math.floor(rr(2,5)),P=rr(.5,.7);b.tone(5100,t,.02);for(let i=0;i<n;i++)pulse(e,t+i*P,.16,.045,.02,.006,.02);b.left=Math.floor(rr(14,26));b.up=0;return n*P}
     b.up++;b.left--;const x=Math.min(1,b.up/4.5);b.tone(5100+700*x+rr(-60,60),t,.5);b.rate.setTargetAtTime(b.tune*(.9+.1*x)*rr(.985,1.015),t,.4);
     if(b.left>0){e.setTargetAtTime((.25+.75*x)*rr(.92,1),t,.5);return 1}
     const m=Math.floor(rr(3,7));e.setTargetAtTime(.5,t,.3);e.setTargetAtTime(0,t+.8,.05);for(let i=0;i<m;i++)pulse(e,t+1+i*.32,.35*(1-i/m),.12,0,.01,.03);b.tone(5000,t+.8,.2);return 1.2+m*.32+rr(2,10)},
    'ミンミンゼミ'(b,t,u){const e=b.env,n=Math.floor(rr(4,9)),q=b.rate,sp=(x,s,k)=>q.setTargetAtTime(b.tune*x,s,k);let s=t+rr(.7,1.1)*u; // 「ミーン・ミンミンミン・ミーー」
     q.setTargetAtTime(b.tune*.55,t,.005);b.tone(4150,t,.02);e.setTargetAtTime(.2,t,.15);sp(.92,t+.04,.45*u);b.tone(4550,t+.2,.25);e.setTargetAtTime(.48,t+.2,.3); // 低い震えから上がっていく
     e.setTargetAtTime(.27,s,.08);b.tone(3400,s,.09);sp(.98,s,.1);s+=.3*u;
     for(let i=0;i<n;i++){const last=i===n-1,k=1-.07*Math.pow(i/n,2)+rr(-.008,.008),H=rr(.19,.27)*u,A=rr(.8,1)*(i?1:.85); // 「ミ」は口を開くようにふくらみ、「ン」は口を閉じて余韻のように弱まる。終わりに向けて少しずつ下がる
      sp(k*.985,s-.03,.03);sp(k,s+.06,.05);b.tone(4100*k,s-.02,.02);b.tone(rr(4500,4750)*k,s+.03,.05);e.setTargetAtTime(.62*A,s-.01,.018);e.setTargetAtTime(A,s+.05,.055);
      s+=H;b.tone(3950*k,s-.02,.05);e.setTargetAtTime(.5*A,s,.035);if(last)break;
      const N=Math.max(.24,rr(.3,.37))*u;b.tone(3350*k,s+.05,.06);e.setTargetAtTime(.36*A,s+.06,.05);e.setTargetAtTime(.2,s+.12,.13);s+=N}
     const D=rr(1.1,1.9)*u;b.tone(3400,s+.05,.16);e.setTargetAtTime(.36,s+.06,.12);sp(.85,s+.1,.3*u);sp(.62,s+.5*u,.45*u);e.setTargetAtTime(.2,s+.5*u,.35);e.setTargetAtTime(0,s+D,.16);return s-t+D+.3+rr(1.2,6)}};
   const CAST={'混合':['エンマコオロギ','スズムシ','カンタン','エンマコオロギ','ウマオイ','スズムシ']};
   o.set=p=>{const cast=p.cast||CAST[p.kind]||[p.kind],key=cast.join();if(o.key!==key){o.ins.forEach(b=>b.stop());o.ins=[];o.key=key}
    while(o.ins.length<p.count)o.ins.push(mkBug(cast[o.ins.length%cast.length],o.ins.length));
    while(o.ins.length>p.count)o.ins.pop().stop();
    wet.gain.setTargetAtTime(cast[0]==='ヒグラシ'?.4:/ゼミ/.test(cast[0])?.25:.12,c.currentTime,.2)};
   o.tick=(t0,t1,p)=>{o.ins.forEach((b,i)=>{if(!(b.nx>=t0))b.nx=t0+(i?rr(.2,4):rr(0,.4));while(b.nx<t1)b.nx+=SONG[b.sp](b,b.nx,b.sp0/p.tempo)})};
   return o},

  fire(dest){const o=layer(1,dest);
   // 炎: 1か所で燃えるので左右共通の音源にする。低い「ゴー」、炎のはためき（lb）、ごく小さな「サー」
   const rg=G(0),puff=G(1);chain(src('brown'),F('lowpass',150,.6),F('lowpass',220,.6),rg,puff,o.bus);
   stage(o,o.bus);const lb=F('bandpass',500,.9),lgn=G(0);chain(lb,lgn,o.bus);stage(o,lb);bed(src('pink'),'pink',lb,[[0,-30]],1.41); // 立体では正面の足元
   const hg=G(0),hb=stage(o,F('bandpass',5500,.4));chain(hb,hg,o.bus);bed(st('white'),'white',hb,[[-15,-30],[15,-30]],1);
   // 暖炉: 炉と部屋の短い響き（rv）と、煙突へ吸い込まれる低い「ゴー」（dg）。屋外では 0
   const rv=c.createConvolver(),rvg=G(0);rv.buffer=room(.7,.12);o.bus.connect(rv);rv.connect(rvg);rvg.connect(o.out);
   const db=F('bandpass',130,.8),dg=G(0);chain(src('pink'),db,dg,o.bus);
   const CB=stage(o,G(1),x=>[Math.round(x*3)*15,-30]),cl=F('highshelf',5000);// 大きくはぜた瞬間に音割れしないよう、強い音だけなめらかに抑える
   const ws=c.createWaveShaper();ws.curve=Float32Array.from({length:1025},(_,i)=>1.5*Math.tanh((i-512)/512*3/1.5));ws.oversample='2x';chain(CB,G(1/3),ws,cl,o.bus);
   o.set=p=>{const t=c.currentTime,fp=p.place==='暖炉';rvg.gain.setTargetAtTime(fp?.8:0,t,.3);cl.gain.setTargetAtTime(fp?-6:0,t,.3);if(!fp)dg.gain.setTargetAtTime(0,t,.3)};
   o.c={};let ph=0,lt=null,x1=0,x2=0,fl=.5;
   o.tick=(t0,t1,p)=>{const dt=lt===null?0:Math.min(1,Math.max(0,t0-lt));lt=t0;
    x1+=-x1/3*dt+Math.sqrt(2*dt/3)*gauss();x2+=-x2/7*dt+Math.sqrt(2*dt/7)*gauss(); // 火勢と、はぜやすさのゆっくりした変化
    // 炎の揺れ（パフィング）: 速さ f≈1.5/√D（D は火の直径 m。小さな火 0.3 〜 大きな火 1.2）。周期は少しずつ乱れる
    const D=.3*Math.pow(4,(p.power-.3)/.55),f=1.5/Math.sqrt(D);ph+=2*Math.PI*f*dt*(1+.35*x1);
    puff.gain.setTargetAtTime(Math.pow(10,(2.2*Math.sin(ph)+1.2*x1)/20),t0,.05);
    fl+=(R()-fl)*.35;lgn.gain.setTargetAtTime(p.power*(.1+.45*fl*fl)*Math.pow(10,(2.5*Math.sin(ph)+1.5*x1)/20),t0,.04);lb.frequency.setTargetAtTime(300+500*fl,t0,.08);
    rg.gain.setTargetAtTime(.35+1.2*p.power,t0,.3);hg.gain.setTargetAtTime(.014+.03*p.power,t0,.3);
    if(p.place==='暖炉'){dg.gain.setTargetAtTime((.2+.4*p.power)*Math.pow(10,x1/20),t0,.5);db.frequency.setTargetAtTime(rr(110,160),t0,.6)}
    poi(o.c,60*p.crackle*p.crackle*(.6+.7*p.power)*Math.exp(.35*x2),t0,t1,s=>crackle(s,p))};
   function crackle(t,p){
    // 強さ: べき乗則 p(A)∝A^-2（弱い音が多く、強い音がまれに出る）。最も弱い音の 1〜80 倍ほど
    const top=35+80*p.pop,A=Math.min(top,1/(1-R())),g=.06*A,pan=rr(-.35,.35),big=A>12;
    burst(t,'bandpass',rr(5500,11000),.45,rr(.0008,.0022),g*1.6,pan,CB); // 「パチッ」: 1〜2ms の広い帯域の破裂
    if(A>4)burst(t,'lowpass',rr(700,1800),.7,rr(.002,.005),g*.5,pan,CB); // 強いほど木の胴鳴りが付く
    if(big){burst(t+.001,'bandpass',rr(4000,6500),.7,rr(.03,.06),g*rr(.2,.75),pan,CB); // 「ジュッ」: 蒸気が噴き出す余韻
     const k=Math.floor(rr(1,6));for(let j=0;j<k;j++)burst(t+rr(.008,.18),'bandpass',rr(5500,11000),.45,rr(.0008,.002),g*Math.pow(rr(.08,.6),1.5),pan+rr(-.1,.1),CB)}} // 続けてはぜる小さな音
   return o},

  bird(dest){const o=layer(1,dest);o.ins=[];
   // 森の響き: 幹や葉で散った音が 0.5 秒ほど残る。高い音ほど早く消える。遠い鳥ほど響きの割合が大きい
   const sr=c.sampleRate,L=Math.floor(sr*1.4),ib=c.createBuffer(2,L,sr);
   for(let ch=0;ch<2;ch++){const d=ib.getChannelData(ch);let lp=0;for(let i=Math.floor(sr*.012);i<L;i++){const t=i/sr;lp+=((R()*2-1)-lp)*(.25+.55*Math.exp(-t/.15));d[i]=lp*(Math.exp(-t/.17)+.12*Math.exp(-t/.45))}}
   const cv=c.createConvolver(),wet=G(1),near=G(1);cv.buffer=ib;chain(cv,wet,o.bus);near.connect(o.bus);stage(o,near);
   function mk1(kind,i){const v=BIRD[kind](i),k=v.far||1,r=(i===0?rr(1,1.5):rr(1.6,3.8))*k,lv=(v.lv||1)*k,lp=F('lowpass',Math.min(16000,15000/Math.pow(r,.6)),.5),dry=G(.34*lv/r),snd=G(.2*lv/k/Math.pow(r/k,.45));
    chain(lp,dry);const q15=x=>Math.round(x/15)*15,at=seat(dry,near,(i%2?-1:1)*rr(.1,.8),[q15(SEAT[i%SEAT.length][0]+rr(-10,10)),q15(rr(10,35))]);chain(lp,snd,cv); // 直接届く音は距離に反比例、響きはゆるやかに小さくなる
    return{kind,v,lp,at,nx:null,cur:null,stop(){if(this.cur)this.cur.gain.setTargetAtTime(0,c.currentTime,.08);this.at.end=c.currentTime+1}}}
   o.set=p=>{near.gain.setTargetAtTime(Math.pow(10,-.7*(p.far||0)),c.currentTime,.15); // far: 0 近く〜1 遠く。遠いと直接の音が減り、響きの割合が増える
    const key=p.kinds.join();if(o.key!==key){o.ins.forEach(b=>b.stop());o.ins=[];o.key=key}
    while(o.ins.length<p.count)o.ins.push(mk1(p.kinds[o.ins.length%p.kinds.length],o.ins.length));while(o.ins.length>p.count)o.ins.pop().stop();};
   o.tick=(t0,t1)=>{o.ins.forEach((b,i)=>{if(b.nx===null||b.nx<t0)b.nx=b.nx===null?t0+(i?rr(2,9):rr(.3,1.5)):t0+rr(.5,3);
    if(b.nx<t1){const[q,gap]=b.v.next(),d=sing(sr,q),bf=c.createBuffer(1,d.length,sr),s=c.createBufferSource(),g=G(rr(.8,1));bf.copyToChannel(d,0);s.buffer=bf;chain(s,g,b.lp);s.start(b.nx);b.cur=g;b.nx+=d.length/sr+gap}})};
   return o},

  brook(dest){const o=layer(.9,dest);
   // 構成: 無数の泡が重なった「流れ」（高さの帯ごとのループ）＋ 近くの泡（1粒ずつ）＋ 石の間の「コポコポ」（同じ場所から続けて出る泡）＋ 低い「ゴー」
   const W0=waterBands(c.sampleRate),mix=G(1),pk=F('peaking',800,1.6),sh=F('highshelf',4500),live=G(1);pk.gain.value=5;
   // 左右の広がり: 1 でそのまま、0 で中央に集まる
   const sp=c.createChannelSplitter(2),mg=c.createChannelMerger(2),wa=[G(1),G(1)],wb=[G(0),G(0)];
   chain(pk,sh,sp);live.connect(sh);stage(o,pk);wide(mix,pk,[[-55,-15],[55,-15]]);stage(o,live,x=>[Math.round(x*2)*38,-15]); // 立体では、目の前を左右に流れる
   [0,1].forEach(i=>{sp.connect(wa[i],i);wa[i].connect(mg,0,i);sp.connect(wb[i],i);wb[i].connect(mg,0,1-i)});mg.connect(o.bus);
   const BD=W0.map(d=>{const b=c.createBuffer(2,d.n,c.sampleRate);b.copyToChannel(d.L,0);b.copyToChannel(d.R,1);
    const s=c.createBufferSource(),g=G(0);s.buffer=b;s.loop=true;s.start(0,R()*b.duration*.95);chain(s,g,mix);return{g,x:0}});
   const rg=G(0),rf=F('lowpass',200,.5);chain(src('brown'),rf,rg,o.bus); // 水の落ちる低い「ゴー」。左右共通
   // 1粒の泡: 高さ 20 段階 × 減衰の長さ 3 種類（約 2.5・4・6 周期）
   const FQ=[...Array(20)].map((_,i)=>260*Math.pow(30,i/19)),CH=FQ.map(f=>[2.5,4,6].map(q=>mk(6*q/f,t=>chirp(f,q,.1,t))));
   function bub(t,f,qi,g,pan){const i=Math.max(0,Math.min(19,Math.round(19*Math.log(f/260)/Math.log(30))));shot(CH[i][qi],t,g,live,Math.max(.8,Math.min(1.25,f/FQ[i])),pan)}
   const near=()=>.12/(R()+.12); // 大きさの分布: 小さい音ほど多く、まれに大きい（1/x）
   const SP=[-.6,-.1,.35,.75].map(x=>({x:x+rr(-.15,.15),f:rr(380,800),until:0,next:0})); // 石の間の決まった場所
   let lt=null,y=0;
   o.set=p=>{const t=c.currentTime,B=brookAt(p.level,p.pitch??1),far=+p.far;sh.gain.setTargetAtTime(-3*far,t,.4);
    [0,1].forEach(i=>{const w=1-.55*far,a=(1+w)/2,b=(1-w)/2;wa[i].gain.setTargetAtTime(o.on?1:a,t,.4);wb[i].gain.setTargetAtTime(o.on?0:b,t,.4)}); // 立体では左右を混ぜると方向が崩れるので混ぜない
   
    live.gain.setTargetAtTime(1-.55*far,t,.4);rf.frequency.setTargetAtTime(B.lf,t,.4);rg.gain.setTargetAtTime(B.low,t,.4)};
   o.tick=(t0,t1,p)=>{const B=brookAt(p.level,p.pitch??1),far=+p.far,dt=lt===null?0:Math.min(1,Math.max(0,t0-lt));lt=t0;
    y+=-y/1.2*dt+Math.sqrt(2*dt/1.2)*gauss();pk.frequency.setTargetAtTime(B.pk*Math.pow(2,.38*Math.max(-2,Math.min(2,y))),t0,.15); // こもりの高さがゆっくり動く
    BD.forEach((d,i)=>{d.x+=-d.x/.9*dt+Math.sqrt(2*dt/.9)*gauss();d.g.gain.setTargetAtTime(Math.pow(10,(B.band[i]+B.flu*d.x)/20),t0,.12)});
    poi(o,B.rate,t0,t1,t=>{const f=B.f*Math.pow(2,1.1*gauss());if(f<B.lo||f>9000)return;
     bub(t,f,R()<B.long?1+(R()<.4):0,B.g*near()*Math.pow(700/f,.35),rr(-.9,.9))});
    poi(live,B.sp,t0,t1,t=>burst(t,'bandpass',rr(2500,8000),.8,rr(.0012,.004),B.sg*.25/(R()+.25),rr(-.9,.9),live)); // しずくがはねる「ピチャ」
    SP.forEach(q=>{if(!(q.idle>=0))q.idle=t0+rr(0,2)/B.glug;
     if(t0>=q.idle&&t0>=q.until){q.until=t0+rr(.25,1.3);q.next=t0+rr(0,.05);q.f=B.gf*Math.pow(2,rr(-.6,.6));q.gap=1/rr(9,21);q.a=rr(.3,1);q.idle=q.until-Math.log(1-R())*1.6/B.glug}
     while(q.next<Math.min(t1,q.until)){if(q.next>=t0){const f=Math.max(B.lo,q.f*Math.pow(2,.22*gauss()));bub(q.next,f,R()<.6?1:2,B.gg*q.a*rr(.35,1),q.x);
        if(R()<.6)bub(q.next+rr(.004,.03),f*rr(1.6,3.5),0,B.gg*q.a*rr(.1,.4),q.x+rr(-.1,.1))} // 大きな泡がちぎれて出る小さな泡
       q.f*=Math.pow(2,rr(-.07,.09));q.next+=q.gap*rr(.55,1.6)}})};
   return o}
 };
 // ears(): ブラウザの立体の計算が動くと確かめられたら終わる Promise。ブラウザが内蔵の立体音響データの読み込みにまれに失敗し
 // （読み込みの瞬間に PC の負荷が高いとき）、そうなると立体の音が無音のままになるので、ごく短い音で確かめてから切り替える
 let earsP=null,keep=null;const ears=()=>earsP=earsP||(()=>{keep=ear(c,[0,0],G(0)); // 読み込んだデータが捨てられないよう、1 つ持っておく
  const oc=new OfflineAudioContext(2,256,c.sampleRate),x=oc.createBufferSource();x.buffer=N.white.b;x.connect(ear(oc,[0,0],oc.destination));x.start();return oc.startRendering()})();
 // space(on): 立体とステレオを切り替える（はじめはステレオ）。立体は ears() を待つので、それまではステレオのまま鳴る。ready(): 立体の準備ができたら終わる Promise
 return{ears,make:(type,dest)=>{const o=MAKE[type](dest),set=o.set;let want=false,p0=null;o.on=false;if(set)o.set=p=>{p0=p;set(p)};
  const turn=on=>{if(o.on===on)return;o.on=on;o.stages.forEach(s=>{s.on=on;s.seats=s.seats.filter(q=>q.end>c.currentTime);s.seats.forEach(q=>q.go(on))});if(o.turn)o.turn(on);if(p0)set(p0)};
  o.space=on=>{want=!!on;if(!want)turn(false);else if(!o.on)ears().then(()=>{if(want)turn(true)})};
  o.ready=()=>ears().then(()=>Promise.all(o.stages.flatMap(s=>s.seats.map(q=>q.wait))));return o}};
}

/* AI 版の条件（選択肢の番号）を、合成音のパラメータに置き換える。
   合成音で表せない条件は近い設定で代用し、note() がその説明を返す（表せる条件なら空文字）。 */
// 立体で鳴らすときの鳥の位置（正面から右回りの角度と呼び名）。1羽目から順に使う。ステレオと同じく奇数番目は右、偶数番目は左
const SEAT=[[35,'右前'],[-140,'左後ろ'],[140,'右後ろ'],[-40,'左前'],[90,'右横'],[-90,'左横']];
const MORNING=['ウグイス','シジュウカラ','キジバト','カッコウ']; // 鳥の「混合」
// 季節と時間帯ごとに鳴く鳥と虫。前にあるものから順に加わる。根拠は README の参考資料
const LIFE={
 '春':{'朝':{bird:MORNING,bug:[]},'昼':{bird:['ウグイス','シジュウカラ','キジバト'],bug:[]},'夕':{bird:['キジバト'],bug:[]},'夜':{bird:['フクロウ'],bug:[]}},
 '夏':{'朝':{bird:['カッコウ','ウグイス','キジバト'],bug:['ミンミンゼミ','ヒグラシ']},'昼':{bird:['ウグイス','カッコウ','キジバト'],bug:['ミンミンゼミ','アブラゼミ']},
  '夕':{bird:[],bug:['ヒグラシ','ヒグラシ','ヒグラシ','アブラゼミ']},'夜':{bird:['フクロウ'],bug:['エンマコオロギ','ウマオイ','スズムシ']}},
 '秋':{'朝':{bird:['シジュウカラ','キジバト'],bug:[]},'昼':{bird:['シジュウカラ','キジバト'],bug:['エンマコオロギ']},'夕':{bird:[],bug:['エンマコオロギ']},
  '夜':{bird:[],bug:['エンマコオロギ','スズムシ','カンタン','エンマコオロギ','ウマオイ','スズムシ']}},
 '冬':{'朝':{bird:['シジュウカラ'],bug:[]},'昼':{bird:['シジュウカラ'],bug:[]},'夕':{bird:[],bug:[]},'夜':{bird:['フクロウ'],bug:[]}}};
const MAP={
 waves:{type:'wave',p:g=>({size:[.15,.45,.75,1][g.size],period:[7,9,8.5,7.5][g.size],shore:['砂浜','小石の浜','岩場'][g.shore]}),
  note:()=>''},
 wind:{type:'wind',p:g=>({steady:g.steady,U:[2.5,5,9,15][g.strength],level:g.strength,place:['松林','草原','家の外'][g.place]}),
  note:()=>''},
 rain:{type:'rain',p:g=>({amount:[.25,.5,.75,1][g.amount],drop:[.3,.45,.6,.75][g.amount],surface:['葉っぱ','トタン屋根','窓ガラス','テント'][g.surface],thunder:g.thunder?1/trim('rain',g):0}), // 雷の大きさは雨の強さによらず一定にするので、音量補正のぶんを先に打ち消す
 
  note:()=>''},
 insects:{type:'bug',p:g=>({kind:['スズムシ','エンマコオロギ','混合','ヒグラシ','アブラゼミ','ミンミンゼミ'][g.kind],count:g.kind>=3?[2,6][g.density]:[3,10][g.density],tempo:1}),
  note:()=>''},
 fire:{type:'fire',p:g=>({power:[.3,.55,.85][g.size],crackle:[.25,.5,.85][g.crackle],pop:[.15,.3,.55][g.crackle],place:['屋外','暖炉'][g.place]}),
  note:()=>''},
 birds:{type:'bird',p:g=>({kinds:[MORNING,['ウグイス'],['カッコウ'],['シジュウカラ'],['キジバト'],['フクロウ']][g.kind],count:[g.kind?1:2,4][g.density]}),note:()=>''},
 stream:{type:'brook',p:g=>({level:g.flow,far:g.perspective===1}),
  note:()=>''}
};
// 雨の当たる場所ごとの設定。DROP は雨粒1つの音の成分（sz=2/直径mm。小さい粒ほど高い音）、
// RAIN は「サー」の量（bed、中低域は pink）と明るさ（lp）、粒の数（rate）と大きさ（drops）、低い「ゴー」（rumble）、うねりの深さ（flu, dB）
const WIND={ // 風の場所ごとの設定。配列は そよ風・風・強風・暴風。fc: 「ザー」の高さ（風速 U m/s から）
 // 松林: 針葉（太さ 約1mm）の風切り音 f=0.2U/d。葉どうしの擦れる高い「サー」が重なる
 '松林':{fc:U=>Math.min(200*U*.8,900+20*U),hf:5000,low:[.12,.5,.8,1.1],body:[.12,.5,.95,1.5],hiss:[.13,.14,.14,.14],rate:2.5,grain:[.03,.03,.03,.03]},
 // 草原: さえぎる物がなく低い風圧が強い。乾いた葉の擦れる細かな粒が多い
 '草原':{fc:U=>500+60*U,hf:4600,low:[.7,.9,1.1,1.3],body:[.4,.55,.85,1.2],hiss:[.18,.24,.32,.42],rate:6,grain:[.09,.1,.11,.12]},
 // 家の外: 軒や壁を回り込む低い「ゴー」と、すき間風の笛
 '家の外':{fc:U=>150+14*U,hf:2500,low:[.9,1.2,1.5,1.8],body:[.35,.6,.9,1.2],hiss:[.008,.012,.02,.03],rate:0,grain:[0,0,0,0],wh:[2.5,10,20,30]}};
const DROP={
 '葉っぱ':[{type:'bandpass',f:sz=>3000*Math.pow(sz,.7),Q:.8,tau:.002,g:1},{type:'bandpass',f:sz=>700*Math.pow(sz,.5),Q:1.2,tau:.006,g:.5}],
 'トタン屋根':[{type:'bandpass',f:()=>rr(1500,5500),Q:2.5,tau:.006,g:.9},{type:'lowpass',f:sz=>350*Math.pow(sz,.3),Q:1.5,tau:.03,g:1}],
 '窓ガラス':[{type:'highpass',f:sz=>3500*Math.pow(sz,.5),Q:.7,tau:.0012,g:1},{type:'lowpass',f:300,Q:1,tau:.012,g:.35}],
 'テント':[{type:'lowpass',f:sz=>700*Math.pow(sz,.4),Q:1.2,tau:.01,g:1},{type:'bandpass',f:sz=>2500*Math.pow(sz,.5),Q:.8,tau:.0015,g:.5}]};
const RAIN={'葉っぱ':{drops:1.4,pink:.5,flu:1.5},'トタン屋根':{bed:.35,drops:6,pink:.6,lp:.5,rate:.45,rumble:.12,flu:3},'窓ガラス':{bed:.5,lp:.6,drops:1.5,pink:.4,rate:.5},'テント':{bed:.9,drops:2,pink:.4,rumble:.5,rate:1.2}};
// 場所ごとの音色補正（dB。63Hz〜16kHz のオクターブごと）。AI 素材との周波数分布の差を analysis/analyze.py で測って決める
const EQF=[63,125,250,500,1000,2000,4000,8000,16000];
const EQ={'葉っぱ':[2.4,-7.1,-12,-5.1,0.6,1.4,0,-2.6,8.1],
 'トタン屋根':[-12,-0.9,6,7.3,3.9,0.4,-1.8,0,-1.4],
 '窓ガラス':[5.4,0,1.6,1.6,-5.6,-6.1,-3,0.7,-4.4],
 'テント':[6.2,-3.3,-7.7,-1.1,2.5,2.3,0,-0.7,8.4]};

// 合成音の平均音量を AI 素材にそろえる補正。AI 素材は強さに関係なく平均 -20 dBFS にそろえてあるので、
// 合成音も強さの選択肢ごとに測った平均音量（dBFS。calibrate.html で測定、ほかの条件は既定値）から -20 dBFS に合わせる。
// 2つの条件で構成が大きく変わる音は、組み合わせの全部を測る: [行の条件, 列の条件, 平均音量 dBFS]
const TABLE={birds:['kind','density',[[-20,-20]]], // 鳥は間をあけて鳴くので平均音量ではそろえず、1 節の大きさを直接決めてある
 stream:['flow','perspective',[[-29.6,-31.8],[-20.3,-21.6],[-16.3,-17.5],[-13,-14.3]]],
 rain:['surface','amount',[[-29.2,-20.3,-16.8,-12.1],[-34.2,-26.7,-24.9,-21.5],[-25.5,-16.9,-15.4,-12.2],[-28.4,-19.2,-14.8,-13.2]]],
 wind:['place','strength',[[-29.6,-21,-16.7,-13.7],[-18.9,-16.7,-14.5,-12.9],[-17.5,-14.7,-12.8,-11]]],
 waves:['shore','size',[[-30,-24.6,-20.1,-18.5],[-30.2,-26.4,-20.5,-18.2],[-30.7,-23.2,-21.5,-18.5]]],
 fire:['place','size',[[-17.3,-14.5,-11.8],[-16.9,-12.9,-10.6]]],
 insects:['kind','density',[[-23.7,-22.6],[-27,-25.7],[-24.5,-24.1],[-22.1,-20.4],[-21.5,-21.5],[-22,-22]]]};
const TARGET_DB=-20;
const GUST_DB={wind:3}; // 風は突風の当たり方で平均音量が数 dB 変わるので、一定の風で測る（calibrate.html の steady）。突風で平均が上がるぶんをここで引く
const level=(id,i,j)=>{const m=TABLE[id][2];return Math.pow(10,(TARGET_DB-(GUST_DB[id]||0)-lerpAt(m.map(r=>lerpAt(r,j)),i))/20)}; // 表の i 行 j 列（途中の値も可）の音量補正
// 間をあけて鳴く鳥と、鋭い音のセミは、上の補正で大きくすると音割れ防止で波形がつぶれるので、足りない音量は防止回路のあとで足す（倍率）
const post=(id,g)=>Math.pow(10,(id==='birds'?6:id==='insects'&&g.kind>3?3:0)/20);
const trim=(id,g)=>level(id,g[TABLE[id][0]],g[TABLE[id][1]]);

// 音割れ防止: 音量補正のあとに通す。0.6 まではそのまま通し、それを超えた山だけを 0.98 未満になめらかに丸める
function limit(c){const pre=c.createGain(),sh=c.createWaveShaper(),n=4097;pre.gain.value=.2; // 波形整形の入力は ±1 までなので、5 倍までの山を受けられるよう縮めて渡す
 sh.curve=Float32Array.from({length:n},(_,i)=>{const x=(i/(n-1)*2-1)*5,a=Math.abs(x);return a<=.6?x:Math.sign(x)*(.6+.38*Math.tanh((a-.6)/.38))});
 pre.connect(sh);return{in:pre,out:sh}}

// 再生中に呼ぶ。now から ahead 秒先まで、0.05 秒ずつ区切って発音を予約する。
// ahead は 0.3〜0.4 秒にとどめる。予約した粒の音は鳴る前から計算の対象になるので、2 秒も先まで予約すると計算が間に合わず、音が途切れる
function pump(e,p,now,ahead){if(!(e.pt>=now))e.pt=now;while(e.pt<now+ahead){e.tick(e.pt,e.pt+.05,p);e.pt+=.05}}

// fn を ms ごとに呼び続け、止める関数を返す。画面が裏に回るとふつうのタイマーは 1 秒間隔ほどに間引かれることがあるので、
// 間引かれない Web Worker に時計をまかせる（Worker が使えない環境ではふつうのタイマーで代用）
function ticker(fn,ms){let id=0,w=null,url='';
 const plain=()=>{if(!id)id=setInterval(fn,ms)};
 try{url=URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`],{type:'text/javascript'}));w=new Worker(url);w.onmessage=()=>fn();w.onerror=()=>{w.terminate();plain()}}catch(e){plain()}
 return()=>{if(w){w.onmessage=null;w.terminate()}if(url)URL.revokeObjectURL(url);clearInterval(id);id=1}}

// OfflineAudioContext で T 秒を描画する。全部の発音を先に予約すると部品が数万個になって極端に遅いので、
// 0.25 秒ごとに描画を止め、次の 0.25 秒ぶんだけ予約する
async function render(oc,id,g,T,dest=oc.destination,space=false){
 const m=MAP[id],p=m.p(g),tg=oc.createGain(),step=.25;tg.gain.value=trim(id,g);const lm=limit(oc),pg=oc.createGain();pg.gain.value=post(id,g);tg.connect(lm.in);lm.out.connect(pg);pg.connect(dest);
 const e=create(oc).make(m.type,tg);if(space){e.space(true);await e.ready()}if(e.set)e.set(p);
 const step5=t=>{for(let i=0;i<5;i++)e.tick(t+i*.05,t+(i+1)*.05,p)}; // 画面での再生と同じ 0.05 秒刻みで呼ぶ（風や火の揺れの速さが刻みに依存するため）
 step5(0);
 for(let t=step;t<T;t+=step)oc.suspend(t).then(()=>{step5(t);oc.resume()});
 return oc.startRendering()}

// 立体のときの、それぞれの音の位置の説明。type は音源の種類、p は音源のパラメータ（MAP の p と同じ形）
const WHERE={wave:()=>'正面に、左から右まで広がる',wind:p=>'まわり全体'+(p.place==='家の外'?'（すき間風の笛は右前と左後ろ）':''),
 rain:p=>({'葉っぱ':'まわり全体','トタン屋根':'雨粒は頭の上','窓ガラス':'雨粒は正面の窓','テント':'雨粒は斜め上'})[p.surface]+(p.thunder?'、雷は毎回ちがう方向':''),
 bird:p=>p.kinds.length?SEAT.slice(0,p.count).map((x,i)=>`${x[1]} ${p.kinds[i%p.kinds.length]}`).join('、'):'',
 bug:p=>{const k=p.cast||[p.kind],n=k.filter(x=>/ゼミ|ヒグラシ/.test(x)).length;return k.length?'まわりの'+(n?n<k.length?'草むらと木の上':'木の上':'草むら'):''},
 fire:()=>'正面の足元',brook:()=>'目の前を左右に流れる'};
const where=(type,p)=>WHERE[type](p);

return{create,render,where,pump,ticker,limit,level,MAP,TABLE,MORNING,SEAT,LIFE,trim,post};
})();
