import {groups,names,signature,candidates,classify,digits,digitOptions} from './finger-words-model.mjs?v=20261129-3';
const $=id=>document.getElementById(id);
const targets=['good','food','book','time','word','quick','open','desk','water','play'];
let taps=[], results=null, train=true, targetIndex=0, correct=0, hits=0, trials=0;
let insert, show;
let numeric=false, practiceIndex=0, pendingDigits=[];
const exercise='1234567890 ';
function optionsLabel(id) {return groups[id].toUpperCase()+' / '+digits[id];}
function digitRender() {
  const key=exercise[practiceIndex];
  $('fingerTarget').textContent=train?'試打　'+(key===' '?'Space':key):'數字輸入';
  $('fingerSequence').textContent='左手 小指 1 · 無名指 2 · 中指 3 · 食指 4/5　｜　右手 食指 6/7 · 中指 8 · 無名指 9 · 小指 0　｜　雙手拇指 Space';
  $('fingerChoices').replaceChildren();
  for (const digit of pendingDigits) {
    const button=document.createElement('button');
    button.textContent=digit; button.onclick=()=>acceptDigit(digit);
    $('fingerChoices').append(button);
  }
  for (const id of ['fingerStats','fingerFinish','fingerBack','fingerNext']) $(id).hidden=true;
}
function acceptDigit(key) {
  pendingDigits=[];
  if (train) {
    const expected=exercise[practiceIndex];
    const answered=key===expected;
    if (answered) practiceIndex=(practiceIndex+1)%exercise.length;
    $('fingerReport').textContent=answered?'正確 · '+(key===' '?'Space':key):'收到 '+(key===' '?'Space':key)+'，請再試一次。';
  } else {
    insert(key); $('fingerReport').textContent='已輸入 '+(key===' '?'Space':key);
  }
  render();
}
function space() {
  if (numeric) {
    if (pendingDigits.length) {show('先選定數字，再輸入空格。');return;}
    acceptDigit(' ');return;
  }
  if (results!==null) {show(train?'可以進入下一詞。':'請選候選詞，選定後會加上空格。');return;}
  if (taps.length) finish();
  else if (!train) {insert(' ');show('已輸入 Space');}
}
const target=()=>targets[targetIndex%targets.length];
const labels=options=>options.map(i=>names[i]+' '+optionsLabel(i)).join('／');
function render() {
  if (numeric) {digitRender();return;}
  $('fingerFinish').hidden=$('fingerBack').hidden=false;
  $('fingerTarget').textContent=train?'試打　'+target():'自由輸入';
  $('fingerSequence').textContent=taps.length?taps.map(options=>options.map(i=>groups[i].toUpperCase()).join('/')).join(' → '):'雙手自然並排，點一下再回位。左／右拇指 = Space，可結束單字。';
  $('fingerStats').textContent='本輪 '+trials+' 詞 · 指序完全正確 '+correct+' · 正解進前三 '+hits;
  $('fingerStats').hidden=!train;
  $('fingerNext').hidden=!train || results===null;
  $('fingerFinish').disabled=!taps.length || results!==null;
  $('fingerBack').disabled=!taps.length || results!==null;
}
function clear() {
  taps=[]; results=null; pendingDigits=[];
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
      const word=$('fingerLookup').value.toLowerCase();
      if (/^[a-z0-9 ]+$/.test(word) && /[0-9 ]/.test(word)) {
        $('fingerIdeal').textContent=signature(word).map((id,i)=>id===-1?'Space · 任一拇指':word[i].toUpperCase()+' · '+names[id]+'（'+optionsLabel(id)+'）').join(' → ');return;
      }
      if (!/^[a-z]+$/.test(word)) { $('fingerIdeal').textContent='請輸入英文字母、數字或空格。';return; }
      const code=signature(word), list=candidates(code.map(i=>[i]));
      const rank=list.indexOf(word)+1;
      $('fingerIdeal').textContent=code.map(i=>names[i]).join(' → ')+' · '+list.length+' 詞 · 前三 '+(list.slice(0,3).join('、')||'無')+' · '+(rank?'目標排名 '+rank:'目標未收錄');
    }
    $('fingerRange').onchange=()=>{numeric=$('fingerRange').value==='digits';clear();};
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
  clear, space,
  tap(motions) {
    const ids=classify(motions);
    if (!ids.length) return;
    if (ids[0]===-1) {space();return;}
    if (numeric) {
      if (pendingDigits.length) return;
      const choices=digitOptions(ids);
      if (choices.length===1) acceptDigit(choices[0]);
      else {
        pendingDigits=choices;
        $('fingerReport').textContent=labels(ids)+' · 請點選數字';render();
      }
      return;
    }
    if (results!==null) return;
    taps.push(ids); render(); show(labels(ids));
  }
};
