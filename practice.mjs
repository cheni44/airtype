import {loadModel} from './hand-model.mjs';
import {candidatesFor, exercise, gestures, palmCoordinates, rankCandidate, trackPulse} from './practice-motion.mjs';

const $ = id => document.getElementById(id);
const video = $('video');
const promptOrder = Array.from({length: 5}, () => gestures).flat();
const directions = ['往指尖方向短伸', '在原位輕彎', '向掌心方向短收'];
const minimumConfidence = .24;
let model, stream, cameraAttempt, frame, previousFrame;
let motion = [], session, examples, baselineAt;
let raw = '', ranked = '';

function setText(id, text) {
  const element = $(id);
  if (element.textContent !== text) element.textContent = text;
}

function updateControls() {
  const cameraOn = Boolean(stream && model && !cameraAttempt);
  const busy = Boolean(session);
  $('start').disabled = Boolean(stream || cameraAttempt);
  $('stop').disabled = !stream && !cameraAttempt;
  $('train').disabled = !cameraOn || busy;
  for (const id of ['check', 'move', 'type']) $(id).disabled = !cameraOn || !examples || busy;
  $('type').textContent = session?.mode === 'type' ? '跟打中' : '開始跟打';
  $('cancel').hidden = !busy;
  $('skip').hidden = session?.mode !== 'check';
  $('space').disabled = session?.mode !== 'type';
  $('back').disabled = session?.mode !== 'type';
}

function finishSession(message) {
  clearTimeout(session?.timer);
  session = null;
  motion = [];
  $('candidates').replaceChildren();
  setText('status', message);
  updateControls();
}

function stop(message = '相機已停止。') {
  cameraAttempt?.abort();
  cameraAttempt = null;
  cancelAnimationFrame(frame);
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  $('cameraPlaceholder').hidden = false;
  setText('hands', '待啟動');
  finishSession(message);
}

async function start() {
  if (cameraAttempt || stream) return;
  const attempt = new AbortController();
  cameraAttempt = attempt;
  updateControls();
  setText('status', '正在啟動相機與手部模型…');
  try {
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
    video.srcObject = feed;
    await video.play();
    if (attempt.signal.aborted) return;
    if (!model) {
      const loaded = await loadModel();
      if (attempt.signal.aborted) {
        loaded.close();
        return;
      }
      model = loaded;
    }
    $('cameraPlaceholder').hidden = true;
    previousFrame = -1;
    cameraAttempt = null;
    setText('status', examples ? '可以驗收、移手測試或開始跟打。' : '雙手入鏡，按「訓練六鍵」。');
    updateControls();
    frame = requestAnimationFrame(loop);
  } catch (error) {
    if (!attempt.signal.aborted) stop(`相機無法啟動。請確認瀏覽器權限。 ${error.message}`);
  }
}

function prompt(letter) {
  const index = gestures.indexOf(letter);
  setText('letter', letter.toUpperCase());
  setText('instruction', `${index < 3 ? '左手無名指' : '右手中指'}${directions[index % 3]}，然後回位`);
}

function beginSession(mode, time = performance.now()) {
  motion = [];
  session = {mode, started: time, ready: time + 700, index: 0, correct: 0, mistaken: 0};
  updateControls();
}

function train() {
  beginSession('train');
  session.data = Object.fromEntries(gestures.map(letter => [letter, []]));
  $('progress').value = 0;
  setText('progressLabel', '0 / 30');
  setText('status', '看到準備完成後再做動作，每次回到自然手勢。');
  prompt(promptOrder[0]);
}

function validate() {
  beginSession('check');
  session.order = ['s', ',', 'w', 'k', 'x', 'i', 'k', 'w', 'i', 's', ',', 'x'];
  session.errors = [];
  setText('status', '待穩定後開始。每個提示做一次動作。');
  prompt(session.order[0]);
}

function moveTest() {
  beginSession('move');
  setText('letter', '移手');
  setText('instruction', '抬手、平移或轉手，手指維持自然姿勢');
  setText('status', '雙手入鏡後開始 10 秒測試。');
}

function startMoveTimer(time) {
  session.started = time;
  session.timer = setTimeout(() => {
    const {mistaken, trackedFrames, totalFrames} = session;
    const coverage = totalFrames ? Math.round(100 * trackedFrames / totalFrames) : 0;
    finishSession(`移手測試完成。辨識到 ${mistaken} 次非預期輸入，雙手追蹤影格占 ${coverage}%。`);
  }, 10000);
  session.trackedFrames = 0;
  session.totalFrames = 0;
}

function recordTraining(hand, pulse) {
  const letter = promptOrder[session.index];
  if (Math.floor(gestures.indexOf(letter) / 3) !== hand) return;
  session.data[letter].push(pulse);
  session.index++;
  $('progress').value = session.index;
  setText('progressLabel', `${session.index} / 30`);
  if (session.index === promptOrder.length) {
    examples = session.data;
    setText('letter', '完成');
    setText('instruction', '先驗收六鍵，再測移動雙手。');
    finishSession('六鍵樣本已收集完成。');
  } else {
    prompt(promptOrder[session.index]);
  }
}

