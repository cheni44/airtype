const fingers = [
  {name: '拇指', base: 1, angleName: 'IP'},
  {name: '食指', base: 5, angleName: 'PIP'},
  {name: '中指', base: 9, angleName: 'PIP'},
  {name: '無名指', base: 13, angleName: 'PIP'},
  {name: '小指', base: 17, angleName: 'PIP'}
];
const sides = ['左手', '右手'];
const palmEdges = [[0,1], [0,5], [5,9], [9,13], [13,17], [17,0]];

function jointAngle(points, indices, aspect) {
  const [from, joint, to] = indices.map(index => points[index]);
  const a = [from.x - joint.x, (from.y - joint.y) / aspect, from.z - joint.z];
  const b = [to.x - joint.x, (to.y - joint.y) / aspect, to.z - joint.z];
  const scale = Math.hypot(...a) * Math.hypot(...b);
  if (!scale) return null;
  const cosine = a.reduce((sum, value, i) => sum + value * b[i], 0) / scale;
  return Math.round(Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI);
}

export function describeGesture(vector, hands, aspect) {
  const motions = hands.flatMap((points, hand) => {
    if (!points) return [];
    return fingers.map(({name, base, angleName}, finger) => {
      const offset = (hand * fingers.length + finger) * 3;
      const strength = Math.hypot(...vector.slice(offset, offset + 3));
      const joint = base + (finger === 0 ? 2 : 1);
      return {hand, base, name: sides[hand] + name, tip: base + 3, joint, angleName, strength};
    });
  }).sort((a, b) => b.strength - a.strength);
  const strongest = motions[0]?.strength ?? 0;
  return motions.filter(motion => strongest > 0 && motion.strength >= strongest * .4)
    .slice(0, 2)
    .map(motion => ({
      ...motion,
      angle: jointAngle(hands[motion.hand], [motion.joint - 1, motion.joint, motion.joint + 1], aspect)
    }));
}

export function drawLandmarks(context, hands, width, height, motions, keys = {}, selector = null) {
  const radius = Math.max(2, width / 260);
  hands.forEach((points, hand) => {
    if (!points) return;
    const active = motions.filter(motion => motion.hand === hand);
    const x = point => (1 - point.x) * width;
    const y = point => point.y * height;
    const line = ([from, to]) => {
      context.moveTo(x(points[from]), y(points[from]));
      context.lineTo(x(points[to]), y(points[to]));
    };

    context.save();
    context.lineCap = 'round';
    context.lineWidth = radius * .75;
    context.strokeStyle = '#a0ebcf';
    context.beginPath();
    palmEdges.forEach(line);
    for (const {base} of fingers) {
      for (let i = base; i < base + 3; i++) line([i, i + 1]);
    }
    context.stroke();

    context.strokeStyle = '#ffcf6e';
    context.lineWidth = radius * 1.35;
    context.beginPath();
    for (const {base} of active) {
      for (let i = base; i < base + 3; i++) line([i, i + 1]);
    }
    context.stroke();

    points.forEach((point, index) => {
      const highlighted = active.some(motion => index >= motion.base && index <= motion.tip);
      context.fillStyle = highlighted ? '#ffcf6e' : '#c7f5e3';
      context.beginPath();
      context.arc(x(point), y(point), highlighted ? radius * 1.4 : radius, 0, Math.PI * 2);
      context.fill();
    });

    context.font = `bold ${Math.max(13, width / 42)}px system-ui`;
    context.lineWidth = 3;
    context.strokeStyle = '#102724';
    context.fillStyle = '#fff3d2';
    for (const {joint, tip} of active) {
      for (const index of [joint, tip]) {
        const point = points[index];
        const left = Math.max(2, Math.min(width - width / 23, x(point) + 7));
        const baseline = Math.max(15, y(point) - 6);
        context.strokeText(String(index), left, baseline);
        context.fillText(String(index), left, baseline);
      }
    }
    if (hand === 0) {
      for (const [finger, label] of Object.entries(keys)) {
        const point = points[fingers[finger].base + 3];
        const left = Math.max(3, Math.min(width - width / 23, x(point) - width / 80));
        const baseline = Math.max(19, y(point) - width / 44);
        context.strokeText(label, left, baseline);
        context.fillText(label, left, baseline);
      }
    } else if (selector) {
      const thumb = points[4], joint = points[selector.joint];
      context.strokeStyle = '#ffcf6e';
      context.lineWidth = radius * 1.5;
      context.beginPath();
      line([4, selector.joint]);
      context.stroke();
      for (const point of [thumb, joint]) {
        context.beginPath();
        context.arc(x(point), y(point), radius * 1.7, 0, Math.PI * 2);
        context.stroke();
      }
    }
    context.restore();
  });
}
