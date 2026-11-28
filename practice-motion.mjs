export const gestures = ['w', 's', 'x', 'i', 'k', ','];
export const words = ['ski', 'six', 'kiss', 'swiss'];
export const exercise = words.join(' ');

const add = (a, b) => a.map((value, i) => value + b[i]);
const subtract = (a, b) => a.map((value, i) => value - b[i]);
const scale = (a, factor) => a.map(value => value * factor);
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const length = vector => Math.hypot(...vector);
const unit = vector => scale(vector, 1 / length(vector));
const cross = ([x,y,z], [u,v,w]) => [y*w-z*v, z*u-x*w, x*v-y*u];

export function palmCoordinates(points, finger, aspect) {
  const point = index => {
    const {x, y, z} = points[index];
    return [x, y / aspect, z];
  };
  const across = subtract(point(5), point(17));
  const width = length(across);
  if (width < .025) return null;
  const side = unit(across);
  const wristToFingers = subtract(point(9), point(0));
  const forward = subtract(wristToFingers, scale(side, dot(side, wristToFingers)));
  if (length(forward) < width * .20) return null;
  const along = unit(forward);
  const normal = cross(side, along);
  const offset = subtract(point(finger + 3), point(finger));
  return [dot(offset, side), dot(offset, along), dot(offset, normal)].map(value => value / width);
}

export function trackPulse(previous, value, time) {
  if (!value) return {};
  if (!previous || time - previous.last > 250) {
    return {state: {base: value, ready: time + 260, last: time}};
  }
  const state = previous;
  const elapsed = time - state.last;
  state.last = time;
  const delta = subtract(value, state.base);
  const strength = length(delta);
  if (!state.peak) {
    if (time >= state.ready && strength > .075) {
      state.peak = delta;
      state.began = time;
    } else {
      state.base = add(state.base, scale(delta, 1 - Math.exp(-elapsed / 220)));
    }
    return {state};
  }

  if (strength > length(state.peak)) state.peak = delta;
  const duration = time - state.began;
  if (strength > length(state.peak) * .43 && duration < 560) return {state};
  const pulse = duration >= 16 && duration < 560 ? state.peak : null;
  return {state: {base: value, ready: time + 100, last: time}, pulse};
}

export function candidatesFor(pulse, hand, examples) {
  return gestures.slice(hand * 3, hand * 3 + 3).map(letter => {
    const distance = Math.min(...examples[letter].map(example => length(subtract(pulse, example))));
    return {letter, distance};
  }).sort((a,b) => a.distance - b.distance);
}

export function rankCandidate(candidates, prior) {
  const best = candidates[0];
  const prefix = prior.split(/[^a-z]+/).at(-1);
  if (!prefix) return best;
  const matches = candidate => words.some(word => word.startsWith(prefix + candidate.letter));
  if (matches(best)) return best;
  return candidates.find(candidate => candidate.distance - best.distance <= .13 && matches(candidate)) ?? best;
}
