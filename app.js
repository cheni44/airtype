import {trackNumber} from './digit-pose.mjs?v=20261129-9';
import {trackPress} from './finger-press.mjs?v=20261129-9';
import {fingerUI} from './finger-ui.mjs?v=20261129-9';
import {article} from './article-ui.mjs?v=20261129-9';
import {loadModel} from './hand-model.mjs?v=20261129-9';
import {alphabet, gestureDistance, handPose, matchGesture, palmCoordinates, poseSize, trackGesture, vectorSize} from './gesture-motion.mjs?v=20261129-9';

import {describeGesture, drawLandmarks} from './training-overlay.mjs?v=20261129-9';

import {chooseRightGroup, drill, leftKey, settleRightGroup} from './qwert-code.mjs?v=20261129-9';

const $ = id => document.getElementById(id);
const video = $('video');
const preview = $('preview');
const context = preview.getContext('2d');
const text = $('text');
const storageKey = 'airtype-gesture-samples-v2';
const legacyStorageKey = 'airtype-gesture-samples-v1';
const requiredExamples = 3;
const maximumExamples = 6;
const emptyHand = Array(vectorSize / 2).fill(0);
const emptyPose = Array(poseSize / 2).fill(0);
const records = readRecords();
const params = new URLSearchParams(location.search);
let scheme = params.get('scheme');
if (!['article','qwert','fingers'].includes(scheme)) scheme = 'custom';
let mode = scheme !== 'custom' ? 'train' : defaultTarget() === alphabet.length ? 'use' : 'train';
if (scheme === 'fingers' && params.get('mode') === 'use') mode = 'use';
let trainingTarget = -1, lastCaptureIndex = records.length - 1;
let model, stream, cameraAttempt, frame, previousFrame;
let numberPose, tracking, handMask = 0, messageUntil = 0;
let peakMotions = [], peakPose = null, recordedPose;
let selector, tapGroup, drillIndex = 0;

function finiteVector(value, size) {
  return Array.isArray(value) && value.length === size && value.every(Number.isFinite);
}

function validMotion(motion) {
  return finiteVector(motion, vectorSize) && Math.abs(Math.hypot(...motion) - 1) <= .01;
}

function readRecords() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(stored)) {
      const restored = [];
      for (const record of stored.slice(0, alphabet.length)) {
        if (!Array.isArray(record?.examples)) break;
        const examples = record.examples.filter(example => validMotion(example?.motion) &&
          (example.pose === null || finiteVector(example.pose, poseSize))).slice(0, maximumExamples);
        if (!examples.length) break;
        restored.push({examples});
      }
      return restored;
    }

    const legacy = JSON.parse(localStorage.getItem(legacyStorageKey));
    if (Array.isArray(legacy)) {
      const firstInvalid = legacy.findIndex(sample => !validMotion(sample));
      return legacy.slice(0, firstInvalid < 0 ? alphabet.length : Math.min(alphabet.length, firstInvalid))
        .map(motion => ({examples: [{motion, pose: null}]}));
    }
  } catch {
    // The current session can train when storage is unavailable.
  }
  return [];
}

function saveRecords() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

function defaultTarget() {
  const incomplete = records.findIndex(({examples}) =>
    examples.length < requiredExamples && examples.every(example => example.pose !== null));
  return incomplete < 0 ? records.length : incomplete;
}

function currentTarget() {
  return trainingTarget < 0 ? defaultTarget() : trainingTarget;
}

function canUndo() {
  const record = records[lastCaptureIndex];
  return Boolean(record && (record.examples.length > 1 || lastCaptureIndex === records.length - 1));
}

function setText(id, value) {
  const element = $(id);
  if (element.textContent !== value) element.textContent = value;
}

function status(value) {
  setText('status', value);
}

function announce(value) {
  messageUntil = performance.now() + 1550;
  status(value);
}

