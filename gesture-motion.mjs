export const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const vectorSize = 30;

const add = (a, b) => a.map((value, i) => value + b[i]);
const subtract = (a, b) => a.map((value, i) => value - b[i]);
const scale = (a, factor) => a.map(value => value * factor);
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const length = vector => Math.hypot(...vector);
const unit = vector => scale(vector, 1 / length(vector));
const cross = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u];

export function palmCoordinates(points, aspect) {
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
  return [1, 5, 9, 13, 17].flatMap(finger => {
    const offset = subtract(point(finger + 3), point(finger));
    return [dot(offset, side), dot(offset, along), dot(offset, normal)].map(value => value / width);
  });
}

export function trackGesture(previous, value, time) {
  if (!previous || time - previous.last > 250) {
    return {state: {base: value, ready: time + 280, last: time}};
  }
  const state = previous;
  const elapsed = time - state.last;
  state.last = time;
  const delta = subtract(value, state.base);
  const strength = length(delta);
  if (!state.peak) {
    if (time >= state.ready && strength > .12) {
      state.peak = delta;
      state.began = time;
    } else {
      state.base = add(state.base, scale(delta, 1 - Math.exp(-elapsed / 220)));
    }
    return {state};
  }

  const duration = time - state.began;
  const peakStrength = length(state.peak);
  if (strength > peakStrength) state.peak = delta;
  if (strength > peakStrength * .43 && duration < 730) return {state};
  // Keep the resting position when a gesture returns. Rebase a held pose without emitting it.
  const gesture = duration >= 18 && duration < 730 ? unit(state.peak) : null;
  return {state: {base: gesture ? state.base : value, ready: time + 110, last: time}, gesture};
}

export function matchGesture(gesture, samples) {
  let best = {index: -1, distance: Infinity};
  let secondDistance = Infinity;
  samples.forEach((sample, index) => {
    const distance = length(subtract(gesture, sample));
    if (distance < best.distance) {
      secondDistance = best.distance;
      best = {index, distance};
    } else if (distance < secondDistance) {
      secondDistance = distance;
    }
  });
  return {...best, gap: secondDistance - best.distance};
}
