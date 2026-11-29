import assert from 'node:assert/strict';
import test from 'node:test';
import {trackNumber,countFingers} from '../digit-pose.mjs';

function hand(count,y=.7) {
  const p=Array.from({length:21},()=>({x:.5,y,z:0}));
  for (const [f,b] of [5,9,13,17].entries()) {
    const x=.54-f*.025;
    for (const [j,dy] of (f<count?[.08,.12,.15,.18]:[.08,.12,.09,.065]).entries())
      p[b+j]={x,y:y-dy,z:0};
  }
  for(const [j,dx] of (count===5?[.02,.04,.07,.105]:[.02,.03,.033,.02]).entries())
    p[j+1]={x:.5+dx,y:y-.07,z:0};
  return p;
}
test('counted digits 0–9 are independent of side and emitted once per presentation',()=>{
  for(let n=0;n<=9;n++) for(const reverse of [false,true]) {
    let state,time=0;
    const events=[];
    function frames(hands,number) {
      for(let i=0;i<number;i++) {
        state=trackNumber(state,reverse?hands.slice().reverse():hands,time,1);
        time+=40;if(state.digit!==null) events.push(state.digit);
      }
    }
    frames([hand(5),hand(5)],20);
    const a=Math.min(5,n), b=n-a;
    assert.equal(countFingers(hand(a),1),a);
    const raised=[hand(a,.5),b?hand(b,.5):hand(5)];
    frames(raised,10);assert.deepEqual(events,[]);
    frames(raised,30);assert.deepEqual(events,[String(n)]);
    frames([hand(5),hand(5)],12);frames(raised,18);
    assert.deepEqual(events,[String(n),String(n)]);
  }
});

test('gradual changes in typing height do not switch a resting hand to digits',()=>{
  let state;
  for (let frame=0;frame<240;frame++) {
    const y=.7-.0006*frame;
    state=trackNumber(state,[hand(4,y),hand(4)],frame*33,1);
    assert.equal(state.active,false);
  }
});
