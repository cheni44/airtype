const groups = [
  {id: 'qwer', joint: 18, keys: {1: 'R', 2: 'E', 3: 'W', 4: 'Q'}},
  {id: 't', joint: 14, keys: {1: 'T'}}
];
export const drill = 'RTRQWER';
export const tips = [4, 8, 12, 16, 20];

// Image coordinates share the width scale after correcting the vertical axis.
export function chooseRightGroup(hand, aspect) {
  const distance = (from, to) => {
    const a = hand[from], b = hand[to];
    return Math.hypot(a.x - b.x, (a.y - b.y) / aspect, (a.z - b.z) * .45);
  };
  const width = distance(5, 17);
  if (width < .025) return null;
  const [first, second] = groups.map(group =>
    ({...group, distance: distance(4, group.joint) / width})).sort((a, b) => a.distance - b.distance);
  return first.distance <= .41 && second.distance - first.distance >= .12 ? first : null;
}

export function settleRightGroup(previous, group, time) {
  const since = group?.id === previous?.group?.id ? previous?.since ?? time : time;
  return {group, since, ready: Boolean(group && time - since >= 125)};
}

export function leftKey(motion, group) {
  if (!group) return null;
  const [first, second] = tips.map((_, finger) => ({
    finger, weight: Math.hypot(...motion.slice(finger * 3, finger * 3 + 3))
  })).sort((a, b) => b.weight - a.weight);
  return first.weight > second.weight * 1.25 ? group.keys[first.finger] ?? null : null;
}
