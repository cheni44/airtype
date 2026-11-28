import {loadModel} from './hand-model.mjs?v=20261128-3';
import {alphabet, matchGesture, palmCoordinates, trackGesture, vectorSize} from './gesture-motion.mjs?v=20261128-3';

import {describeGesture, drawLandmarks} from './training-overlay.mjs?v=20261128-3';

const $ = id => document.getElementById(id);
const video = $('video');
const preview = $('preview');
const context = preview.getContext('2d');
const text = $('text');
const storageKey = 'airtype-gesture-samples-v1';
const emptyHand = Array(vectorSize / 2).fill(0);
const samples = readSamples();
let mode = samples.length === alphabet.length ? 'use' : 'train';
let model, stream, cameraAttempt, frame, previousFrame;
let tracking, handMask = 0, messageUntil = 0;
let peakMotions = [], recordedPose;

function readSamples() {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(parsed)) {
      const firstInvalid = parsed.findIndex(sample => !Array.isArray(sample) ||
        sample.length !== vectorSize || !sample.every(Number.isFinite) ||
        Math.abs(Math.hypot(...sample) - 1) > .01);
      return parsed.slice(0, firstInvalid < 0 ? alphabet.length : Math.min(alphabet.length, firstInvalid));
    }
  } catch {
    // The current session can train when storage is unavailable.
  }
  return [];
}

function saveSamples() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(samples));
    return true;
  } catch {
    return false;
  }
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
  $('training').hidden = mode !== 'train';
  $('use').hidden = mode !== 'use';
  $('trainMode').setAttribute('aria-pressed', String(mode === 'train'));
  $('useMode').setAttribute('aria-pressed', String(mode === 'use'));
  $('cameraButton').textContent = stream || cameraAttempt ? '關閉相機' : '啟動相機';
  $('undoTraining').disabled = samples.length === 0;
  setText('progress', `已訓練 ${samples.length} / ${alphabet.length}`);
  setText('letter', alphabet[samples.length] ?? '✓');
  setText('instruction', alphabet[samples.length]
    ? '為這個字母做一次短促的手指動作，再回到自然姿勢。'
    : 'A–Z 已錄完。切換到「使用」即可輸入。');
}

function resetTracking() {
  tracking = undefined;
  handMask = 0;
  peakMotions = [];
  messageUntil = 0;
}

function chooseMode(next) {
  if (mode === next) return;
  mode = next;
  resetTracking();
  updateControls();
  status(next === 'use' && !samples.length ? '先在「訓練」記錄至少一個字母。'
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
  renderTrainingInfo([], []);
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

function renderTrainingInfo(hands, motions) {
  const count = hands.filter(Boolean).length;
  setText('trackingInfo', `MediaPipe · ${count} 隻手 · ${count * 21} 個關節點`);
  const latest = motions.length ? {label: '偵測中', motions} : recordedPose;
  $('gestureInfo').hidden = !latest?.motions.length;
  if (!latest?.motions.length) return;
  const descriptions = latest.motions.map(({name, tip, angleName, joint, angle}) =>
    angle === null ? `${name} #${tip}` : `${name} #${tip} · ${angleName} #${joint} ${angle}°`);
  setText('gestureInfo', `${latest.label} · ${descriptions.join(' ／ ')}`);
}

function useGesture(gesture, motions) {
  const match = matchGesture(gesture, samples);
  if (mode === 'train') {
    if (match.distance < .23) {
      announce(`這個動作和 ${alphabet[match.index]} 太接近，換個動作再試。`);
      return;
    }
    samples.push(gesture);
    const saved = saveSamples();
    recordedPose = {label: `已錄 ${alphabet[samples.length - 1]}`, motions, until: performance.now() + 1300};
    updateControls();
    announce(saved ? `已錄下 ${alphabet[samples.length - 1]}。` : '已錄下手勢，但此瀏覽器無法儲存，重新整理後會遺失。');
    return;
  }
  if (match.distance > .68 || match.gap < .12) {
    announce('手勢不夠明確，請再做一次。');
    return;
  }
  append(alphabet[match.index].toLowerCase());
  announce(`輸入 ${alphabet[match.index]}。`);
}

function detectGesture(landmarks, time, aspect) {
  if ((mode === 'train' && samples.length === alphabet.length) || (mode === 'use' && !samples.length)) {
    if (time >= messageUntil) {
      status(mode === 'train' ? '訓練完成。切換到「使用」開始輸入。' : '先在「訓練」記錄至少一個字母。');
    }
    return [];
  }

  const hands = landmarks.map(hand => hand && palmCoordinates(hand, aspect));
  const mask = hands.reduce((bits, hand, index) => bits | (hand ? 1 << index : 0), 0);
  if (mask !== handMask) {
    tracking = undefined;
    peakMotions = [];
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
  if (mode === 'train' && tracking.peak && tracking.peak !== previousPeak) {
    peakMotions = describeGesture(tracking.peak, landmarks, aspect);
  }

  if (detection.gesture) {
    useGesture(detection.gesture, peakMotions);
    peakMotions = [];
  }
  return tracking.peak ? peakMotions : [];
}

function process(result, time) {
  const hands = handSlots(result);
  const motions = detectGesture(hands, time, preview.width / preview.height);
  drawHands(result.landmarks);
  if (mode !== 'train') return;

  renderTrainingInfo(hands, motions);
  const highlighted = motions.length ? motions : time < recordedPose?.until ? recordedPose.motions : [];
  drawLandmarks(context, hands, preview.width, preview.height, highlighted);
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
$('trainMode').onclick = () => chooseMode('train');
$('useMode').onclick = () => chooseMode('use');
$('undoTraining').onclick = () => {
  samples.pop();
  recordedPose = undefined;
  renderTrainingInfo([], []);
  const saved = saveSamples();
  resetTracking();
  updateControls();
  announce(saved ? `請重錄 ${alphabet[samples.length]}。` : '已移除上一字，但無法將變更儲存到瀏覽器。');
};
$('space').onclick = () => append(' ');
$('delete').onclick = () => append('');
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
updateControls();
for (const id of ['trainMode', 'useMode', 'cameraButton']) $(id).disabled = false;
status('啟動相機即可開始。');
