export const phrase = 'This is a book';

export const keys = [
  ['1234567890', -.5, 2],
  ['QWERTYUIOP', -.25, 1],
  ['ASDFGHJKL;', 0, 0],
  ['ZXCVBNM,.', .5, -1]
].flatMap(([letters, offset, y]) =>
  Array.from(letters, (k, i) => ({k, x: i + offset, y, w: 1, h: 1}))
).concat(
  {k: 'Space', x: 4.5, y: -2, w: 5, h: 1},
  {k: 'Backspace', x: 10.25, y: 2, w: 1.5, h: 1},
  {k: 'Enter', x: 10.5, y: 0, w: 1, h: 1}
);

// Finger IDs are screen-left then screen-right, thumb through little finger.
export const phraseSteps = Array.from(phrase, letter => {
  const key = letter === ' ' ? 'Space' : letter.toUpperCase();
  return {
    ...keys.find(position => position.k === key),
    letter,
    fingers: {T: [1], H: [6], I: [7], S: [3], A: [4], B: [1, 6],
      O: [8], K: [7], Space: [0, 5]}[key]
  };
});

export function fitKeyboard(samples, wrists, width) {
  // Fit two image-space axes using one averaged position per distinct letter.
  const groups = new Map();
  for (const {step, point} of samples) {
    if (step.k === 'Space') continue;
    const group = groups.get(step.k) ?? {step, taps: []};
    group.taps.push(point);
    groups.set(step.k, group);
  }
  const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
  const points = Array.from(groups.values(), ({step, taps}) => ({
    x: step.x,
    y: step.y,
    px: mean(taps.map(tap => tap.x)),
    py: mean(taps.map(tap => tap.y))
  }));
  const center = Object.fromEntries(['x', 'y', 'px', 'py'].map(axis =>
    [axis, mean(points.map(point => point[axis]))]));
  const covariance = (a, b) => points.reduce((sum, point) =>
    sum + (point[a] - center[a]) * (point[b] - center[b]), 0);
  const xx = covariance('x', 'x'), xy = covariance('x', 'y'), yy = covariance('y', 'y');
  const determinant = xx * yy - xy * xy;
  if (!(determinant > 0)) throw Error('敲擊位置不足，請重新跟打整句。');

  const axis = coordinate => {
    const x = covariance('x', coordinate), y = covariance('y', coordinate);
    return [(yy * x - xy * y) / determinant, (xx * y - xy * x) / determinant];
  };
  const [ux, vx] = axis('px'), [uy, vy] = axis('py');
  const column = {x: ux, y: uy}, row = {x: vx, y: vy};
  const pitch = Math.hypot(ux, uy), rowPitch = Math.hypot(vx, vy);
  const origin = {
    x: center.px - ux * center.x - vx * center.y,
    y: center.py - uy * center.x - vy * center.y
  };
  const residual = Math.sqrt(mean(points.map(({x, y, px, py}) =>
    (px - origin.x - ux * x - vx * y) ** 2 +
    (py - origin.y - uy * x - vy * y) ** 2))) / pitch;
  if (ux <= 0 || pitch < width * .018 || pitch > width * .14 ||
      rowPitch < pitch * .25 || rowPitch > pitch * 1.65 ||
      Math.abs(ux * vy - uy * vx) < pitch * rowPitch * .5 || residual > .65) {
    throw Error('按鍵位置偏差太大，請確認鏡像及雙手位置後重新校正。');
  }
  return {origin, column, row, pitch, wrists, residual};
}
