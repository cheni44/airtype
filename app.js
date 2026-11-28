import {fitKeyboard, keys, phrase, phraseSteps} from './keyboard.mjs';

const $=id=>document.getElementById(id);
const video=$('video'), canvas=$('canvas'),ctx=canvas.getContext('2d'),text=$('text');
const version='0.10.21', base=`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${version}`;
const modelURL='https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
let model,stream,active=false,running=false,starting=false,raf=0,lastVideo=-1,calibration=null,calJob=null,armAt=0,states=new Map(),shift=false,events=[],lastKey=null,frames=0,fps=0,fpsAt=0,diagnostics=[],audio,startAttempt;
const tips=[4,8,12,16,20], mcp=[2,5,9,13,17], pip=[3,6,10,14,18];
const fingers = ['拇指', '食指', '中指', '無名指', '小指'];
const connections = [[1,2],[2,3],[3,4],[5,6],[6,7],[7,8],[9,10],[10,11],[11,12],[13,14],[14,15],[15,16],[17,18],[18,19],[19,20]];
const dot=(a,b)=>a.x*b.x+a.y*b.y, sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y}), add=(a,b)=>({x:a.x+b.x,y:a.y+b.y}),mul=(a,s)=>({x:a.x*s,y:a.y*s}),norm=a=>Math.hypot(a.x,a.y),unit=a=>mul(a,1/(norm(a)||1)),avg=a=>mul(a.reduce(add,{x:0,y:0}),1/a.length);
function status(message, error = false) {
  const line = $('status');
  if (line.textContent !== message) line.textContent = message;
  line.classList.toggle('error', error);
}
function count(){$('count').textContent=`${Array.from(text.value).length} 字元`}
function append(key){if(key==='Shift'){shift=!shift;$('shift').setAttribute('aria-pressed', String(shift));return}const focused=document.activeElement===text; let s=focused?text.selectionStart:text.value.length,e=focused?text.selectionEnd:s; if(key==='Backspace'){if(s===e&&s>0){s-=Array.from(text.value.slice(0,s)).at(-1).length}text.setRangeText('',s,e,'end')}else{let value=key==='Space'?' ':key==='Enter'?'\n':shift?key.toUpperCase():key.toLowerCase();text.setRangeText(value,s,e,'end');if(shift){shift=false;$('shift').setAttribute('aria-pressed', 'false')}}count()}
function resetState() { states.clear(); lastKey = null; }
function pauseRecognition() {
  running = false;
  armAt = 0;
  resetState();
  $('arm').textContent = '開始辨識';
}
function invalidate() {
  calibration = null;
  finishTraining();
}

async function loadModel() {
  const {FilesetResolver, HandLandmarker} = await import(`${base}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${base}/wasm`);
  const options = {
    baseOptions: {modelAssetPath: modelURL},
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: .45,
    minHandPresenceConfidence: .45,
    minTrackingConfidence: .45
  };
  try {
    return await HandLandmarker.createFromOptions(files, {
      ...options, baseOptions: {...options.baseOptions, delegate: 'GPU'}
    });
  } catch {
    return HandLandmarker.createFromOptions(files, {
      ...options, baseOptions: {...options.baseOptions, delegate: 'CPU'}
    });
  }
}

