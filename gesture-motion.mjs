export const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const vectorSize = 30;
export const poseSize = 28;
const fingerBases = [1, 5, 9, 13, 17];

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
  return fingerBases.flatMap(finger => {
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

export function handPose(points, aspect) {
  const point = index => {
    const {x, y, z} = points[index];
    return [x, y / aspect, z];
  };
  const width = length(subtract(point(5), point(17)));
  if (width < .025) return null;
  const angles = fingerBases.flatMap(base => [base + 1, base + 2].map(index => {
    const a = subtract(point(index - 1), point(index));
    const b = subtract(point(index + 1), point(index));
    const span = length(a) * length(b);
    if (!span) return 0;
    return Math.acos(Math.max(-1, Math.min(1, dot(a, b) / span))) / Math.PI;
  }));
  return angles.concat(fingerBases.slice(1).map(base =>
    Math.min(2, length(subtract(point(base + 3), point(4))) / width)));
}

export function gestureDistance(a, b) {
  const motionDistance = length(subtract(a.motion, b.motion));
  if (!a.pose || !b.pose) return motionDistance;

  // The shape of a resting hand is irrelevant to a gesture performed with the other hand.
  let poseDistance = 0, totalWeight = 0;
  for (let hand = 0; hand < 2; hand++) {
    const motionOffset = hand * vectorSize / 2;
    const poseOffset = hand * poseSize / 2;
    const to = poseOffset + poseSize / 2;
    const weight = Math.min(length(a.motion.slice(motionOffset, motionOffset + vectorSize / 2)),
      length(b.motion.slice(motionOffset, motionOffset + vectorSize / 2)));
    const shapeDifference = length(subtract(a.pose.slice(poseOffset, to), b.pose.slice(poseOffset, to)));
    poseDistance += weight * Math.min(1, shapeDifference);
    totalWeight += weight;
  }
  if (totalWeight < .05) return motionDistance;
  return .83 * motionDistance + .17 * poseDistance / totalWeight;
}

export function matchGesture(gesture, records, ignoredIndex = -1) {
  let best = {index: -1, distance: Infinity};
  let secondDistance = Infinity;
  records.forEach(({examples}, index) => {
    if (index === ignoredIndex) return;
    const distance = Math.min(...examples.map(example => gestureDistance(gesture, example)));
    if (distance < best.distance) {
      secondDistance = best.distance;
      best = {index, distance};
    } else if (distance < secondDistance) {
      secondDistance = distance;
    }
  });
  const examples = records[best.index]?.examples ?? [];
  // Allow additional variation only for letters the user has demonstrated consistently.
  const spread = examples.length >= 3
    ? Math.max(...examples.flatMap((example, i) =>
      examples.slice(i + 1).map(other => gestureDistance(example, other))))
    : 0;
  const radius = .68 + Math.min(.12, spread * .20);
  return {...best, radius, gap: secondDistance - best.distance};
}