function updateControls() {
  const experimental = scheme === 'qwert';
  $('scheme').value = scheme;
  $('training').hidden = mode !== 'train' || scheme !== 'custom';
  article.controls(scheme, mode, Boolean(stream));
  $('qwertTraining').hidden = mode !== 'train' || !experimental;
  $('qwertLegend').hidden = !experimental;
  $('qwertLegend').closest('.camera').classList.toggle('qwert', experimental);
  $('use').hidden = mode !== 'use' && scheme !== 'fingers';
  fingerUI.controls(scheme === 'fingers', mode === 'train');
  setText('drillProgress', `練習 ${drillIndex} / ${drill.length}`);
  setText('drillLetter', drill[drillIndex] ?? '✓');
  setText('drillHint', drill[drillIndex] ? '右手選組，左手在空中點一下再回位。'
    : '練習完成。可以切到「使用」試打。');
  $('trainMode').setAttribute('aria-pressed', String(mode === 'train'));
  $('useMode').setAttribute('aria-pressed', String(mode === 'use'));
  $('cameraButton').textContent = stream || cameraAttempt ? '關閉相機' : '啟動相機';
  const select = $('trainingTarget');
  select.hidden = records.length === 0;
  while (select.options.length > records.length + 1) select.remove(select.options.length - 1);
  for (let i = select.options.length - 1; i < records.length; i++) {
    select.add(new Option(`補錄 ${alphabet[i]}`, String(i)));
  }
  select.value = trainingTarget < 0 ? '' : String(trainingTarget);

  const target = currentTarget();
  const count = records[target]?.examples.length ?? 0;
  const limit = trainingTarget < 0 ? requiredExamples : maximumExamples;
  $('undoTraining').disabled = !canUndo();
  setText('progress', `已訓練 ${records.length} / ${alphabet.length}`);
  setText('letter', alphabet[target] ?? '✓');
  setText('sampleCount', alphabet[target] ? `樣本 ${count} / ${limit}` : '');
  setText('instruction', !alphabet[target] ? 'A–Z 已錄完。切換到「使用」即可輸入。'
    : count >= limit ? '樣本已錄滿，可以選其他字母。'
      : '做同一個手勢，每次回到自然姿勢。');
}

function resetTracking() {
  article.reset();
  numberPose=undefined;
  fingerUI.clear();
  tracking = undefined;
  handMask = 0;
  peakMotions = [];
  peakPose = null;
  recordedPose = undefined;
  selector = undefined;
  tapGroup = null;
  showRightGroup(null);
  messageUntil = 0;
}

function chooseMode(next) {
  if (mode === next) return;
  mode = next;
  resetTracking();
  updateControls();
  status(next === 'use' && scheme === 'custom' && !records.length ? '先在「訓練」記錄至少一個字母。'
    : !stream ? '啟動相機即可開始。' : '讓手入鏡並回到自然姿勢。');
}

function stop(message = '相機已關閉。') {
  cameraAttempt?.abort();
  cameraAttempt = null;
  cancelAnimationFrame(frame);
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  context.clearRect(0, 0, preview.width, preview.height);
  $('placeholder').hidden = false;
  setText('placeholder', '相機預覽');
  renderMediaPipe([], []);
  resetTracking();
  status(message);
  updateControls();
}

async function start() {
  if (stream || cameraAttempt) return;
  const attempt = new AbortController();
  cameraAttempt = attempt;
  updateControls();
  status('正在等待相機權限…');
  const timeout = setTimeout(() => {
    if (cameraAttempt === attempt) stop('相機啟動逾時。請確認相機權限後再試一次。');
  }, 30000);
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Error('相機需要 HTTPS 或 localhost。');
    const feed = await navigator.mediaDevices.getUserMedia({
      video: {facingMode: {ideal: 'user'}, width: {ideal: 960}, frameRate: {ideal: 30}}, audio: false
    });
    if (attempt.signal.aborted) {
      feed.getTracks().forEach(track => track.stop());
      return;
    }
    stream = feed;
    for (const track of feed.getVideoTracks()) {
      track.addEventListener('ended', () => {
        if (stream === feed) stop('相機已中斷，請重新啟動。');
      }, {once: true});
    }
    status('正在準備相機畫面…');
    video.srcObject = feed;
    await video.play();
    if (attempt.signal.aborted) return;
    if (!model) {
      status('正在載入手部辨識…');
      const loaded = await loadModel();
      if (attempt.signal.aborted) {
        loaded.close();
        return;
      }
      model = loaded;
    }
    if (document.hidden) {
      stop('相機已暫停。返回後可重新啟動。');
      return;
    }
    previousFrame = -1;
    cameraAttempt = null;
    resetTracking();
    updateControls();
    frame = requestAnimationFrame(loop);
  } catch (error) {
    if (attempt.signal.aborted) return;
    const message = {
      NotAllowedError: '相機權限尚未開啟。請在瀏覽器允許相機後再試。',
      NotFoundError: '找不到相機，請確認裝置已啟用相機。',
      NotReadableError: '相機暫時無法使用，請關閉其他正在使用相機的程式後再試。'
    }[error.name];
    stop(message ?? `無法啟動相機。 ${error.message}`);
  } finally {
    clearTimeout(timeout);
  }
}

