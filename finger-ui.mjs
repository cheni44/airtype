import {sentenceCorpus,sentenceHints} from './sentence-hints.mjs?v=20261129-10';
import {groups,names,signature,candidates,classify} from './finger-words-model.mjs?v=20261129-10';
const $=id=>document.getElementById(id);
const targets=['good','good2','123','food','book','room7','time','desk','water','play'];
let entries=[], train=true, targetIndex=0, correct=0, hits=0, trials=0, done=false;
let insert, show, lastKey='', corpus;
function renderHints() {
  const panel=$('fingerHints'), container=$('sentenceChoices');
  panel.hidden=train;
  if (train || $('fingerPanel').hidden) return;
  $('keyLetters').textContent=lastKey || '等待按鍵';
  $('cameraKey').textContent='最近一次敲擊　'+$('keyLetters').textContent;
  container.replaceChildren();
  const text=$('text'), start=text.selectionStart, end=text.selectionEnd;
  const before=text.value.slice(0,start);
  for (const hint of sentenceHints(before,entries,corpus)) {
    button(container,hint.sentence,()=>{
      text.setRangeText(hint.suffix,start,end,'end');
      clear();show('已採用候選句');
    });
  }
  $('sentenceEmpty').hidden=container.childElementCount>0;
}
const target=()=>targets[targetIndex%targets.length];
const optionsLabel=id=>groups[id].toUpperCase();
function joinChoices(left,right) {
  return left.flatMap(prefix=>right.map(suffix=>prefix+suffix)).slice(0,3);
}
function suggestions() {
  let list=[''], run=[];
  function flush() {
    if (!run.length) return;
    let words=run.every(e=>e.letter) ? [run.map(e=>e.letter).join('')]
      : candidates(run.map(e=>e.ids)).filter(word=>run.every((e,i)=>!e.letter || e.letter===word[i]));
    if (!train && run.length===entries.length) {
      const text=$('text'), before=text.value.slice(0,text.selectionStart);
      const preferred=sentenceHints(before,entries,corpus).map(h=>h.matchedWord).filter(w=>words.includes(w));
      words=[...new Set([...preferred,...words])];
    }
    words=words.slice(0,3);
    list=joinChoices(list,words);
    run=[];
  }
  for (const entry of entries) {
    if (entry.digit) {flush();list=list.map(prefix=>prefix+entry.digit);}
    else run.push(entry);
  }
  flush();
  return list;
}
function button(container,label,action) {
  const el=document.createElement('button');
  el.textContent=label; el.onclick=action; container.append(el); return el;
}
function render() {
  renderHints();
  $('fingerTarget').textContent=train?'試打　'+target()+' ␣':'英數混合輸入';
  $('fingerSequence').textContent=entries.length?entries.map(e=>e.digit??e.letter??e.ids.map(optionsLabel).join('／')).join(' → '):'輕壓手指後可直接選字母，也可連敲猜詞。拇指送出首選並加空格。';
  $('fingerStats').textContent='本輪 '+trials+' 次 · 指序完全正確 '+correct+' · 正解進前三 '+hits;
  $('fingerStats').hidden=!train;
  $('fingerNext').hidden=!train||!done;
  $('fingerBack').disabled=!entries.length||done;
  $('fingerFinish').disabled=!entries.length||done;
  const choices=$('fingerChoices');
  const letters=$('letterChoices');
  letters.replaceChildren();
  choices.replaceChildren();
  if (!entries.length||done) return;
  const last=entries.at(-1);
  if (last.ids) {
    for (const letter of last.ids.flatMap(id=>[...groups[id]])) {
      const option=button(letters,letter.toUpperCase(),()=>{
        selected=null;last.letter=letter;
        if (!train && entries.every(e=>e.letter || e.digit)) {
          commit(entries.map(e=>e.letter??e.digit).join(''),false);
        } else render();
      });
      option.setAttribute('aria-pressed',String(last.letter===letter));
    }
  }
  const list=suggestions();
  for (const value of list) button(choices,value,()=>commit(value,false));
  if (!list.length) choices.textContent='尚無符合的詞，可繼續輸入或撤回。';
}
function clear() {
  entries=[];done=false;selected=null;
  $('fingerReport').textContent='';
  render();
}
function commit(value,withSpace) {
  if (train) {
    const ideal=signature(target()), exact=entries.length===ideal.length&&entries.every((entry,i)=>entry.digit ? entry.digit===target()[i] : entry.ids[0]===ideal[i]);
    const list=suggestions();
    if (!withSpace) {
      $('fingerReport').textContent='已選 '+value+'，按拇指完成。';
      selected=value;return;
    }
    correct+=Number(exact);hits+=Number(list.slice(0,3).includes(target()));trials++;done=true;
    $('fingerReport').textContent=(exact?'指序正確':'指序有差異')+' · 輸出 '+value+' ␣ · '+(value===target()?'命中目標':'目標 '+target());
    render();
  } else {
    insert(value+(withSpace?' ':''));
    clear();
    show('已輸入 '+value+(withSpace?' ␣':''));
  }
}
let selected=null;
function space(fromThumb=false) {
  if (done) return;
  lastKey=fromThumb===true?'拇指 · Space':'畫面按鈕 · Space';
  if (entries.length) {
    const value=selected??suggestions()[0];
    if (value!==undefined) commit(value,true);
    else show('尚無符合的詞，可繼續輸入或撤回。');
  }
  else if (!train) {insert(' ');renderHints();show('已輸入 Space');}
}
export const fingerUI={
  init(append,status) {
    insert=append; show=status;
    const passage=$('articleSource');
    const loadCorpus=()=>{corpus=sentenceCorpus(passage.value);};
    loadCorpus();passage.addEventListener('input',loadCorpus);
    for (const event of ['input','select','keyup','click']) $('text').addEventListener(event,()=>{if (!train && !$('fingerPanel').hidden) render();});
    function lookup() {
      const word=$('fingerLookup').value.toLowerCase();
      if (/^[a-z0-9 ]+$/.test(word) && /[0-9 ]/.test(word)) {
        $('fingerIdeal').textContent=signature(word).map((id,i)=>/[0-9]/.test(word[i])?word[i]+' · '+(word[i]==='0'?'舉手握拳':'伸出 '+word[i]+' 指'):id===-1?'Space · 任一拇指':word[i].toUpperCase()+' · '+names[id]+'（'+optionsLabel(id)+'）').join(' → ');return;
      }
      if (!/^[a-z]+$/.test(word)) { $('fingerIdeal').textContent='請輸入英文字母、數字或空格。';return; }
      const code=signature(word), list=candidates(code.map(i=>[i]));
      const rank=list.indexOf(word)+1;
      $('fingerIdeal').textContent=code.map(i=>names[i]).join(' → ')+' · '+list.length+' 詞 · 前三 '+(list.slice(0,3).join('、')||'無')+' · '+(rank?'目標排名 '+rank:'目標未收錄');
    }
    $('fingerLookup').oninput=lookup;lookup();
    $('fingerFinish').onclick=space;
    $('fingerBack').onclick=()=>{selected=null;entries.pop();render();};
    $('fingerNext').onclick=()=>{targetIndex++;clear();};
    $('fingerRetry').onclick=clear;
  },
  controls(active,training) {
    if (train!==training || !active) lastKey='';
    $('cameraKey').hidden=!active || training;
    train=training; $('fingerPanel').hidden=!active;
    $('use').classList.toggle('finger-training',active&&train);
    render();
  },
  clear, space, refresh:render,
  number(digit) {
    if (done) return;
    selected=null;
    entries.push({digit});
    lastKey='手勢數字 '+digit;render();show(lastKey);
  },
  tap(motions) {
    const ids=classify(motions);
    if (done) return;
    if (!ids.length) {
      lastKey='拇指與其他手指同時動作，未輸入';renderHints();return;
    }
    if (ids[0]===-1) {space(true);return;}
    selected=null;
    lastKey=ids.map(i=>names[i]+' · '+[...groups[i].toUpperCase()].join(' ')).join(' ／ ');
    entries.push({ids});render();
    show('按下 '+ids.map(i=>names[i]+' '+optionsLabel(i)).join('／'));
  }
};