function statusForValidation(letter) {
  const expected = session.order[session.index];
  if (letter === expected) session.correct++;
  else session.errors.push(`${expected.toUpperCase()}→${letter?.toUpperCase() ?? '未辨識'}`);
  session.index++;
  if (session.index < session.order.length) {
    prompt(session.order[session.index]);
    return;
  }
  setText('letter', '完成');
  setText('instruction', '可以調整動作後重新訓練。');
  finishSession(`六鍵驗收 ${session.correct} / ${session.order.length}。${session.errors.join('、')}`);
}

function renderText() {
  setText('raw', raw || '—');
  setText('ranked', ranked || '—');
  if (ranked === exercise) {
    setText('cameraTime', `相機完成時間 ${((performance.now() - session.started) / 1000).toFixed(1)} 秒。`);
    finishSession('相機跟打完成。');
  }
}

function addCandidate(list) {
  const selected = rankCandidate(list, ranked).letter;
  raw += list[0].letter;
  ranked += selected;
  const row = $('candidates');
  row.replaceChildren(...list.map(({letter}) => {
    const button = document.createElement('button');
    button.textContent = letter;
    button.setAttribute('aria-pressed', String(letter === selected));
    button.onclick = () => {
      ranked = ranked.slice(0, -1) + letter;
      for (const item of row.children) item.setAttribute('aria-pressed', String(item === button));
      renderText();
    };
    return button;
  }));
  renderText();
}

function recordPulse(hand, pulse) {
  if (session.mode === 'train') {
    recordTraining(hand, pulse);
    return;
  }
  const list = candidatesFor(pulse, hand, examples);
  const accepted = list[0].distance <= minimumConfidence;
  if (session.mode === 'check') statusForValidation(accepted ? list[0].letter : null);
  if (session?.mode === 'move' && accepted) session.mistaken++;
  if (session?.mode === 'type' && accepted) addCandidate(list);
}

function process(result, time) {
  const hands = result.landmarks.slice().sort((a,b) => b[0].x - a[0].x);
  setText('hands', `雙手 ${hands.length} / 2`);
  if (!session) return;
  if (session.mode === 'move' && session.timer) {
    session.totalFrames++;
    if (hands.length === 2) session.trackedFrames++;
  }
  if (hands.length !== 2) {
    motion = [];
    setText('status', '請讓雙手同時入鏡。');
    return;
  }
  if (time < session.ready) return;
  if (session.mode === 'move' && !session.timer) startMoveTimer(time);
  const ready = motion[0]?.ready <= time && motion[1]?.ready <= time;
  const cue = ready ? '已準備好。做完短動作後回到自然手勢。' : '手指先維持自然姿勢。';
  setText('status', session.mode === 'move' ? '測試中。移動整隻手，手指維持自然。' : cue);

  const current = session;
  const aspect = video.videoWidth / video.videoHeight;
  hands.forEach((hand, index) => {
    if (session !== current) return;
    const sample = palmCoordinates(hand, index === 0 ? 13 : 9, aspect);
    const {state, pulse} = trackPulse(motion[index], sample, time);
    motion[index] = state;
    if (pulse) recordPulse(index, pulse);
  });
}

function loop(time) {
  try {
    if (video.readyState >= 2 && video.currentTime !== previousFrame) {
      previousFrame = video.currentTime;
      process(model.detectForVideo(video, time), time);
    }
  } catch (error) {
    stop(`相機追蹤中斷。 ${error.message}`);
    return;
  }
  frame = requestAnimationFrame(loop);
}

$('start').onclick = start;
$('stop').onclick = () => stop();
$('train').onclick = train;
$('check').onclick = validate;
$('move').onclick = moveTest;
$('skip').onclick = () => statusForValidation(null);
$('cancel').onclick = () => {
  if (session?.mode === 'type') setText('cameraTime', '相機跟打已結束。');
  finishSession('已結束目前練習。');
};
$('type').onclick = () => {
  raw = '';
  ranked = '';
  beginSession('type');
  setText('letter', '跟打');
  setText('instruction', '依序輸入下方的四個英文詞。');
  setText('cameraTime', '相機計時中…');
  renderText();
};
$('space').onclick = () => {
  raw += ' ';
  ranked += ' ';
  $('candidates').replaceChildren();
  renderText();
};
$('back').onclick = () => {
  raw = raw.slice(0, -1);
  ranked = ranked.slice(0, -1);
  $('candidates').replaceChildren();
  renderText();
};
$('baseline').onclick = () => {
  const input = $('physical');
  input.disabled = false;
  input.value = '';
  input.focus();
  baselineAt = performance.now();
  setText('physicalTime', '鍵盤計時中…');
};
$('physical').oninput = () => {
  if ($('physical').value === exercise) {
    setText('physicalTime', `鍵盤完成時間 ${((performance.now() - baselineAt) / 1000).toFixed(1)} 秒。`);
    $('physical').disabled = true;
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && session) finishSession('切換頁面後暫停練習。');
});
window.addEventListener('pagehide', () => stop());