function handSlots(result) {
  const hands = [null, null];
  result.landmarks.forEach((points, index) => {
    const name = result.handedness?.[index]?.[0]?.categoryName;
    const slot = name === 'Left' ? 0 : name === 'Right' ? 1 : Number(points[0].x < .5);
    if (!hands[slot]) hands[slot] = points;
    else if (!hands[1 - slot]) hands[1 - slot] = points;
  });
  return hands;
}

function drawHands(hands) {
  context.clearRect(0, 0, preview.width, preview.height);
  $('placeholder').hidden = hands.length > 0;
  setText('placeholder', '讓手指入鏡');
  if (!hands.length) return;
  context.save();
  context.translate(preview.width, 0);
  context.scale(-1, 1);
  context.beginPath();
  for (const hand of hands) {
    const xs = hand.map(point => point.x * preview.width);
    const ys = hand.map(point => point.y * preview.height);
    const left = Math.min(...xs), right = Math.max(...xs);
    const top = Math.min(...ys), bottom = Math.max(...ys);
    const x = (left + right) / 2, y = (top + bottom) / 2;
    const rx = (right - left) * .72 + 8, ry = (bottom - top) * .72 + 8;
    context.moveTo(x + rx, y);
    context.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
  }
  context.clip();
  context.drawImage(video, 0, 0, preview.width, preview.height);
  context.restore();
}

function renderMediaPipe(hands, motions) {
  const count = hands.filter(Boolean).length;
  setText('trackingInfo', `MediaPipe · ${count} 隻手 · ${count * 21} 個關節點`);
  const latest = motions.length ? {label: scheme === 'fingers' ? '目前按住' : '偵測中', motions}
    : scheme === 'fingers' ? null : recordedPose;
  $('gestureInfo').hidden = !latest?.motions.length;
  if (!latest?.motions.length) return;
  const descriptions = latest.motions.map(({name, tip, angleName, joint, angle}) =>
    angle === null ? `${name} #${tip}` : `${name} #${tip} · ${angleName} #${joint} ${angle}°`);
  setText('gestureInfo', `${latest.label} · ${descriptions.join(' ／ ')}`);
}

function showGesture(label, motions) {
  recordedPose = {label, motions, until: performance.now() + 1300};
}

function recordGesture(example, motions) {
  const target = currentTarget();
  const letter = alphabet[target];
  const examples = records[target]?.examples ?? [];
  const sameLetterDistance = Math.min(...examples.map(sample => gestureDistance(example, sample)));
  const other = matchGesture(example, records, target);
  if (other.distance < .25 && other.distance < sameLetterDistance + .09) {
    showGesture(`未錄 ${letter}`, motions);
    announce(`這個動作和 ${alphabet[other.index]} 太接近，請再試一次。`);
    return;
  }
  if (examples.length && sameLetterDistance > 1.0) {
    showGesture(`未錄 ${letter}`, motions);
    announce(`請再做一次 ${letter} 原本的手勢。`);
    return;
  }

  if (!records[target]) records[target] = {examples};
  examples.push(example);
  lastCaptureIndex = target;
  const saved = saveRecords();
  showGesture(`已錄 ${letter}`, motions);
  updateControls();
  announce(saved ? `已錄下 ${letter} 的第 ${examples.length} 筆樣本。`
    : '已錄下手勢，但此瀏覽器無法儲存，重新整理後會遺失。');
}

function useGesture(motion) {
  const example = {motion, pose: peakPose};
  if (mode === 'train') {
    recordGesture(example, peakMotions);
    return;
  }
  const match = matchGesture(example, records);
  if (match.distance > match.radius || match.gap < .12) {
    showGesture('未辨識', peakMotions);
    announce('手勢不夠明確，可重做或到「訓練」補錄。');
    return;
  }
  const letter = alphabet[match.index];
  append(letter.toLowerCase());
  showGesture(`輸入 ${letter}`, peakMotions);
  announce(`輸入 ${letter}。`);
}

