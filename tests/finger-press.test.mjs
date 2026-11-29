import test from 'node:test';
import assert from 'node:assert/strict';
import {trackPress} from '../finger-press.mjs';

test('stationary landmark noise is rejected and each intentional press fires once', () => {
  for (const interval of [16,33,66]) for (const hand of [0,1]) for (let finger=0;finger<5;finger++) {
    let state, time=0;
    function frame(flex=0, drift=0) {
      const points=Array.from({length:15},(_,i)=>i%3===1 ? -drift : 0);
      points[finger*3+1]-=flex;
      const hands=[null,null];
      hands[hand]=points;
      state=trackPress(state,hands,time);
      time+=interval;
      return Number(state.motion.some(Boolean));
    }
    for (let i=0;i<200;i++) {
      const jitter=i%13===0 ? .16 : .024*Math.sin(i);
      assert.equal(frame(jitter,.10*Math.sin(i/9)),0);
    }
    for (const flex of [...Array(8).fill(0),...Array(30).fill(-.13),...Array(8).fill(0)]) {
      assert.equal(frame(flex),0);
    }
    const stroke=[.045,.085,.12,...Array(20).fill(.12)];
    assert.equal(stroke.reduce((count,flex)=>count+frame(flex),0),1);
    for (let i=0;i<8;i++) assert.equal(frame(),0);
    assert.equal(frame(.12)+frame(.12)+frame(.12),1);
  }
});
