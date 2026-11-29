// A small browser-local linear CTC model. Index zero is the blank symbol.
const symbols = '_abcdefghijklmnopqrstuvwxyz ';
const dimension = 39; // 2 × (15 finger offsets + 2 wrist offsets + visibility), motion, motion change, bias
const stride = symbols.length;
export const normalize = text => text.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/ +/g, ' ').trim();
export function sentences(text) {
  const lines = [];
  for (const part of text.split(/[.!?;\n]+/)) {
    let line = '';
    for (const word of normalize(part).split(' ').filter(Boolean)) {
      if (line && line.length + word.length >= 52) { lines.push(line); line = ''; }
      line += (line ? ' ' : '') + word;
    }
    if (line) lines.push(line);
  }
  return lines;
}
export function features(frames) {
  const bases = [], previous = [];
  let lastEnergy = 0;
  return frames.map(({hands}) => {
    let energy = 0;
    const x = [];
    hands.forEach((hand, i) => {
      if (!hand) { previous[i] = null; x.push(...Array(18).fill(0)); return; }
      bases[i] ??= hand;
      for (let j = 0; j < 17; j++) {
        const delta = (hand[j] - bases[i][j]) * (j >= 15 ? 1 / bases[i][17] : 1);
        x.push(Math.max(-3, Math.min(3, delta * 4)));
        if (previous[i]) energy += Math.abs(hand[j] - previous[i][j]) * (j >= 15 ? 1 / bases[i][17] : 1);
      }
      previous[i] = hand;
      x.push(1);
    });
    energy = Math.min(3, energy);
    x.push(energy, energy - lastEnergy, 1);
    lastEnergy = energy;
    return x;
  });
}
const logAdd = (a, b) => a === -Infinity ? b : b === -Infinity ? a : Math.max(a,b) + Math.log1p(Math.exp(-Math.abs(a-b)));
function predict(weights, x, ids) {
  const p = new Float64Array(stride).fill(-Infinity);
  let total = -Infinity;
  for (const k of ids) {
    let score = 0;
    for (let j = 0; j < dimension; j++) score += x[j] * weights[j*stride+k];
    p[k] = score;
    total = logAdd(total, score);
  }
  for (const k of ids) p[k] -= total;
  return p;
}
function step(weights, xs, label, ids) {
  const states = [0];
  for (const c of label) states.push(symbols.indexOf(c),0);
  const n = states.length, tMax = xs.length;
  const skip = s => s >= 2 && states[s] && states[s] !== states[s-2];
  const probs = xs.map(x => predict(weights,x,ids));
  const alpha = [];
  let prev = new Float64Array(n).fill(-Infinity);
  prev[0] = 0;
  for (const p of probs) {
    const row = prev.map((v,s) => p[states[s]] + logAdd(logAdd(v, prev[s-1] ?? -Infinity), skip(s) ? prev[s-2] : -Infinity));
    alpha.push(row); prev = row;
  }
  const total = logAdd(prev[n-1],prev[n-2]);
  if (!Number.isFinite(total)) return;
  let beta = new Float64Array(n).fill(-Infinity);
  beta[n-1] = beta[n-2] = 0;
  const gradient = new Float64Array(weights.length);
  for (let t = tMax-1; t >= 0; t--) {
    const p = probs[t], diff = p.map(v => -Math.exp(v));
    for (let s=0; s<n; s++) diff[states[s]] += Math.exp(alpha[t][s]+beta[s]-total);
    for (let j=0; j<dimension; j++) for (const k of ids) gradient[j*stride+k] += xs[t][j]*diff[k];
    const next = beta.map((v,s) => v+p[states[s]]);
    beta = next.map((v,s) => logAdd(logAdd(v,next[s+1] ?? -Infinity), skip(s+2) ? next[s+2] : -Infinity));
  }
  for (let i=0;i<weights.length;i++) weights[i] += .65*gradient[i]/tMax;
}
export function fit(samples) {
  const ids = [...new Set([0,...samples.flatMap(s => [...s.label].map(c => symbols.indexOf(c)))])];
  const weights = new Float64Array(dimension*stride);
  const data = samples.map(s => ({xs: features(s.frames), label:s.label}));
  for (let epoch=0;epoch<32;epoch++) for (const {xs,label} of data) step(weights,xs,label,ids);
  const counts = {};
  for (const {label} of samples) for (let i=0;i<label.length;i++) {
    const key = ('^'+label).slice(i,i+2); counts[key]=(counts[key]||0)+1;
  }
  return {weights,ids,counts};
}
// Prefix beam search keeps separate paths ending in a blank or a letter.
export function decode(model, frames, contextWeight=0) {
  let beam = [['',[0,-Infinity]]];
  for (const x of features(frames)) {
    const p = predict(model.weights,x,model.ids), next = new Map();
    function add(key,slot,score) {
      const pair = next.get(key) ?? [-Infinity,-Infinity];
      pair[slot]=logAdd(pair[slot],score); next.set(key,pair);
    }
    for (const [prefix,[blank,letter]] of beam) {
      const total = logAdd(blank,letter); add(prefix,0,total+p[0]);
      for (const k of model.ids) if (k) {
        const c=symbols[k], last=prefix.at(-1), repeated=c===last;
        if (repeated) add(prefix,1,letter+p[k]);
        const key=(last??'^')+c;
        add(prefix+c,1,(repeated?blank:total)+p[k]+contextWeight*Math.log1p(model.counts[key]??0));
      }
    }
    beam=[...next].sort((a,b)=>logAdd(...b[1])-logAdd(...a[1])).slice(0,12);
  }
  return beam[0][0];
}