function detectGesture(landmarks, time, aspect) {
  const target = currentTarget();
  const full = (records[target]?.examples.length ?? 0) >= maximumExamples;
  if ((mode === 'train' && (target === alphabet.length || full)) || (mode === 'use' && !records.length)) {
    if (time >= messageUntil) {
      status(mode === 'use' ? '先在「訓練」記錄至少一個字母。'
        : full ? '此字樣本已錄滿。'
          : '訓練完成。切換到「使用」開始輸入。');
    }
    return [];
  }

  const hands = landmarks.map(hand => hand && palmCoordinates(hand, aspect));
  const mask = hands.reduce((bits, hand, index) => bits | (hand ? 1 << index : 0), 0);
  if (mask !== handMask) {
    tracking = undefined;
    peakMotions = [];
    peakPose = null;
  }
  handMask = mask;
  if (!mask) {
    if (time >= messageUntil) status('請讓手掌與手指清楚入鏡。');
    return [];
  }

  const previousPeak = tracking?.peak;
  const detection = trackGesture(tracking, hands.flatMap(hand => hand ?? emptyHand), time);
  tracking = detection.state;
  if (time >= messageUntil) {
    status(time >= tracking.ready ? '可以開始做手勢。' : '手指先維持自然姿勢。');
  }
  if (tracking.peak && tracking.peak !== previousPeak) {
    peakMotions = describeGesture(tracking.peak, landmarks, aspect);
    peakPose = landmarks.flatMap((hand, index) =>
      (hands[index] && handPose(hand, aspect)) || emptyPose);
  }

  if (detection.gesture) {
    useGesture(detection.gesture);
    peakMotions = [];
    peakPose = null;
  }
  return tracking.peak ? peakMotions : [];
}

function showRightGroup(group) {
  const selection = group ? (group.id === 'qwer' ? 'QWER · 小指' : 'T · 無名指')
    : stream ? '未選組' : '等待相機';
  setText('rightGroup', `右手選組 · ${selection}`);
  $('qwerRow').classList.toggle('selected', group?.id === 'qwer');
  $('tRow').classList.toggle('selected', group?.id === 't');
}

function outputQwert(letter) {
  if (mode === 'use') {
    append(letter.toLowerCase());
    showGesture(`輸入 ${letter}`, peakMotions);
    announce(`輸入 ${letter}。`);
  } else if (drill[drillIndex] === letter) {
    drillIndex++;
    updateControls();
    showGesture(`練習 ${letter}`, peakMotions);
    announce(drillIndex === drill.length ? 'QWERT 練習完成。' : `正確，下一個是 ${drill[drillIndex]}。`);
  } else if (drill[drillIndex]) {
    showGesture(`辨識 ${letter}`, peakMotions);
    announce(`辨識到 ${letter}，請再試 ${drill[drillIndex]}。`);
  }
}

function detectQwert(hands, time, aspect) {
  const [left, right] = hands;
  const leftPose = left && palmCoordinates(left, aspect);
  if (!right || !leftPose) {
    tracking = undefined;
    selector = undefined;
    tapGroup = null;
    peakMotions = [];
    if (time >= messageUntil) status('請讓左手在預覽左側、右手在右側，露出手掌與指節。');
    return [];
  }

  selector = settleRightGroup(selector, chooseRightGroup(right, aspect), time);
  const selected = selector.ready ? selector.group : null;
  if (!selected || tapGroup?.id !== selected.id) tapGroup = null;

  const previousPeak = tracking?.peak;
  const detection = trackGesture(tracking, leftPose, time);
  tracking = detection.state;
  if (tracking.peak && tracking.peak !== previousPeak) {
    if (!previousPeak) tapGroup = selected;
    peakMotions = describeGesture(tracking.peak.concat(emptyHand), hands, aspect);
  }
  if (time >= messageUntil) {
    status(selected ? '維持右手姿勢，用左手指點一下再回位。'
      : '右拇指靠近小指或無名指中節，等對照亮起。');
  }
  if (detection.gesture) {
    const letter = leftKey(detection.gesture, tapGroup);
    if (letter) outputQwert(letter);
    else if (tapGroup) announce('左手動作不夠明確，請用對應手指再點一次。');
    tapGroup = null;
    peakMotions = [];
  }
  return tracking.peak ? peakMotions : [];
}

function detectFingers(hands,time,aspect) {
  numberPose=trackNumber(numberPose,hands,time,aspect);
  if (numberPose.active) {
    tracking=undefined;
    if (numberPose.digit!==null) fingerUI.number(numberPose.digit);
    return [];
  }
  const local=hands.map(hand=>hand && palmCoordinates(hand,aspect));
  tracking=trackPress(tracking,local,time);
  const motions=describeGesture(tracking.motion,hands,aspect);
  if (motions.length) {
    fingerUI.tap(motions);
  }
  return describeGesture(tracking.heldMotion,hands,aspect);
}

