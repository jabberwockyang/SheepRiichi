'use strict';

// All players act on a private observation and return a referee-supplied action.
// No policy owns the deck, settlement, legality checks, or the shuffle RNG.
const R = require('./riichi');
const {idx, distance, effective} = R;
const DEFAULTS = Object.freeze({
  defense: 1, dora: 7, ukeire: 1, shape: 1, riichiMin: 1, callMax: 2
});
const styles = {
  tuned: require('./tuned.json'), balance: {}, attack: {defense: .12}, defend: {defense: 2.6},
  efficiency: {defense: 0, dora: 0}
};
const NAMES = Object.freeze([...Object.keys(styles), 'random', 'tsumogiri', 'sheep']);
const simple = i => i < 27 && i % 9 !== 0 && i % 9 !== 8;
const valueHonor = (i, v) => i >= 31 || i === 26 + v.round || i === 26 + v.seat;
const fixedTrip = (groups, v) => groups.some(g => g.kind !== 'seq' && valueHonor(g.i, v));
const openPlan = (c, fixed, v) =>
  c.some((k, j) => k >= 3 && valueHonor(j, v)) ||
  c.every((k, j) => !(k + fixed[j]) || simple(j));

function parameters(name, overrides) {
  if (!NAMES.includes(name)) throw Error('未知 Bot ' + name);
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) throw Error('Bot 参数须为对象');
  for (const [key, value] of Object.entries(overrides)) {
    if (!Object.hasOwn(styles, name)) throw Error(name + ' 不接受策略参数');
    if (!Object.hasOwn(DEFAULTS, key) || !Number.isFinite(value) ||
        (key === 'callMax' ? !Number.isInteger(value) || value < -1 || value > 6 :
         key === 'riichiMin' ? !Number.isInteger(value) || value < 1 || value > 136 :
         value < 0 || value > 100)) throw Error('无效 Bot 参数 ' + key);
  }
  return {...DEFAULTS, ...styles[name], ...overrides};
}

function createBot(name = 'balance', params = {}, seed = 1) {
  const p = parameters(name, params);
  if (!Number.isInteger(seed)) throw Error('Bot 种子须为整数');
  let rng = seed >>> 0;
  return (v, actions) => {
    if (actions.length === 1) return actions[0];
    const win = actions.find(a => a.type === 'ron' || a.type === 'tsumo');
    if (win) return win;
    if (name === 'random') {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return actions[Math.floor(rng * actions.length / 4294967296)];
    }
    const pass = actions.find(a => a.type === 'pass');
    if (name === 'tsumogiri') return pass ||
      actions.find(a => a.type === 'discard' && !a.riichi && a.tile === v.hand.at(-1)) ||
      actions.find(a => a.type === 'discard' && !a.riichi);
    if (name === 'sheep') {
      if (pass) return pass;
      const choice = R.analyze(v).decision;
      return actions.find(a => a.type === 'discard' && a.tile === choice.tile && a.riichi === choice.riichi) ||
        actions.find(a => a.type === 'discard' && a.tile === choice.tile);
    }
    if (pass) return call(v, actions, p) || pass;
    return play(v, actions, p);
  };
}

// A deliberately conservative set of open-hand plans: keep yakuhai or
// tanyao, improve shanten, and have at least one compatible legal discard.
function call(v, actions, p) {
  if (p.callMax < 0) return;
  const groups = v.melds.map(R.group), n = groups.length;
  const hand = v.hand.slice(0, -1), counts = R.count(hand);
  const fixed = R.count(groups.flatMap(g => g.tiles));
  const before = distance(counts, n, fixed);
  const danger = v.opponents.some(o => o.riichi);
  if (!before || (danger && before > 1 && p.defense >= 1)) return;
  const opened = groups.some(g => g.open), guaranteed = fixedTrip(groups, v);
  if (!opened && before - 1 > p.callMax) return;
  let best, bestScore = -Infinity;
  for (const a of actions) {
    if (a.type === 'pass') continue;
    const id = idx(a.tile), kan = a.type === 'daiminkan';
    const honor = a.type !== 'chi' && valueHonor(id, v);
    const c = counts.slice(), f = fixed.slice();
    f[id]++;
    for (const tile of a.tiles) { c[idx(tile)]--; f[idx(tile)]++; }
    const sh = distance(c, n + 1, f);
    if (sh > (opened ? before : p.callMax)) continue;
    if (kan) {
      if (danger || sh > before || !(guaranteed || honor)) continue;
    } else {
      if (sh >= before) continue;
      const blocked = (a.blocked || []).map(idx);
      let possible = false;
      for (let i = 0; i < 34 && !possible; i++) {
        if (!c[i] || blocked.includes(i)) continue;
        c[i]--;
        const yaku = guaranteed || honor || openPlan(c, f, v);
        possible = yaku && distance(c, n + 1, f) === sh;
        c[i]++;
      }
      if (!possible) continue;
    }
    const score = -10 * sh + 2 * Number(honor) + Number(kan);
    if (score > bestScore) { best = a; bestScore = score; }
  }
  return best;
}

