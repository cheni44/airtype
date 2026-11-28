const $=id=>document.getElementById(id);
const video=$('video'), canvas=$('canvas'),ctx=canvas.getContext('2d'),text=$('text');
const version='0.10.21', base=`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${version}`;
const modelURL='https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
let model,stream,active=false,running=false,starting=false,raf=0,lastVideo=-1,calibration=null,calJob=null,armAt=0,states=new Map(),prevHands=[],shift=false,events=[],lastKey=null,frames=0,fps=0,fpsAt=0,diagnostics=[],audio,startAttempt;
const tips=[4,8,12,16,20], mcp=[2,5,9,13,17], pip=[3,6,10,14,18];
const connections=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const dot=(a,b)=>a.x*b.x+a.y*b.y, sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y}), add=(a,b)=>({x:a.x+b.x,y:a.y+b.y}),mul=(a,s)=>({x:a.x*s,y:a.y*s}),norm=a=>Math.hypot(a.x,a.y),unit=a=>mul(a,1/(norm(a)||1)),avg=a=>mul(a.reduce(add,{x:0,y:0}),1/a.length), clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function status(s,error=false){$('status').textContent=s;$('status').classList.toggle('error',error)}
function count(){$('count').textContent=`${Array.from(text.value).length} 字元`}
function append(key){if(key==='Shift'){shift=!shift;$('shift').textContent=`Shift: ${shift?'on':'off'}`;return}const focused=document.activeElement===text; let s=focused?text.selectionStart:text.value.length,e=focused?text.selectionEnd:s; if(key==='Backspace'){if(s===e&&s>0){s-=Array.from(text.value.slice(0,s)).at(-1).length}text.setRangeText('',s,e,'end')}else{let value=key==='Space'?' ':key==='Enter'?'\n':shift?key.toUpperCase():key.toLowerCase();text.setRangeText(value,s,e,'end');if(shift){shift=false;$('shift').textContent='Shift: off'}}count()}
function resetState(){states.clear();prevHands=[];lastKey=null}
function invalidate(){running=false;armAt=0;calibration=null;calJob=null;resetState();$('arm').disabled=true;$('arm').textContent='開始辨識'}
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

async function start() {
  if (starting || active) return;
  const attempt = new AbortController();
  startAttempt = attempt;
  starting = true;
  $('start').disabled = true;
  $('camera').disabled = true;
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
    status('雙手入鏡後，按下校正 Home Row。');
    raf = requestAnimationFrame(loop);
  } catch (error) {
    if (!attempt.signal.aborted) {
      stop();
      status(`無法啟動：${error.message}`, true);
    }
  } finally {
    if (startAttempt === attempt) {
      startAttempt = null;
      starting = false;
      $('start').disabled = active;
      $('camera').disabled = active;
    }
  }
}

function stop(){startAttempt?.abort();startAttempt=null;starting=false;active=false;cancelAnimationFrame(raf);stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;invalidate();$('stage').classList.remove('live');ctx.clearRect(0,0,canvas.width,canvas.height);$('start').disabled=false;$('camera').disabled=false;$('stop').disabled=true;$('cal').disabled=true;status('相機已停止；文字仍保留。')}
function imagePoint(p){return{x:($('mirror').checked?1-p.x:p.x)*canvas.width,y:p.y*canvas.height,z:p.z*canvas.width}}
function handsFrom(r){const hs=r.landmarks.map(raw=>({p:raw.map(imagePoint)}));if(!calibration){hs.sort((a,b)=>a.p[0].x-b.p[0].x);hs.forEach((h,i)=>h.id=i);return hs} // match to calibrated wrist anchors, stable across missing detections
 const anchors=calibration.wrists; if(hs.length===2){let direct=norm(sub(hs[0].p[0],anchors[0]))+norm(sub(hs[1].p[0],anchors[1])),rev=norm(sub(hs[0].p[0],anchors[1]))+norm(sub(hs[1].p[0],anchors[0]));hs[0].id=direct<=rev?0:1;hs[1].id=1-hs[0].id}else if(hs.length===1){hs[0].id=norm(sub(hs[0].p[0],anchors[0]))<norm(sub(hs[0].p[0],anchors[1]))?0:1}return hs}
