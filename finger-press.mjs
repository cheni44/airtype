// All distances are relative to palm width, in the moving palm's coordinate frame.
export function trackPress(previous, hands, time) {
  const slots = hands.map((points, hand) => {
    if (!points) return null;
    const old = previous?.slots[hand];
    if (!old || time - previous.time > 220) {
      return {base:points.slice(), ready:time+150, held:Array(5).fill(false)};
    }
    return old;
  });
  const motion=Array(30).fill(0);
  hands.forEach((points,hand)=>{
    const state=slots[hand];
    if (!state) return;
    for (let finger=0;finger<5;finger++) {
      const i=finger*3;
      const delta=points.slice(i,i+3).map((v,j)=>v-state.base[i+j]);
      // Curl shortens the finger along the palm; flexion also travels palmward.
      const depth=delta[2]*(hand===0?-1:1);
      const travel=Math.max(-delta[1],depth,finger===0?-delta[0]:0);
      if (state.held[finger]) {
        if (travel<.032) state.held[finger]=false;
      } else if (time>=state.ready && travel>=.085) {
        state.held[finger]=true;
        motion[hand*15+i+1]=travel;
      } else if (travel<.045) {
        const alpha=1-Math.exp(-(time-(previous?.time??time))/320);
        for (let j=0;j<3;j++) state.base[i+j]+=delta[j]*alpha;
      }
    }
  });
  return {slots,time,motion};
}
