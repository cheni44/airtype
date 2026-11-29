// Coordinates are measured in palm widths. Estimate motion shared by the fingers
// before testing individual strokes; a drifting hand frame can move all five.
const median = values => values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];

function newSlot(points, time) {
  return {
    base: points.slice(), settling:[points.slice()], history: [], ready: time+320,
    fingers: Array.from({length:5},()=>({held:false, noise:.008, axis:-1, releaseAt:null}))
  };
}

function pressAxes(relative, hand, finger) {
  const axes = [-relative[1], relative[2]*(hand===0?-1:1)];
  if (finger===0) axes.push(-relative[0]);
  return axes;
}

export function trackPress(previous, hands, time) {
  const motion=Array(30).fill(0), heldMotion=Array(30).fill(0);
  const elapsed=previous ? time-previous.time : Infinity;
  const slots=hands.map((points,hand)=>{
    if (!points) return null;
    const state=previous?.slots[hand];
    if (!state || elapsed>220 || elapsed<=0) return newSlot(points,time);
    if (state.settling) {
      state.settling.push(points.slice());
      if (time < state.ready || state.settling.length < 4) return state;
      state.base = points.map((_,i)=>median(state.settling.map(frame=>frame[i])));
      state.settling=null;
    }
    const delta=points.map((value,i)=>value-state.base[i]);
    const common=[0,1,2].map(axis=>median([0,1,2,3,4].map(f=>delta[3*f+axis])));
    const sample=state.fingers.map((_,f)=>pressAxes(common.map((v,j)=>delta[3*f+j]-v),hand,f));
    state.history=state.history.filter(frame=>time-frame.time<=210);
    const prior=state.history.at(-1);
    state.fingers.forEach((finger,f)=>{
      const axes=sample[f], k=hand*15+f*3+1;
      // Two consecutive frames must agree on the same downward axis.
      const threshold=Math.max(.075, finger.noise*4.5);
      if (finger.held) {
        if (axes[finger.axis]<threshold*.38) {
          finger.releaseAt??=time;
          if (time-finger.releaseAt>=25) finger.held=false;
        } else finger.releaseAt=null;
        if (finger.held) heldMotion[k]=1;
        return;
      }
      if (time>=state.ready && prior && time-prior.time<=120) {
        const axis=axes.findIndex((value,a)=>value>=threshold && prior.sample[f][a]>=threshold*.82 &&
          state.history.some(frame=>frame.time<prior.time && frame.sample[f][a]<threshold*.32 &&
            value-frame.sample[f][a]>=threshold*.85));
        if (axis>=0) {
          finger.held=true; finger.axis=axis; finger.releaseAt=null;
          motion[k]=heldMotion[k]=axes[axis];return;
        }
      }
      const amplitude=Math.max(...axes.map(Math.abs));
      if (time<state.ready || amplitude<.055) {
        const alpha=1-Math.exp(-elapsed/500);
        finger.noise+=alpha*(Math.min(amplitude,.05)-finger.noise);
      }
    });
    state.history.push({time,sample});
    // Recenter small resting fluctuations without following a raised or held finger.
    const alpha=1-Math.exp(-elapsed/750);
    delta.forEach((d,i)=>{
      const individual=d-common[i%3];
      if (!state.fingers[Math.floor(i/3)].held && Math.abs(individual)<.035) state.base[i]+=alpha*individual;
    });
    return state;
  });
  return {slots,time,motion,heldMotion};
}