function chooseKan(actions, c, n, fixed) {
  for (const a of actions) {
    if (a.type !== 'ankan' && a.type !== 'kakan') continue;
    const after = c.slice(), used = fixed.slice();
    for (const tile of a.tiles) { after[idx(tile)]--; used[idx(tile)]++; }
    if (distance(after, n + Number(a.type === 'ankan'), used) <= distance(c, n, fixed)) return a;
  }
}

function play(v, actions, p) {
  const counts = R.count(v.hand), groups = v.melds.map(R.group), n = groups.length;
  const used = groups.flatMap(g => g.tiles), fixed = R.count(used);
  const abort = actions.find(a => a.type === 'kyuushu');
  if (abort && counts.filter((k, i) => k && !simple(i)).length < 11) return abort;
  if (!v.opponents.some(o => o.riichi)) {
    const kan = chooseKan(actions, counts, n, fixed);
    if (kan) return kan;
  }
  const seen = counts.slice();
  // Called discards are already present in the fixed melds. safe is used
  // only for furiten and danger, never as an additional physical tile.
  for (const tiles of [used, v.indicators, v.visible, v.river, ...v.opponents.map(o => o.river)])
    for (const t of tiles) seen[idx(t)]++;
  const doras = v.indicators.map(t => R.dora(idx(t)));
  const closed = groups.every(g => !g.open), guaranteed = fixedTrip(groups, v);
  const s = {seen, doras, closed, groups, used, seat: v.seat, round: v.round};
  const enemies = R.threats(v);
  const leading = v.lastHand && v.scores[0] > Math.max(...v.scores.slice(1));
  const last = v.lastHand && v.scores[0] < Math.min(...v.scores.slice(1));
  const defense = p.defense * (leading ? 1.5 : last ? .55 : 1);
  const rows = [];
  let min = Infinity;
  for (const a of actions) {
    if (a.type !== 'discard' || a.riichi) continue;
    const i = idx(a.tile);
    counts[i]--;
    const sh = distance(counts, n, fixed);
    const shape = R.tieCost(i, counts, s);
    const losesPlan = !closed && !guaranteed && !openPlan(counts, fixed, v);
    counts[i]++;
    min = Math.min(min, sh);
    const lost = Number(a.tile[0] === '0') + doras.filter(d => d === i).length;
    const risk = defense ? R.danger(a.tile, s, enemies).value : 0;
    const penalty = risk * defense * (sh === 0 ? .52 : sh === 1 ? 1 : 1.54);
    const base = -48 * sh - (sh ? 17 : 0) - shape * p.shape - p.dora * lost - penalty -
      (losesPlan && sh > 0 ? 38 : 0);
    rows.push({action: a, i, sh, base});
  }
  // Keep every defensive option. Spend the full effective-tile scan on all
  // choices at 0/1 shanten and a shortlist of candidates farther out.
  rows.sort((a, b) => b.base - a.base);
  let best, bestScore = -Infinity, scanned = 0;
  for (const row of rows) {
    const {action, i, sh} = row;
    let score = row.base, declare = false;
    if (sh === min && (sh <= 1 || ++scanned <= 3)) {
      counts[i]--;
      const outs = effective(counts, n, fixed, sh);
      counts[i]++;
      let live = 0;
      for (const id of outs) live += 4 - seen[id];
      score += p.ukeire * Math.min(65, live) * (sh === 0 ? 4.5 : sh === 1 ? 1.25 : .84);
      if (!sh) {
        const furiten = outs.includes(i) || v.river.some(t => outs.includes(idx(t))) ||
          v.safe?.some(t => outs.includes(idx(t)));
        if (furiten) score -= 28;
        let ronOuts = live, high = true;
        if (!guaranteed || closed) {
          const hand = v.hand.slice();
          hand.splice(hand.lastIndexOf(action.tile), 1);
          ronOuts = 0;
          for (const id of outs) if (seen[id] < 4) {
            const ron = R.score([...hand, R.code(id)], s, false, false);
            if (ron) ronOuts += 4 - seen[id];
            if (!ron || ron.points < 8000) high = false;
          }
        }
        if (!live || (!closed && !ronOuts)) score -= 113;
        if (!closed) score -= (live - ronOuts) * 4;
        declare = closed && !furiten && live >= p.riichiMin && !high && !(leading && ronOuts === live);
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = (declare && actions.find(a => a.type === 'discard' && a.tile === action.tile && a.riichi)) || action;
    }
  }
  return best;
}

module.exports = {createBot, DEFAULTS, NAMES};
