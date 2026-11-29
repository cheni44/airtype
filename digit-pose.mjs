// Count fingers relative to their own palm, independent of left/right ordering.
export function countFingers(hand,aspect) {
  const point=i=>[hand[i].x*aspect,hand[i].y,hand[i].z*aspect];
  const length=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  const wrist=point(0), width=length(point(5),point(17));
  if (width<.035) return null;
  let count=0;
  for (const base of [5,9,13,17]) {
    const [m,p,d,t]=[base,base+1,base+2,base+3].map(point);
    const chain=length(m,p)+length(p,d)+length(d,t);
    if (!chain) return null;
    const straight=length(m,t)/chain;
    const reach=(length(t,wrist)-length(p,wrist))/width;
    if (straight>.83 && reach>.18) count++;
    else if (straight>.77 && reach>.10) return null;
  }
  const spread=length(point(4),point(5))/width;
  const thumbReach=(length(point(4),point(17))-length(point(3),point(17)))/width;
  if (spread>.65 && thumbReach>.10) count++;
  else if (spread>.55 && thumbReach>.06) return null;
  return count;
}

// Raising a wrist distinguishes a number sign from typing at rest. A new
// presentation starts only after all raised wrists return to their resting band.
export function trackNumber(previous,hands,time,aspect) {
  const state=previous??{rest:[null,null],raised:[false,false],key:null,since:time,locked:false};
  state.digit=null;
  if (time-state.last>220) {state.key=null;state.since=time;}
  const elapsed=Math.min(100,time-(state.last??time));
  state.last=time;
  const counts=[];
  hands.forEach((hand,i)=>{
    if (!hand) {
      // Losing a raised hand would make a two-hand number look like a smaller one.
      if (state.raised[i]) state.locked=true;
      state.rest[i]=null;state.raised[i]=false;return;
    }
    const y=hand[0].y;
    state.rest[i]??=y;
    const width=Math.max(.06,Math.hypot((hand[5].x-hand[17].x)*aspect,hand[5].y-hand[17].y));
    const lift=(state.rest[i]-y)/width;
    state.raised[i]=lift>(state.raised[i] ? .30 : .65);
    if (state.raised[i]) counts.push(countFingers(hand,aspect));
    else state.rest[i]+=(y-state.rest[i])*(1-Math.exp(-elapsed/650));
  });
  state.active=counts.length>0;
  if (!state.active) {state.key=null;state.locked=false;return state;}
  const sum=counts.reduce((a,b)=>a+b,0);
  const key=counts.includes(null)||sum>9?null:String(sum);
  const pose=key===null?null:state.raised.join(',')+':'+key;
  if (pose!==state.key) {state.key=pose;state.since=time;}
  if (pose && !state.locked && time-state.since>=500) {
    state.digit=key;state.locked=true;
  }
  return state;
}
