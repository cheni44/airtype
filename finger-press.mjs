// Distances use palm widths, so a closer camera does not require a larger tap.
const pressDistance = .05;
const releaseDistance = .022;
const restingBand = .018;

function newSlot(points, time) {
  return {
    base: points.slice(), ready: time + 120,
    previous: points.slice(), held: Array(5).fill(false)
  };
}

function pressAxes(points, offset, hand, finger) {
  const axes = [-points[offset + 1], points[offset + 2] * (hand === 0 ? -1 : 1)];
  if (finger === 0) axes.push(-points[offset]);
  return axes;
}

export function trackPress(previous, hands, time) {
  const motion = Array(30).fill(0);
  const heldMotion = Array(30).fill(0);
  const elapsed = previous ? time - previous.time : Infinity;
  const slots = hands.map((points, hand) => {
    if (!points) return null;
    const state = previous?.slots[hand];
    if (!state || elapsed > 220) return newSlot(points, time);

    for (let finger = 0; finger < 5; finger++) {
      const i = finger * 3;
      const current = pressAxes(points, i, hand, finger);
      const base = pressAxes(state.base, i, hand, finger);
      const last = pressAxes(state.previous, i, hand, finger);
      const travel = current.map((value, axis) => value - base[axis]);
      const distance = Math.max(...travel);
      const k = hand * 15 + i + 1;
      if (state.held[finger]) {
        if (distance <= releaseDistance) state.held[finger] = false;
      } else if (time >= state.ready && travel.some((d, axis) =>
        d >= pressDistance && current[axis] > last[axis] + .0005)) {
        state.held[finger] = true;
        motion[k] = distance;
      } else if (travel.every(d => Math.abs(d) < restingBand)) {
        // Freeze the reference during lifts too. Returning from a lifted pose
        // must not become a press because the reference followed the finger.
        const alpha = 1 - Math.exp(-elapsed / 800);
        for (let j = 0; j < 3; j++) state.base[i+j] += (points[i+j] - state.base[i+j]) * alpha;
      }
      if (state.held[finger]) heldMotion[k] = distance;
    }
    state.previous = points.slice();
    return state;
  });
  return {slots, time, motion, heldMotion};
}
