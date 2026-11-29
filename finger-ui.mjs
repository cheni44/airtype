import {groups,names,signature,candidates,classify} from './finger-words-model.mjs';
const $=id=>document.getElementById(id);
const targets=['good','food','book','time','word','quick','open','desk','water','play'];
let taps=[], results=null, train=true, targetIndex=0, correct=0, hits=0, trials=0;
let insert, show;
const target=()=>targets[targetIndex%targets.length];
const labels=options=>options.map(i=>names[i]+' '+groups[i].toUpperCase()).join('／');
function render() {
  $('fingerTarget').textContent=train?'試打　'+target():'自由輸入';
  $('fingerSequence').textContent=taps.length?taps.map(options=>options.map(i=>groups[i].toUpperCase()).join('/')).join(' → '):'雙手自然並排，點一下再回位。拇指或「結束單字」送出。';
  $('fingerStats').textContent='本輪 '+trials+' 詞 · 指序完全正確 '+correct+' · 正解進前三 '+hits;
  $('fingerStats').hidden=!train;
  $('fingerNext').hidden=!train || results===null;
  $('fingerFinish').disabled=!taps.length || results!==null;
  $('fingerBack').disabled=!taps.length || results!==null;
}
function clear() {
  taps=[]; results=null;
  $('fingerChoices').replaceChildren();
  $('fingerReport').textContent='';
  render();
}
function finish() {
  if (!taps.length || results!==null) return;
  results=candidates(taps);
  let report='相機指序符合 '+results.length+' 詞';
  if (train) {
    const ideal=signature(target()), baseline=candidates(ideal.map(i=>[i]));
    const exact=ideal.length===taps.length && ideal.every((id,i)=>taps[i][0]===id);
    trials++; correct+=Number(exact); hits+=Number(results.slice(0,3).includes(target()));
    const rank=baseline.indexOf(target())+1;
    report+=' · 理想指序 '+baseline.length+' 詞，正解第 '+rank+' 名 · '+(exact?'指序正確':'預期 '+ideal.map(i=>groups[i].toUpperCase()).join(' → '));
  }
  $('fingerReport').textContent=report;
  for (const word of results.slice(0,3)) {
    const el=document.createElement(train?'span':'button');
    el.textContent=word;
    if (!train) el.onclick=()=>{insert(word+' ');clear();show('已輸入 '+word);};
    $('fingerChoices').append(el);
  }
  render();
}
export const fingerUI={
  init(append,status) {
    insert=append; show=status;
    function lookup() {
      const word=$('fingerLookup').value.trim().toLowerCase();
      if (!/^[a-z]+$/.test(word)) { $('fingerIdeal').textContent='請輸入一個英文單字。';return; }
      const code=signature(word), list=candidates(code.map(i=>[i]));
      const rank=list.indexOf(word)+1;
      $('fingerIdeal').textContent=code.map(i=>names[i]).join(' → ')+' · '+list.length+' 詞 · 前三 '+(list.slice(0,3).join('、')||'無')+' · '+(rank?'目標排名 '+rank:'目標未收錄');
    }
    $('fingerLookup').oninput=lookup;
    lookup();
    $('fingerFinish').onclick=finish;
    $('fingerBack').onclick=()=>{taps.pop();render();};
    $('fingerNext').onclick=()=>{targetIndex++;clear();};
    $('fingerRetry').onclick=clear;
  },
  controls(active,training) {
    train=training; $('fingerPanel').hidden=!active;
    $('use').classList.toggle('finger-training',active&&train);
    render();
  },
  clear, finish,
  tap(motions) {
    if (results!==null) return;
    const ids=classify(motions);
    if (!ids.length) return;
    if (ids[0]===-1) {finish();return;}
    taps.push(ids); render(); show(labels(ids));
  }
};
