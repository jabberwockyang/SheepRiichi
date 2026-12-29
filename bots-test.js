'use strict';
const assert = require('node:assert/strict');
const R = require('./riichi');
const examples = require('./examples');
const {createBot, NAMES, DEFAULTS} = require('./bots');
const {playHand} = require('./referee');

const pass = {type: 'pass'};
const discard = (tile, riichi = false) => ({type: 'discard', tile, riichi});
const balance = createBot();
assert.throws(() => createBot('unknown'));
assert.throws(() => createBot('random', DEFAULTS));
for (const params of [{defence: 1}, {shape: NaN}, {dora: -1}, {riichiMin: 2.5}, {callMax: -2}])
  assert.throws(() => createBot('balance', params));
for (const name of NAMES) {
  const bot = createBot(name);
  assert.equal(bot({}, [pass, {type: 'ron'}]).type, 'ron');
  assert.equal(bot({}, [discard('9s'), {type: 'tsumo'}]).type, 'tsumo');
}

// Feed the exercise engine's legal discard sets to the adapter and verify the
// action (including red fives) is the same object from that set.
for (const {state} of examples) {
  const {rows, decision} = R.analyze(state);
  if (!rows.length) continue;
  const v = R.normalize(state).idata;
  const actions = rows.flatMap(r => r.canRiichi ?
    [discard(r.tile), discard(r.tile, true)] : [discard(r.tile)]);
  const before = JSON.stringify({v, actions});
  const sheep = createBot('sheep')(v, actions);
  assert.deepEqual(sheep, discard(decision.tile, decision.riichi));
  assert(actions.includes(sheep));
  for (const name of NAMES) assert(actions.includes(createBot(name)(v, actions)));
  assert.equal(JSON.stringify({v, actions}), before);
}

const v = R.normalize(examples[0].state).idata;
const options = ['3s', '7s'].flatMap(t => [discard(t), discard(t, true)]);
assert.deepEqual(balance(v, options), discard('3s', true));
assert.deepEqual(createBot('balance', {riichiMin: 5})(v, options), discard('3s'));
assert.equal(createBot('tsumogiri')(v, options).tile, v.hand.at(-1));
// Move an old 2s discard into an opponent's meld. Furiten still applies.
const taken = {...v, river: v.river.slice(0, -1), safe: ['2s'], visible: R.parse('123s')};
assert.deepEqual(balance(taken, options), discard('3s', true));
assert.deepEqual(balance({...taken, safe: []}, options), discard('7s', true));
const sequence = seed => {
  const bot = createBot('random', {}, seed);
  return Array.from({length: 25}, () => bot(v, options));
};
assert.deepEqual(sequence(7), sequence(7));
assert.notDeepEqual(sequence(7), sequence(8));

function response(hand, type, tiles, blocked, bot = balance) {
  const view = R.normalize({hand, phase: 'ron', remain: 36}).idata;
  const action = {type, tile: view.hand.at(-1), tiles: R.parse(tiles), blocked: R.parse(blocked)};
  return bot(view, [pass, action]).type;
}
assert.equal(response('123m456p78s55z99m2p5z', 'pon', '55z', '5z'), 'pon');
assert.equal(response('123m456p78s55z99m2p5z', 'pon', '55z', '5z',
  createBot('balance', {callMax: -1})), 'pass');
assert.equal(response('123m456p78s22z99m2p2z', 'pon', '22z', '2z'), 'pass');
assert.equal(response('234m345p67s66p77s2p8s', 'chi', '67s', '58s'), 'chi');
assert.equal(response('234m345p67s66p99s2p8s', 'chi', '67s', '58s'), 'pass');
assert.equal(response('123m456p78s555z19m5z', 'daiminkan', '555z', ''), 'daiminkan');
for (const [hand, melds, special] of [
  ['123m456p78s555z19m5z', [], {type: 'ankan', tile: '5z', tiles: R.parse('5555z')}],
  ['123m456p78s19m5z', ['555z'], {type: 'kakan', tile: '5z', tiles: ['5z']}],
  ['19m19p19s123z23134m', [], {type: 'kyuushu'}]
]) {
  const view = R.normalize({hand, melds, remain: 36}).idata;
  const actions = [...new Set(view.hand)].map(t => discard(t));
  assert.equal(balance(view, [...actions, special]), special);
}

// Exercise all strategies against the real legal-action enumerator.
for (let i = 0; i < NAMES.length; i++) {
  const run = () => playHand({
    seed: 130 + i, reds: i % 2 === 0,
    bots: [0, 1, 2, 3].map(j => createBot(NAMES[(i + j) % NAMES.length], {}, j + 42))
  });
  assert.deepEqual(run(), run());
}
console.log('Bot checks passed: policy parameters, decisions, calls, determinism and referee integration.');