async function start(automatic = false) {
  if (starting || active) return;
  const attempt = new AbortController();
  startAttempt = attempt;
  starting = true;
  $('start').disabled = true;
  $('camera').disabled = true;
  $('cameraState').textContent = '啟動中';
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw Error('相機需要 HTTPS 或 localhost。');
    }
    status('等待相機權限…');
    const cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: {ideal: $('camera').value},
        width: {ideal: 960}, height: {ideal: 720}, frameRate: {ideal: 60, max: 60}
      }
    });
    if (attempt.signal.aborted) {
      cameraStream.getTracks().forEach(track => track.stop());
      return;
    }
    stream = cameraStream;
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', () => {
        if (stream !== cameraStream) return;
        stop();
        status('相機連線已中斷，請重新啟動相機。', true);
      }, {once: true});
    }
    video.srcObject = stream;
    await video.play();
    if (attempt.signal.aborted) return;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    if (!model) {
      status('載入 MediaPipe 模型（首次需網路）…');
      const loadedModel = await loadModel();
      if (attempt.signal.aborted) {
        loadedModel.close();
        return;
      }
      model = loadedModel;
    }
    active = true;
    lastVideo = -1;
    fpsAt = performance.now();
    frames = 0;
    fps = 0;
    $('stage').classList.add('live');
    $('stop').disabled = false;
    $('cal').disabled = false;
    $('cameraState').textContent = '已啟動';
    status('雙手入鏡後，按「校正」。');
    raf = requestAnimationFrame(loop);
  } catch (error) {
    if (!attempt.signal.aborted) {
      stop();
      if (automatic && ['NotAllowedError', 'NotFoundError', 'NotReadableError'].includes(error.name)) {
        status('請按「啟動相機」並允許存取。');
      } else {
        status(`無法啟動：${error.message}`, true);
      }
    }
  } finally {
    if (startAttempt === attempt) {
      startAttempt = null;
      starting = false;
      $('start').disabled = active;
      $('camera').disabled = false;
    }
  }
}

function stop() {
  startAttempt?.abort();
  startAttempt = null;
  starting = false;
  active = false;
  cancelAnimationFrame(raf);
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  invalidate();
  $('stage').classList.remove('live');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  $('start').disabled = false;
  $('camera').disabled = false;
  $('stop').disabled = true;
  $('cal').disabled = true;
  $('cameraState').textContent = '待啟動';
  $('metrics').textContent = `FPS — · Hands — · Events ${events.length}`;
  status('相機已停止；文字仍保留。');
}

function imagePoint(point) {
  return {
    x: ($('mirror').checked ? 1 - point.x : point.x) * canvas.width,
    y: point.y * canvas.height,
    z: point.z * canvas.width
  };
}

function handsFrom(result) {
  const hands = result.landmarks.map(raw => ({p: raw.map(imagePoint)}));
  const anchors = calJob ? calJob.wrists : calibration?.wrists;
  if (!anchors) {
    hands.sort((a, b) => a.p[0].x - b.p[0].x);
    hands.forEach((hand, id) => { hand.id = id; });
  } else if (hands.length === 2) {
    const distance = (hand, anchor) => norm(sub(hands[hand].p[0], anchors[anchor]));
    hands[0].id = distance(0, 0) + distance(1, 1) <= distance(0, 1) + distance(1, 0) ? 0 : 1;
    hands[1].id = 1 - hands[0].id;
  } else if (hands.length === 1) {
    hands[0].id = norm(sub(hands[0].p[0], anchors[0])) <= norm(sub(hands[0].p[0], anchors[1])) ? 0 : 1;
  }
  return hands;
}

function rowVector(layout) {
  return mul(layout.row, Number($('pitch').value));
}

function keyAt(point) {
  const offset = sub(point, calibration.origin);
  const column = calibration.column;
  const row = rowVector(calibration);
  const determinant = column.x * row.y - column.y * row.x;
  const x = (offset.x * row.y - offset.y * row.x) / determinant;
  const y = (column.x * offset.y - column.y * offset.x) / determinant;
  return keys.find(key => Math.abs(x - key.x) <= key.w / 2 && Math.abs(y - key.y) <= key.h / 2)?.k;
}

function feature(hand, finger) {
  const tip = hand.p[tips[finger]], base = hand.p[mcp[finger]], joint = hand.p[pip[finger]];
  const width = Math.max(15, norm(sub(hand.p[5], hand.p[17])));
  const direction = calJob ? unit(sub(hand.p[9], hand.p[0])) : unit(calibration.row);
  return {
    z: (tip.z - base.z) / width,
    bend: 1 - dot(unit(sub(joint, base)), unit(sub(tip, joint))),
    along: dot(sub(tip, base), direction) / width,
    point: tip
  };
}

