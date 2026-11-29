import test from 'node:test';
import assert from 'node:assert/strict';
import {sentenceCorpus,sentenceHints} from '../sentence-hints.mjs';
import {signature} from '../finger-words-model.mjs';

const corpus=sentenceCorpus('We ordered two pizzas.');
const entries=word=>signature(word).map(id=>({ids:[id]}));
test('preceding words disambiguate the same finger sequence',()=>{
  const taps=entries('good');
  assert.deepEqual(taps,entries('food'));
  assert.equal(sentenceHints('The soup tastes ',taps,corpus)[0].sentence,'The soup tastes good.');
  assert.equal(sentenceHints('We ordered ',taps,corpus)[0].sentence,'We ordered food for lunch.');
  assert.deepEqual(sentenceHints('Unrelated vocabulary ',taps,corpus),[]);
});
test('practice passage, typed prefix and digit constraints',()=>{
  assert.equal(sentenceHints('Earlier. We ordered tw',[],corpus)[0].suffix,'o pizzas.');
  assert.equal(sentenceHints('Meet me in room ',[{ids:[4],digit:'7'}],corpus)[0].suffix,'7.');
});
