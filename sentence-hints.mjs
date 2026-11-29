import {signature} from './finger-words-model.mjs?v=20261129-9';

// Small local phrase corpus. A user's practice passage supplies additional sequences.
const examples = `This is a book. This is a good idea. This is my first time.
It is on my desk. It is time to go. It is a good day.
The soup tastes good. The food tastes good. The food is ready.
We ordered food for lunch. We ordered a book online. We need more time.
I would like some food. I would like a glass of water. I would like to try again.
I have a question. I have some time today. I have a good idea.
I will see you tomorrow. I will be there soon. I will check it today.
I need more time. I need some water. I need to go home.
Can you help me? Can you send me the file? Can we meet tomorrow?
Let me know when you are ready. Please let me know. Please send me the details.
Thank you for your help. Thank you for your time. Have a good day.
Good morning everyone. Good to see you. See you soon. See you tomorrow.
The meeting is in room 2. Meet me in room 7. I read a book today.`;
const tokenize = text => text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
function phrases(text) {
  return (text.match(/[^.!?\n]+[.!?]?/g) ?? []).map(s=>({
    words:tokenize(s), end:s.trim().match(/[.!?]$/)?.[0]??'.'
  })).filter(s=>s.words.length);
}
const defaults=phrases(examples);
export function sentenceCorpus(passage) {return [...phrases(passage),...defaults];}

export function sentenceHints(before, entries, corpus) {
  const fragment=before.match(/[a-z0-9']*$/i)[0];
  const start=before.length-fragment.length;
  const prefix=before.slice(0,start);
  const context=tokenize(prefix.split(/[.!?\n]/).at(-1));
  if (!context.length && !fragment && !entries.length) return [];
  const ranked=[];
  for (const {words,end} of corpus) {
    for (let i=0;i<words.length;i++) {
      const word=words[i];
      if (!word.startsWith(fragment.toLowerCase())) continue;
      const tail=word.slice(fragment.length);
      const code=signature(tail);
      if (!entries.every((e,j)=>(e.digit || e.letter) ? tail[j]===(e.digit || e.letter) : e.ids.includes(code[j]))) continue;
      let overlap=0;
      while (overlap<i && overlap<context.length && words[i-overlap-1]===context.at(-overlap-1)) overlap++;
      if (context.length && !overlap || !context.length && i!==0) continue;
      let suffix=words.slice(i).join(' ').slice(fragment.length)+end;
      const currentSentence=before.split(/[.!?\n]/).at(-1).trimStart();
      if (!currentSentence) suffix=suffix.charAt(0).toUpperCase()+suffix.slice(1);
      const sentence=currentSentence+suffix;
      const exact=entries.length>0 && entries.length===tail.length;
      ranked.push({suffix,sentence, matchedWord:overlap && exact ? tail : null, score:overlap*10+Number(exact)*3});
    }
  }
  const seen=new Set();
  return ranked.sort((a,b)=>b.score-a.score).filter(h=>{
    if (seen.has(h.suffix)) return false;
    seen.add(h.suffix);return true;
  }).slice(0,3);
}