function process(result, time) {
  const experimental = scheme === 'qwert';
  // The mirrored preview gives the user a consistent left/right position in this trial.
  let hands = experimental ? result.landmarks.slice().sort((a, b) => b[0].x - a[0].x) : handSlots(result);
  if (scheme==='fingers') {
    const ordered=result.landmarks.slice().sort((a,b)=>b[0].x-a[0].x);
    hands=ordered.length===2 ? ordered : ordered[0]?.[0].x>=.5 ? [ordered[0],null] : [null,ordered[0]];
  }
  const aspect = preview.width / preview.height;
  const motions = scheme==='fingers' ? detectFingers(hands,time,aspect) : scheme === 'article' ? article.frame(hands,time,aspect) : experimental ? detectQwert(hands, time, aspect) : detectGesture(hands, time, aspect);
  const group = experimental && selector?.ready ? selector.group : null;
  drawHands(result.landmarks);
  renderMediaPipe(hands, motions);
  if (experimental) showRightGroup(group);
  const highlighted = motions.length ? motions : time < recordedPose?.until ? recordedPose.motions : [];
  drawLandmarks(context, hands, preview.width, preview.height, highlighted, group?.keys, group);
}

function loop(time) {
  try {
    if (video.readyState >= 2 && video.currentTime !== previousFrame) {
      previousFrame = video.currentTime;
      if (preview.width !== video.videoWidth || preview.height !== video.videoHeight) {
        preview.width = video.videoWidth;
        preview.height = video.videoHeight;
        resetTracking();
      }
      process(model.detectForVideo(video, time), time);
    }
  } catch (error) {
    stop(`相機追蹤中斷。 ${error.message}`);
    return;
  }
  frame = requestAnimationFrame(loop);
}

function append(value) {
  const focused = document.activeElement === text;
  let start = focused ? text.selectionStart : text.value.length;
  const end = focused ? text.selectionEnd : start;
  if (!value && start === end && start > 0) {
    start -= Array.from(text.value.slice(0, start)).at(-1).length;
  }
  text.setRangeText(value, start, end, 'end');
}

$('cameraButton').onclick = () => (stream || cameraAttempt ? stop() : start());
$('scheme').onchange = event => {
  scheme = event.target.value;
  resetTracking();
  updateControls();
  status(stream ? '讓雙手入鏡並回到自然姿勢。' : '啟動相機即可開始。');
};
$('restartDrill').onclick = () => {
  drillIndex = 0;
  resetTracking();
  updateControls();
  status(stream ? '右手先選組，再用左手輸入。' : '啟動相機即可開始。');
};
$('trainMode').onclick = () => chooseMode('train');
$('useMode').onclick = () => chooseMode('use');
$('trainingTarget').onchange = event => {
  trainingTarget = event.target.value === '' ? -1 : Number(event.target.value);
  resetTracking();
  updateControls();
};
$('undoTraining').onclick = () => {
  if (!canUndo()) return;
  const removed = lastCaptureIndex;
  if (!records[removed].examples.pop()) return;
  if (!records[removed].examples.length) {
    records.pop();
    lastCaptureIndex = records.length - 1;
    if (trainingTarget === removed) trainingTarget = -1;
  } else {
    trainingTarget = removed === defaultTarget() ? -1 : removed;
  }
  const saved = saveRecords();
  resetTracking();
  updateControls();
  announce(saved ? `請重錄 ${alphabet[removed]}。` : '已移除上一筆，但無法儲存變更。');
};
$('space').onclick = () => scheme==='fingers' ? fingerUI.space() : append(' ');
$('delete').onclick = () => { append(''); if (scheme==='fingers') fingerUI.refresh(); };
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(text.value);
    announce('已複製文字。');
  } catch {
    text.focus();
    text.select();
    announce('文字已選取，請手動複製。');
  }
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden && stream && !cameraAttempt) stop('相機已暫停。返回後可重新啟動。');
});
window.addEventListener('pagehide', () => {
  if (stream || cameraAttempt) stop();
});
fingerUI.init(append,announce);
article.init(status,append);
updateControls();
for (const id of ['trainMode', 'useMode', 'cameraButton', 'scheme']) $(id).disabled = false;
status('啟動相機即可開始。');