function showTrainingStep() {
  const step = phraseSteps[calJob.samples.length];
  const label = $('trainingKey');
  const space = step.k === 'Space';
  label.textContent = space ? '空格' : step.letter;
  label.dataset.space = String(space);
  const finger = step.fingers.length > 1 ? '任一手' : step.fingers[0] < 5 ? '左手' : '右手';
  $('trainingHint').textContent = `敲擊後抬起 · ${finger}${fingers[step.fingers[0] % 5]}`;
  $('trainingProgress').value = calJob.samples.length;
}

function finishTraining() {
  calJob = null;
  $('training').hidden = true;
  $('cal').textContent = '校正';
  $('arm').disabled = !active || !calibration;
  pauseRecognition();
}

function beginTraining() {
  if (calJob) {
    finishTraining();
    status('已取消校正。');
    return;
  }
  pauseRecognition();
  calJob = {readyAt: null, wrists: null, samples: []};
  $('cal').textContent = '取消校正';
  $('arm').disabled = true;
  $('training').hidden = false;
  $('trainingProgress').max = phraseSteps.length;
  showTrainingStep();
  status('雙手入鏡，等提示後敲第一個字。');
}

function train(hands, time) {
  if (hands.length !== 2) {
    resetState();
    calJob.readyAt = null;
    status('請讓雙手都入鏡。');
    return;
  }
  if (calJob.readyAt === null) {
    calJob.wrists ??= hands.map(hand => hand.p[0]);
    calJob.readyAt = time + 500;
    status('手指先放鬆，準備敲擊。');
  }
  if (time < calJob.readyAt) return;

  status('校正中 · 按照畫面逐字敲擊。');
  const step = phraseSteps[calJob.samples.length];
  const tap = detect(hands, time, step);
  if (!tap) return;
  calJob.samples.push({step, point: tap.point});
  tapFeedback();
  if (calJob.samples.length < phraseSteps.length) {
    showTrainingStep();
    return;
  }
  try {
    calibration = {
      ...fitKeyboard(calJob.samples, calJob.wrists, canvas.width),
      phrase,
      sampleCount: calJob.samples.length
    };
    status('校正完成。按「開始辨識」即可輸入。');
  } catch (error) {
    status(`校正失敗：${error.message}`, true);
  }
  finishTraining();
}

function tapFeedback(){if(!$('beep').checked||!audio)return;try{const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=650;g.gain.value=.045;o.connect(g);g.connect(audio.destination);o.start();o.stop(audio.currentTime+.04)}catch{}}
function emit(key,id,t,peak){if(!key)return;append(key);events.push({time:Math.round(t),key,finger:id,score:+peak.toFixed(3)});if(events.length>2000)events.shift();lastKey={k:key,t};$('log').textContent=events.slice(-8).reverse().map(e=>`${e.time} ms  ${e.key}  finger ${e.finger}  ${e.score}`).join('\n');tapFeedback()}
function detect(hands, time, step) {
  const threshold = Number($('threshold').value);
  const zWeight = Number($('zw').value);
  const bendWeight = Number($('bw').value);
  const seen = new Set();
  let trainingTap;
  for (const hand of hands) {
    for (let finger = 0; finger < tips.length; finger++) {
      const id = hand.id * tips.length + finger;
      const sample = feature(hand, finger);
      seen.add(id);
      const state = states.get(id);
      if (!state || time - state.last > 180) {
        states.set(id, {base: sample, last: time, phase: 0, peak: 0, cool: 0});
        continue;
      }

      const elapsed = time - state.last;
      state.last = time;
      const score = Math.hypot(
        zWeight * (sample.z - state.base.z),
        bendWeight * (sample.bend - state.base.bend),
        (step ? .16 : .42) * (sample.along - state.base.along)
      );
      const key = step ? (step.fingers.includes(id) ? step.k : null) : keyAt(sample.point);
      if (!state.phase) {
        if (score > threshold && time > state.cool && key) {
          Object.assign(state, {phase: 1, begin: time, peak: score, best: key, point: sample.point});
        } else {
          const weight = 1 - Math.exp(-elapsed / 180);
          for (const field of ['z', 'bend', 'along']) {
            state.base[field] += (sample[field] - state.base[field]) * weight;
          }
        }
      } else {
        if (score > state.peak && key) {
          Object.assign(state, {peak: score, best: key, point: sample.point});
        }
        const duration = time - state.begin;
        const rebound = score < threshold * .48 || score < state.peak * .48;
        if (rebound || duration > 400) {
          if (rebound && duration >= 18 && duration <= 380) {
            if (!step) {
              emit(state.best, id, time, state.peak);
            } else if (key && (!trainingTap || state.peak > trainingTap.peak)) {
              trainingTap = {point: state.point, peak: state.peak};
            }
          }
          Object.assign(state, {phase: 0, cool: time + (rebound ? 85 : 60), base: sample});
        }
      }
      if (diagnostics.length < 15000) {
        diagnostics.push([Math.round(time), id, +score.toFixed(3), key || '', state.phase]);
      }
    }
  }
  for (const id of states.keys()) {
    if (!seen.has(id)) states.delete(id);
  }
  if (trainingTap) {
    // Discard any motion started for the preceding prompt.
    for (const state of states.values()) state.phase = 0;
  }
  return trainingTap;
}

