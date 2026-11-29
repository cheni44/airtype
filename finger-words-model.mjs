import {words} from './finger-words.mjs';
export const groups = ['qaz','wsx','edc','rfvtgb','yhnujm','ik','ol','p'];
export const names = ['左小指','左無名指','左中指','左食指','右食指','右中指','右無名指','右小指'];
export const digits = ['1','2','3','45','67','8','9','0'];
export const digitOptions = ids => [...new Set(ids.flatMap(i=>[...digits[i]]))];
export const signature = word => [...word].map(c => c===' ' ? -1 : groups.findIndex((group,i) => (group+digits[i]).includes(c)));
const byLength = new Map();
for (const word of words) {
  if (!byLength.has(word.length)) byLength.set(word.length,[]);
  byLength.get(word.length).push({word, code:signature(word)});
}
// Prefer primary finger matches, then corpus frequency. Targets never affect ranking.
export function candidates(taps) {
  const matches=[];
  for (const {word,code} of byLength.get(taps.length) ?? []) {
    let penalty=0;
    for (let i=0;i<code.length;i++) {
      const choice=taps[i].indexOf(code[i]);
      if (choice<0) {penalty=Infinity;break;}
      penalty+=choice;
    }
    if (Number.isFinite(penalty)) matches.push({word,penalty});
  }
  return matches.sort((a,b)=>a.penalty-b.penalty).map(m=>m.word);
}
export function classify(motions) {
  if (!motions.length) return [];
  const viable=motions.filter(m=>m.strength>=motions[0].strength*.75);
  const ids=viable.map(({base,hand})=>base===1 ? -1 : hand===0 ? (17-base)/4 : 4+(base-5)/4);
  if (ids.includes(-1)) return ids.every(i=>i===-1)?[-1]:[];
  return ids;
}
