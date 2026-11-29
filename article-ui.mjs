import {sentences,normalize} from './article-model.mjs?v=20261129-1';
import {palmCoordinates} from './gesture-motion.mjs?v=20261129-1';
const $ = id => document.getElementById(id);
const key = 'airtype-article-sessions-v1';
let samples=[], lines=[], index=0, frames=null, worker=null, modelDirty=true, camera=false;
let started, benchmark;
let status, append, train=true, busy=false, last=0, database;
function openSamples() {
  return new Promise((resolve,reject) => {
    const req=indexedDB.open(key,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('sentences',{autoIncrement:true});
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  });
}
function transaction(action,write=false) {
  return new Promise((resolve,reject)=>{
    const tx=database.transaction('sentences',write?'readwrite':'readonly');
    const req=action(tx.objectStore('sentences'));
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=tx.onerror=()=>reject(tx.error);
  });
}
function render() {
  const recording=frames!==null;
  $('articlePrompt').textContent=lines[index] ? '跟打　'+lines[index] : '貼上另一段英文，或重新練習這篇。';
  $('articleStats').textContent='本機已存 '+samples.length+' 句 · 已涵蓋 '+new Set(samples.map(s=>s.label).join('').replace(/ /g,'')).size+'/26 個字母';
  $('articleRecord').textContent=recording?'完成並儲存':index>=lines.length && lines.length?'重練這篇':'開始錄句';
  $('articleRecord').disabled=busy||!camera||!database||!lines.length;
  $('articleSpeak').disabled=busy||!camera||!samples.length;
  $('articleSpeak').textContent=busy?'辨識中…':recording?'完成辨識':'開始輸入一句';
  $('articleCancel').hidden=!recording;
  $('articleSource').disabled=recording||busy;
}
function reset() {
  benchmark=null; $('articleFinish').hidden=true;
  frames=null;
  worker?.terminate(); worker=null; modelDirty=true;
  busy=false; render();
}
function begin() {
  started=performance.now(); benchmark=null; $('articleFinish').hidden=true;
  frames=[]; last=-Infinity; render();
  status('雙手先自然停一下，再依 QWERTY 指法連續輸入，空格也做敲擊動作。');
}
async function save() {
  if (!frames) {
    if (index>=lines.length) index=0;
    begin(); return;
  }
  const label=lines[index], recording=frames;
  const repeated=[...label].filter((c,i)=>i && c===label[i-1]).length;
  if (recording.length < label.length+repeated || !recording.length) {
    frames=null; render(); status('有效追蹤時間太短，請重新錄製這句。'); return;
  }
  frames=null; busy=true; render();
  try {
    const sample={label,frames:recording};
    await transaction(store=>store.add(sample),true);
    samples.push(sample); modelDirty=true; index++;
    status('這句已存到本機。');
  } catch {status('本機儲存失敗，請檢查瀏覽器儲存空間。');}
  finally {busy=false; render();}
}
function errorRate(predicted, reference) {
  let row=Array.from({length:reference.length+1},(_,i)=>i);
  for (const c of predicted) {
    const next=[row[0]+1];
    for (let j=1;j<=reference.length;j++) next.push(Math.min(next[j-1]+1,row[j]+1,row[j-1]+Number(c!==reference[j-1])));
    row=next;
  }
  return Math.round(100*row.at(-1)/reference.length)+'%';
}
function recognize() {
  if (!frames) {begin(); return;}
  const recording=frames; frames=null;
  if (recording.length<2) {render(); status('尚未錄到手勢，請重試。'); return;}
  busy=true; render();
  try {
    worker??=new Worker(new URL('./article-worker.mjs?v=20261129-1',import.meta.url),{type:'module'});
    worker.onerror=()=>{reset(); status('無法載入文章模型，請重新試一次。');};
    worker.onmessage=({data})=>{
      busy=false;
      if (data.error) {reset(); status('辨識失敗，請重試。'); return;}
      modelDirty=false;
      const reference=normalize($('articleReference').value);
      $('articleScore').textContent=reference?'字元錯誤率 · 純手勢 '+errorRate(data.raw,reference)+' ／ 加上下文 '+errorRate(data.contextual,reference):'';
      const result=$('articleContext').checked?data.contextual:data.raw;
      $('articleResult').textContent='純手勢「'+data.raw+'」　加上下文「'+data.contextual+'」';
      const prefix=$('text').value;
      if (result) append(result);
      if (reference) {
        benchmark={reference,prefix,started};
        $('articleFinish').hidden=false;
      }
      status(result?'已輸出這句的辨識結果。':'未辨識出字母，可補錄相同字母的其他句子。');
      render();
    };
    const inputs=sequence=>sequence.map(({hands})=>({hands}));
    worker.postMessage({frames:inputs(recording),samples:modelDirty?samples.map(s=>({label:s.label,frames:inputs(s.frames)})):null});
  } catch {reset(); status('無法啟動辨識，請重試。');}
}
export const article={
  init(show,insert) {
    status=show; append=insert;
    $('articleFinish').onclick=()=>{
      if (!benchmark) return;
      const {prefix,reference,started}=benchmark;
      const value=$('text').value;
      if (!value.startsWith(prefix)||normalize(value.slice(prefix.length))!==reference) {
        status('請將本次輸出修正為測試原文，再完成計速。'); return;
      }
      const wpm=(reference.length/5)*60000/(performance.now()-started);
      $('articleScore').textContent+=' · 含修正 '+wpm.toFixed(1)+' WPM';
      benchmark=null; $('articleFinish').hidden=true;
    };
    function parse() {lines=sentences($('articleSource').value); index=0; render();}
    $('articleSource').oninput=parse; parse();
    $('articleRecord').onclick=save; $('articleSpeak').onclick=recognize;
    $('articleCancel').onclick=()=>{frames=null; render(); status('已放棄這次錄製，可以重錄。');};
    openSamples().then(async db=>{
      database=db; samples=await transaction(store=>store.getAll()); render();
    }).catch(()=>{database=null; $('articleStats').textContent='無法讀取本機樣本。';});
  },
  controls(scheme,mode,active) {
    camera=active; train=mode==='train';
    $('articlePanel').hidden=scheme!=='article'||!train;
    $('articleUse').hidden=scheme!=='article'||train;
    render();
  },
  reset,
  frame(hands,time,aspect) {
    if (!frames || time-last<45) return [];
    const values=hands.map(hand=>{
      const local=hand&&palmCoordinates(hand,aspect);
      if (!local) return null;
      const width=Math.hypot(hand[5].x-hand[17].x,(hand[5].y-hand[17].y)/aspect,hand[5].z-hand[17].z);
      return [...local,hand[0].x,hand[0].y/aspect,width].map(v=>Math.round(v*10000)/10000);
    });
    if (!values.some(Boolean)) return [];
    if (frames.length>=1200) {frames=null; render(); status('錄製超過一分鐘，請縮短句子再試。'); return [];}
    last=time; frames.push({t:time,hands:values, joints:hands.map(hand=>hand?.map(({x,y,z})=>[x,y,z].map(v=>Math.round(v*10000)/10000))??null)}); return [];
  }
};
