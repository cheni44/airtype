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

const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const average = points => ({
  x: mean(points.map(point => point.x)),
  y: mean(points.map(point => point.y))
});
const homeColumns = [0, 1, 2, 3, 6, 7, 8, 9];

export function alignHomeRow(fingertips, wrists, width) {
  const center = average(fingertips);
  const middle = mean(homeColumns);
  const variance = homeColumns.reduce((sum, x) => sum + (x - middle) ** 2, 0);
  const slope = axis => fingertips.reduce((sum, point, i) =>
    sum + (point[axis] - center[axis]) * (homeColumns[i] - middle), 0) / variance;
  const column = {x: slope('x'), y: slope('y')};
  const pitch = Math.hypot(column.x, column.y);
  if (column.x < pitch * .45 || pitch < width * .018 || pitch > width * .14) return null;

  const origin = {x: center.x - middle * column.x, y: center.y - middle * column.y};
  const residual = Math.sqrt(mean(fingertips.map((point, i) =>
    (point.x - origin.x - column.x * homeColumns[i]) ** 2 +
    (point.y - origin.y - column.y * homeColumns[i]) ** 2))) / pitch;
  if (residual > .8) return null;

  const wristCenter = average(wrists);
  const across = {x: -column.y / pitch, y: column.x / pitch};
  const palmSide = (wristCenter.x - center.x) * across.x + (wristCenter.y - center.y) * across.y;
  if (Math.abs(palmSide) < pitch * .25) return null;
  const scale = -Math.sign(palmSide) * pitch * .8;
  const row = {x: across.x * scale, y: across.y * scale};
  return {origin, column, row, pitch, wrists, homeResidual: residual};
}

export function fitKeyboard(samples, home) {
  // Keep the resting finger alignment fixed. Use the typed letters to fit the other rows.
  const groups = new Map();
  for (const {step, point} of samples) {
    if (step.k === 'Space') continue;
    const group = groups.get(step.k) ?? {step, taps: []};
    group.taps.push(point);
    groups.set(step.k, group);
  }
  const points = Array.from(groups.values(), ({step, taps}) => {
    const point = average(taps);
    return {x: step.x, y: step.y, px: point.x, py: point.y};
  });
  const {origin, column, pitch} = home;
  const variance = points.reduce((sum, point) => sum + point.y ** 2, 0);
  if (!variance) throw Error('敲擊位置不足，請重新跟打整句。');

  const slope = axis => points.reduce((sum, point) =>
    sum + point.y * (point['p' + axis] - origin[axis] - column[axis] * point.x), 0) / variance;
  const row = {x: slope('x'), y: slope('y')};
  const rowPitch = Math.hypot(row.x, row.y);
  const residual = Math.sqrt(mean(points.map(({x, y, px, py}) =>
    (px - origin.x - column.x * x - row.x * y) ** 2 +
    (py - origin.y - column.y * x - row.y * y) ** 2))) / pitch;
  const sameDirection = row.x * home.row.x + row.y * home.row.y > 0;
  const separation = Math.abs(column.x * row.y - column.y * row.x);
  if (!sameDirection || rowPitch < pitch * .25 || rowPitch > pitch * 1.65 ||
      separation < pitch * rowPitch * .5 || residual > .75) {
    throw Error('敲擊與鍵盤位置偏差太大，請放穩雙手後再重新校正。');
  }
  return {...home, row, residual};
}