function calibrate(samples){const all=samples.map(hs=>{const p=hs.flatMap(h=>tips.slice(1).map(i=>h.p[i])).sort((a,b)=>a.x-b.x);return {p,wrists:hs.map(h=>h.p[0])}});const pts=Array.from({length:8},(_,i)=>avg(all.map(a=>a.p[i])));const wrists=[0,1].map(i=>avg(all.map(a=>a.wrists[i])));const idx=[0,1,2,3,6,7,8,9], mx=4.5, center=avg(pts);let vec={x:0,y:0},den=0;idx.forEach((k,i)=>{vec=add(vec,mul(sub(pts[i],center),k-mx));den+=(k-mx)**2});vec=mul(vec,1/den);const pitch=norm(vec);if(pitch<canvas.width*.018||pitch>canvas.width*.14)throw Error('雙手跨度不合理，請調整相機距離。');const u=unit(vec), wristMean=avg(wrists), away=sub(center,wristMean);let v=unit(sub(away,mul(u,dot(away,u))));if(norm(v)<.5)throw Error('無法辨識手掌朝向，請調整相機。');const origin=sub(center,mul(vec,mx));const residual=Math.sqrt(pts.reduce((acc,p,i)=>acc+norm(sub(p,add(origin,mul(vec,idx[i]))))**2,0)/8)/pitch;if(residual>.85)throw Error('基準列偏差太大；請將八指排列成自然水平基準列。');return{origin,u,v,pitch,wrists,residual}}
function keyLayout(){if(!calibration)return[];const ks=[];const rows=[['1234567890',-.5,2],['QWERTYUIOP',-.25,1],['ASDFGHJKL;',0,0],['ZXCVBNM,.',.5,-1]];for(const [chars,offset,y]of rows)Array.from(chars).forEach((k,i)=>ks.push({k,x:i+offset,y,w:1,h:1}));ks.push({k:'Space',x:4.5,y:-2,w:5,h:1},{k:'Backspace',x:10.25,y:2,w:1.5,h:1},{k:'Enter',x:10.5,y:0,w:1,h:1});return ks}
function plane(p){const d=sub(p,calibration.origin);return{x:dot(d,calibration.u)/calibration.pitch,y:dot(d,calibration.v)/(calibration.pitch*Number($('pitch').value))}}
function screen(x,y){return add(calibration.origin,add(mul(calibration.u,x*calibration.pitch),mul(calibration.v,y*calibration.pitch*Number($('pitch').value))))}
function keyAt(p){const a=plane(p);return keyLayout().find(k=>Math.abs(a.x-k.x)<=k.w/2&&Math.abs(a.y-k.y)<=k.h/2)?.k||null}
function feature(h,i){const a=h.p[tips[i]],b=h.p[mcp[i]],c=h.p[pip[i]],w=h.p[0];const width=Math.max(15,norm(sub(h.p[5],h.p[17])));const p1=unit(sub(c,b)),p2=unit(sub(a,c));return {z:(a.z-b.z)/width,bend:1-dot(p1,p2),along:dot(sub(a,b),calibration.v)/width,point:a,width}}
function beep(){if(!$('beep').checked||!audio)return;try{const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=650;g.gain.value=.045;o.connect(g);g.connect(audio.destination);o.start();o.stop(audio.currentTime+.04)}catch{}}
function emit(key,id,t,peak){if(!key)return;append(key);events.push({time:Math.round(t),key,finger:id,score:+peak.toFixed(3)});if(events.length>2000)events.shift();lastKey={k:key,t};$('log').textContent=events.slice(-8).reverse().map(e=>`${e.time} ms  ${e.key}  finger ${e.finger}  ${e.score}`).join('\n');beep()}
function detect(hs,t){const th=Number($('threshold').value),zw=Number($('zw').value),bw=Number($('bw').value);const seen=new Set();for(const h of hs){for(let i=0;i<5;i++){const id=h.id*5+i,f=feature(h,i);seen.add(id);let s=states.get(id);if(!s||t-s.last>180){states.set(id,{base:f,last:t,phase:0,peak:0,cool:0});continue}const dt=t-s.last;s.last=t;const dz=f.z-s.base.z,db=f.bend-s.base.bend,da=f.along-s.base.along;const score=Math.sqrt((zw*dz)**2+(bw*db)**2+(.42*da)**2);const key=keyAt(f.point);s.score=score;s.key=key;
// Motion excursion then rebound. No claim of physical contact; relative depth is only a proxy.
if(s.phase===0){if(score>th&&t>s.cool&&key){s.phase=1;s.begin=t;s.peak=score;s.best=key}else{const a=1-Math.exp(-dt/180);for(const k of ['z','bend','along'])s.base[k]+=(f[k]-s.base[k])*a}}
else{if(score>s.peak){s.peak=score;if(key)s.best=key}const dur=t-s.begin;if(score<th*.48||score<s.peak*.48){if(dur>=18&&dur<=380){emit(s.best,id,t,s.peak)}s.phase=0;s.cool=t+85;s.base={...f}}else if(dur>400){s.phase=0;s.cool=t+60;s.base={...f}}}
if(diagnostics.length<15000)diagnostics.push([Math.round(t),id,+score.toFixed(3),key||'',s.phase]);}}
for(const id of states.keys())if(!seen.has(id))states.delete(id)}
function draw(hs,t){ctx.save();if($('mirror').checked){ctx.translate(canvas.width,0);ctx.scale(-1,1)}ctx.drawImage(video,0,0,canvas.width,canvas.height);ctx.restore();if(calibration&&$('overlay').checked){for(const k of keyLayout()){const corners=[[k.x-k.w/2+.035,k.y-k.h/2+.035],[k.x+k.w/2-.035,k.y-k.h/2+.035],[k.x+k.w/2-.035,k.y+k.h/2-.035],[k.x-k.w/2+.035,k.y+k.h/2-.035]].map(([x,y])=>screen(x,y));ctx.beginPath();corners.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fillStyle=lastKey?.k===k.k&&t-lastKey.t<230?'rgba(25,210,140,.65)':'rgba(5,25,22,.29)';ctx.fill();ctx.strokeStyle='rgba(208,255,239,.8)';ctx.lineWidth=1.4;ctx.stroke();const p=screen(k.x,k.y);ctx.fillStyle='white';ctx.font=`600 ${Math.max(11,calibration.pitch*.35)}px system-ui`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(k.k==='Backspace'?'⌫':k.k,p.x,p.y)}}for(const h of hs){ctx.strokeStyle='#85e0bf';ctx.lineWidth=2;for(const [a,b]of connections){ctx.beginPath();ctx.moveTo(h.p[a].x,h.p[a].y);ctx.lineTo(h.p[b].x,h.p[b].y);ctx.stroke()}h.p.forEach((p,i)=>{ctx.beginPath();ctx.arc(p.x,p.y,tips.includes(i)?5:2.6,0,Math.PI*2);ctx.fillStyle=tips.includes(i)?'#ffcc78':'#baf8df';ctx.fill()});tips.forEach((idx,i)=>{const s=states.get(h.id*5+i);if(s?.phase){ctx.beginPath();ctx.arc(h.p[idx].x,h.p[idx].y,10,0,Math.PI*2);ctx.strokeStyle='#ffda77';ctx.lineWidth=3;ctx.stroke()}})}}
function loop(t){if(!active)return;try{if(video.readyState>=2&&video.currentTime!==lastVideo){lastVideo=video.currentTime;const hs=handsFrom(model.detectForVideo(video,t));prevHands=hs;frames++;if(t-fpsAt>1000){fps=frames*1000/(t-fpsAt);fpsAt=t;frames=0}if(calJob){if(t<calJob.start){status(`校正倒數 ${Math.ceil((calJob.start-t)/1000)} 秒：請放回八指。`)}else if(t<calJob.end){if(hs.length===2)calJob.samples.push(hs);status(`採樣中… 雙手 ${hs.length}/2`)}else{try{if(calJob.samples.length<5)throw Error('雙手樣本不足');calibration=calibrate(calJob.samples);$('arm').disabled=false;status(`校正完成；基準列偏差 ${calibration.residual.toFixed(2)} 鍵距。確認配置後開始辨識。`)}catch(e){status(`校正失敗：${e.message}`,true)}calJob=null;resetState();$('cal').disabled=false}}
if(armAt){if(t>=armAt){armAt=0;resetState();running=true;status('辨識中：先慢速敲擊 F、J，確認後再加速。')}else status(`開始倒數 ${Math.ceil((armAt-t)/1000)} 秒`)}if(running&&calibration)detect(hs,t);draw(hs,t);$('metrics').textContent=`FPS ${fps.toFixed(1)} · Hands ${hs.length}/2 · Events ${events.length} · ${running?'ON':'PAUSED'}`}}catch(e){stop();status(`辨識中斷：${e.message}`,true);return}raf=requestAnimationFrame(loop)}
$('start').onclick=start;$('stop').onclick=stop;$('mirror').onchange=()=>{invalidate();$('cal').disabled=!active;status('鏡像已變更，請重新校正。')};$('cal').onclick=()=>{invalidate();const t=performance.now();calJob={start:t+3000,end:t+4300,samples:[]};$('cal').disabled=true;status('3 秒後開始校正，請準備雙手。')};$('arm').onclick=()=>{if(running||armAt){running=false;armAt=0;resetState();$('arm').textContent='開始辨識';status('已暫停辨識。')}else if(calibration){try{audio??=new (window.AudioContext||window.webkitAudioContext)();audio.resume().catch(()=>{})}catch{}armAt=performance.now()+3000;$('arm').textContent='暫停辨識'}};
for(const id of ['threshold','pitch','zw','bw'])$(id).oninput=()=>{$(id+'V').textContent=Number($(id).value).toFixed(2);resetState()};text.oninput=count;$('space').onclick=()=>append('Space');$('back').onclick=()=>append('Backspace');$('enter').onclick=()=>append('Enter');$('shift').onclick=()=>append('Shift');$('clear').onclick=()=>{if(!text.value||confirm('清空目前文字？')){text.value='';count()}};$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(text.value);status('已複製文字，可切換至其他 App 貼上。')}catch{ text.focus();text.select();status('無法存取剪貼簿；已選取文字，請手動複製。',true)}};$('share').onclick=async()=>{if(!navigator.share){status('瀏覽器不支援系統分享，請使用複製。',true);return}try{await navigator.share({text:text.value});status('已返回分享流程。')}catch(e){if(e.name!=='AbortError')status(`分享失敗：${e.message}`,true)}};
function download(name,data,type){const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}$('save').onclick=()=>download('airtype-note.txt',text.value,'text/plain;charset=utf-8');$('exportLog').onclick=()=>download('airtype-debug.json',JSON.stringify({version:'0.1',calibration,settings:{threshold:+$('threshold').value,pitch:+$('pitch').value,zw:+$('zw').value,bw:+$('bw').value},events,diagnostics,columns:['timeMs','finger','score','candidate','phase']},null,2),'application/json');document.addEventListener('visibilitychange',()=>{if(document.hidden&&active){running=false;armAt=0;resetState();$('arm').textContent='開始辨識'}else if(active)status('已暫停輸入；若相機位置改變，請重新校正。')});window.addEventListener('pagehide',()=>{if(active||starting)stop()});