function drawKeys(layout, time, preview = false) {
  const row = preview ? layout.row : rowVector(layout);
  const screen = (x, y) => add(layout.origin, add(mul(layout.column, x), mul(row, y)));
  for (const key of keys) {
    const left = key.x - key.w / 2 + .035, right = key.x + key.w / 2 - .035;
    const bottom = key.y - key.h / 2 + .035, top = key.y + key.h / 2 - .035;
    const corners = [[left, bottom], [right, bottom], [right, top], [left, top]];
    ctx.beginPath();
    corners.forEach(([x, y], i) => {
      const point = screen(x, y);
      if (i === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.closePath();
    ctx.fillStyle = lastKey?.k === key.k && time - lastKey.t < 230 ? '#187452' : '#1c3a34';
    ctx.fill();
    ctx.strokeStyle = preview ? '#42665d' : '#80b6a7';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    const point = screen(key.x, key.y);
    ctx.fillStyle = preview ? '#a8c9bf' : '#e7f9f3';
    ctx.font = `600 ${Math.max(11, layout.pitch * .35)}px system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(key.k === 'Backspace' ? '⌫' : key.k, point.x, point.y);
  }
}

function draw(hands, time) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!calJob && $('overlay').checked) {
    const pitch = Math.min(canvas.width / 14, canvas.height / 6);
    const preview = {
      origin: {x: canvas.width / 2 - 4.6 * pitch, y: canvas.height / 2},
      column: {x: pitch, y: 0},
      row: {x: 0, y: -pitch * .8},
      pitch
    };
    drawKeys(calibration ?? preview, time, !calibration);
  }
  for (const hand of hands) {
    ctx.strokeStyle = '#85e0bf';
    ctx.lineWidth = 2;
    for (const [from, to] of connections) {
      ctx.beginPath();
      ctx.moveTo(hand.p[from].x, hand.p[from].y);
      ctx.lineTo(hand.p[to].x, hand.p[to].y);
      ctx.stroke();
    }
    tips.forEach((index, finger) => {
      const point = hand.p[index];
      const down = states.get(hand.id * tips.length + finger)?.phase;
      ctx.beginPath();
      ctx.arc(point.x, point.y, down ? 9 : 5, 0, 2 * Math.PI);
      ctx.fillStyle = down ? '#ffe195' : '#ffb86d';
      ctx.fill();
    });
  }
}

function loop(time) {
  if (!active) return;
  try {
    if (video.readyState >= 2 && video.currentTime !== lastVideo) {
      lastVideo = video.currentTime;
      // Cameras can renegotiate dimensions when the device or capture orientation changes.
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        if (calibration || calJob) {
          invalidate();
          status('相機畫面尺寸已變更，請重新校正。');
        }
      }
      const hands = handsFrom(model.detectForVideo(video, time));
      frames++;
      if (time - fpsAt > 1000) {
        fps = frames * 1000 / (time - fpsAt);
        fpsAt = time;
        frames = 0;
      }
      if (calJob) train(hands, time);
      if (armAt) {
        if (time >= armAt) {
          armAt = 0;
          resetState();
          running = true;
          status('辨識中');
        } else {
          status(`開始倒數 ${Math.ceil((armAt - time) / 1000)} 秒`);
        }
      }
      if (running) detect(hands, time);
      draw(hands, time);
      $('metrics').textContent = `FPS ${fps.toFixed(1)} · Hands ${hands.length}/2 · Events ${events.length} · ${running ? 'ON' : 'PAUSED'}`;
    }
  } catch (error) {
    stop();
    status(`辨識中斷：${error.message}`, true);
    return;
  }
  raf = requestAnimationFrame(loop);
}

function resumeAudio() {
  if (!$('beep').checked) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  audio ??= new Audio();
  audio.resume().catch(() => {});
}

$('start').onclick = () => start();
$('stop').onclick = stop;
$('camera').onchange = () => {
  if (active) {
    stop();
    start();
  }
};
$('mirror').onchange = () => {
  invalidate();
  if (active) status('鏡像已變更，請重新校正。');
};
$('cal').onclick = () => {
  resumeAudio();
  beginTraining();
};
$('arm').onclick = () => {
  if (running || armAt) {
    pauseRecognition();
    status('已暫停辨識。');
  } else if (calibration) {
    resumeAudio();
    armAt = performance.now() + 3000;
    $('arm').textContent = '暫停辨識';
  }
};
$('settings').onclick = () => {
  if (calJob) {
    finishTraining();
    status('已取消校正。');
  } else if (running || armAt) {
    pauseRecognition();
    status('已暫停辨識。');
  }
  $('settingsPage').showModal();
};
for(const id of ['threshold','pitch','zw','bw'])$(id).oninput=()=>{$(id+'V').textContent=Number($(id).value).toFixed(2);resetState()};text.oninput=count;$('space').onclick=()=>append('Space');$('back').onclick=()=>append('Backspace');$('enter').onclick=()=>append('Enter');$('shift').onclick=()=>append('Shift');$('clear').onclick=()=>{if(!text.value||confirm('清空目前文字？')){text.value='';count()}};$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(text.value);status('已複製文字，可切換至其他 App 貼上。')}catch{ text.focus();text.select();status('無法存取剪貼簿；已選取文字，請手動複製。',true)}};$('share').onclick=async()=>{if(!navigator.share){status('瀏覽器不支援系統分享，請使用複製。',true);return}try{await navigator.share({text:text.value});status('已返回分享流程。')}catch(e){if(e.name!=='AbortError')status(`分享失敗：${e.message}`,true)}};
function download(name,data,type){const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}$('save').onclick=()=>download('airtype-note.txt',text.value,'text/plain;charset=utf-8');$('exportLog').onclick=()=>download('airtype-debug.json',JSON.stringify({version:'0.2',calibration,settings:{threshold:+$('threshold').value,pitch:+$('pitch').value,zw:+$('zw').value,bw:+$('bw').value},events,diagnostics,columns:['timeMs','finger','score','candidate','phase']},null,2),'application/json');document.addEventListener('visibilitychange', () => {
  if (!document.hidden || !active) return;
  const wasTraining = Boolean(calJob);
  finishTraining();
  status(wasTraining ? '校正已中止，請重新開始。' : '已暫停辨識。');
});
window.addEventListener('pagehide', () => { if (active || starting) stop(); });

start(true);
