'use strict';
(function () {
const __M = {};
// ===== config.mjs =====
__M['config'] = (function () {
// RAFAZAS - configuração: ordem das combinações, perfis (estilo) e níveis (dificuldade).
// Valores finais de um bot = padrao  +  perfil  +  nível (o nível tem a última palavra).
// No nível, 'x_parametro' MULTIPLICA o valor do perfil (preserva o estilo); sem 'x_' substitui.
const VERSAO = 'v1.1';

const MODOS = {
  standard: { nome: 'standard', maoInicial: 4, compra: true },
  developing: { nome: 'developing', maoInicial: 8, compra: false },
};

const CONFIG = {
  ordem_combinacoes: ['quina', 'seq5_naipe', 'quadra', 'seq4_naipe', 'full_house', 'seq5', 'flush',
    'seq3_naipe', 'trinca', 'dois_pares', 'par'],
  padrao: {
    temperatura: 0.10, memoria: 2, esquecimento: 0.0, curva_valor: 1.6,
    peso_colecao: 1.0, peso_vaza: 1.0, peso_mao: 0.5, peso_futuro: 0.6,
    custo_entregar: 0.4, peso_negar: 0.3, penalidade_abrir: 0.3,
    bonus_ultimo: 0.8, peso_trunfo_mesa: 0.5,
    disputa: 0.7, risco_habilidade: 0.2, amostras_mc: 0,
    custo_habilidade: 1.0, custo_mao_menor: 0.35, alvo_habilidades: 2.5, penalidade_excesso: 0.8,
    peso_h01: 1.0, fator_rodada_h01: [0.2, 0.6, 1.0, 1.3],
    peso_h23: 1.0, peso_h45: 1.0, peso_h67: 1.0, peso_h89: 1.0,
    bonus_blefe: 0.4, taxa_blefe: 0.5,
    q_base: 0.12, q_mao: 0.25, q_mesa: 0.12, manter_mao: 0.85,
    otimismo: 1.0, custo_mao_vazia: 2.0,
  },
  // perfis = estilo de jogo
  perfis: {
    disputador: { peso_vaza: 1.6, peso_colecao: 0.85, penalidade_abrir: 0.1, bonus_ultimo: 0.4 },
    colecionador: { peso_vaza: 0.6, peso_colecao: 1.3, bonus_ultimo: 1.0, custo_entregar: 0.6 },
    manipulador: { peso_h67: 1.6, peso_h89: 1.6, bonus_ultimo: 1.4, peso_trunfo_mesa: 1.0, alvo_habilidades: 3.0 },
    oportunista: { memoria: 2, peso_negar: 0.45 },
    calculista: { temperatura: 0.10, memoria: 2, amostras_mc: 24, peso_negar: 0.45 },
  },
  // níveis = quanto o bot "enxerga" do jogo
  niveis: {
    facil: {
      temperatura: 0.35, memoria: 0, peso_futuro: 0.1, custo_entregar: 0.0, peso_negar: 0.0, peso_mao: 0.0,
      curva_valor: 0.8, risco_habilidade: 0.0, bonus_ultimo: 0.0, otimismo: 3.0, x_peso_h67: 0.4, x_peso_h89: 0.4,
      taxa_blefe: 0.0, bonus_blefe: 0.0, amostras_mc: 0, custo_mao_vazia: 0.5,
    },
    normal: {
      temperatura: 0.25, memoria: 1, peso_futuro: 0.3, custo_entregar: 0.15, peso_negar: 0.1, peso_mao: 0.15,
      curva_valor: 1.0, risco_habilidade: 0.1, x_bonus_ultimo: 0.5, otimismo: 2.3, x_peso_h67: 0.7, x_peso_h89: 0.7,
      taxa_blefe: 0.3, amostras_mc: 0, custo_mao_vazia: 1.2,
    },
    dificil: {},   // especialista: usa os valores do padrão e do perfil
  },
};

function paramsBot(perfil, nivel) {
  const p = { ...CONFIG.padrao, ...CONFIG.perfis[perfil] };
  for (const [k, v] of Object.entries(CONFIG.niveis[nivel] || {})) {
    if (k.startsWith('x_')) p[k.slice(2)] = p[k.slice(2)] * v;
    else p[k] = v;
  }
  return p;
}

return { VERSAO, MODOS, CONFIG, paramsBot };
})();
// ===== engine.mjs =====
__M['engine'] = (function () {
// RAFAZAS - motor de regras.
// Opções de regra: { maoInicial: 4, compra: true } (standard)
//                  { maoInicial: 8, compra: false } (developing)
// Quem termina sem cartas na mão joga com as conquistadas + carta da mesa.

const SUITS = ['R', 'B', 'Y'];
const SUIT_NAMES = { R: 'vermelho', B: 'azul', Y: 'amarelo', G: 'incolor' };
const BIT = { R: 1, B: 2, Y: 4, G: 8 };
const MULTI = { 0: 'BY', 1: 'BR', 2: 'YR', 3: 'BR', 4: 'YR', 5: 'BYR', 6: 'BY', 7: 'YR', 8: 'BY', 9: 'BR' };

class RNG {
  constructor(seed) { this.s = (seed >>> 0) || 1; }
  random() {
    let t = (this.s += 0x6D2B79F5) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  randrange(n) { return Math.floor(this.random() * n); }
  choice(a) { return a[this.randrange(a.length)]; }
  shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = this.randrange(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  sample(a, k) { return this.shuffle(a.slice()).slice(0, Math.min(k, a.length)); }
}

class Card {
  constructor(id, n, suits) {
    this.id = id; this.n = n;
    this.suits = suits.split('');
    this.mask = suits ? this.suits.reduce((m, s) => m | BIT[s], 0) : BIT.G;
    this.kind = !suits ? 'incolor' : (suits.length > 1 ? 'multi' : 'mono');
  }
  key() { return `${this.n}_${[...this.suits].sort((a, b) => 'RBY'.indexOf(a) - 'RBY'.indexOf(b)).join('') || 'G'}`; }
  toString() { return this.key(); }
}

const DECK = (() => {
  const d = []; let i = 0;
  for (const s of SUITS) for (let n = 0; n < 10; n++) d.push(new Card(i++, n, s));
  for (let n = 0; n < 10; n++) d.push(new Card(i++, n, MULTI[n]));
  for (let n = 0; n < 10; n++) d.push(new Card(i++, n, ''));
  return d;
})();

const COMBO_LABELS = {
  seq5_naipe: 'Sequência de 5 do mesmo naipe', quina: 'Quina',
  seq4_naipe: 'Sequência de 4 do mesmo naipe', seq5: 'Sequência de 5',
  flush: 'Flush', quadra: 'Quadra', full_house: 'Full House',
  seq4: 'Sequência de 4', seq3_naipe: 'Sequência de 3 do mesmo naipe',
  trinca: 'Trinca', dois_pares: 'Dois pares', seq3: 'Sequência de 3',
  par: 'Par', maior_carta: 'Maior carta',
};
const DEFAULT_ORDER = Object.keys(COMBO_LABELS);
const RUNS = {};
for (const L of [3, 4, 5]) {
  RUNS[L] = [];
  for (let a = 0; a <= 10 - L; a++) { let m = 0; for (let k = a; k < a + L; k++) m |= 1 << k; RUNS[L].push(m); }
}

function handCategories(cards) {
  const cnt = new Array(10).fill(0); let nm = 0; const sm = [0, 0, 0, 0], sc = [0, 0, 0, 0];
  for (const c of cards) {
    cnt[c.n]++; nm |= 1 << c.n;
    for (let i = 0; i < 4; i++) if ((c.mask >> i) & 1) { sm[i] |= 1 << c.n; sc[i]++; }
  }
  const m = cnt.slice().sort((a, b) => b - a);
  const cats = new Set(['maior_carta']);
  const hasRun = (mask, L) => RUNS[L].some(r => (r & mask) === r);
  for (const [L, name] of [[3, 'seq3'], [4, 'seq4'], [5, 'seq5']]) {
    if (hasRun(nm, L)) cats.add(name);
    if (sm.some(x => hasRun(x, L))) cats.add(name + '_naipe');
  }
  if (Math.max(...sc) >= 5) cats.add('flush');
  if (m[0] >= 5) cats.add('quina');
  if (m[0] >= 4) cats.add('quadra');
  if (m[0] >= 3 && m[1] >= 2) cats.add('full_house');
  if (m[0] >= 3) cats.add('trinca');
  if (m[0] >= 2 && m[1] >= 2) cats.add('dois_pares');
  if (m[0] >= 2) cats.add('par');
  return cats;
}

function* combinations(arr, k, start = 0, cur = []) {
  if (cur.length === k) { yield cur.slice(); return; }
  for (let i = start; i < arr.length; i++) { cur.push(arr[i]); yield* combinations(arr, k, i + 1, cur); cur.pop(); }
}

function cmpKey(a, b) {
  if (a[0] !== b[0]) return a[0] - b[0];
  for (let i = 0; i < Math.max(a[1].length, b[1].length); i++) {
    const x = a[1][i] ?? -1, y = b[1][i] ?? -1;
    if (x !== y) return x - y;
  }
  return 0;
}

function cmpArr(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

class Scorer {
  constructor(order) {
    this.order = (order || DEFAULT_ORDER).filter(c => c !== 'maior_carta');
    const inv = this.order.filter(c => !(c in COMBO_LABELS));
    if (inv.length) throw new Error('Combinação desconhecida em ordem_combinacoes: ' + inv);
    if (new Set(this.order).size !== this.order.length) throw new Error('Há combinações repetidas');
    this.idx = Object.fromEntries(this.order.map((c, i) => [c, i]));
    this.K = this.order.length;
  }
  rank5(cards5) {
    const tb = cards5.map(c => c.n).sort((a, b) => b - a);
    const val = [...handCategories(cards5)].filter(c => c in this.idx).map(c => this.idx[c]);
    if (!val.length) return [[0, tb], 'maior_carta'];
    const i = Math.min(...val);
    return [[this.K - i, tb], this.order[i]];
  }
  best(cards) {
    if (cards.length < 5) return [[0, cards.map(c => c.n).sort((a, b) => b - a)], 'maior_carta', cards.slice()];
    let best = null;
    for (const comb of combinations(cards, 5)) {
      const [key, cat] = this.rank5(comb);
      if (!best || cmpKey(key, best[0]) > 0) best = [key, cat, comb];
    }
    return best;
  }
  botValues(curve) {
    const V = Object.fromEntries(Object.keys(COMBO_LABELS).map(c => [c, 0]));
    this.order.forEach((c, i) => { V[c] = 10 * ((this.K - i) / this.K) ** curve; });
    return V;
  }
}

class RuleError extends Error {}
const rm = (arr, x) => { const i = arr.indexOf(x); if (i < 0) throw new RuleError('carta ausente'); arr.splice(i, 1); };

class Game {
  constructor(players, scorer, rng, regras = {}) {
    this.N = players.length;
    if (this.N < 2 || this.N > 5) throw new Error('RAFAZAS aceita de 2 a 5 jogadores');
    this.maoInicial = regras.maoInicial ?? 4;
    this.compra = regras.compra ?? true;
    this.bots = players; this.rng = rng; this.scorer = scorer;
    this.deck = rng.shuffle(DECK.slice());
    this.order = rng.shuffle(SUITS.slice());
    this.hands = Array.from({ length: this.N }, () => Array.from({ length: this.maoInicial }, () => this.deck.pop()));
    this.conq = Array.from({ length: this.N }, () => []);
    this.discard = []; this.table = null; this.round = 0;
    this.played = new Map(); this.placed = []; this.curPile = [];
    this.piles = [[], [], [], []]; this.lead = 0;
    this.tricksWon = new Array(this.N).fill(0);
    this.abilitiesUsed = new Array(this.N).fill(0);
    this.lastInDraft = [null, null, null, null];
    this.trickWinners = [null, null, null, null];
    this.abilityLog = [];
    players.forEach((p, i) => p.setup(this, i));
    this._applyTable(this.deck.pop());
    for (const b of this.bots) b.onEvent('table_set', { card: this.table, inicial: true });
    this.piles = [[this.deck.pop()], [this.deck.pop()], [this.deck.pop()], [this.deck.pop()]];
    this.first = rng.randrange(this.N);
    this.lead = this.first;
  }

  async emit(kind, data = {}) { for (const b of this.bots) await b.onEvent(kind, data); }

  _applyTable(card) {
    this.table = card;
    if (card.suits.length) {
      const weakest = card.suits.reduce((a, b) => (this.order.indexOf(b) > this.order.indexOf(a) ? b : a));
      this.order.splice(this.order.indexOf(weakest), 1);
      this.order.unshift(weakest);
    }
  }
  async setTable(card) { this._applyTable(card); await this.emit('table_set', { card }); }

  trickSuits(card, table = this.table) {
    if (card.suits.length) return card.suits;
    return table ? table.suits : [];
  }
  tkey(card, order = this.order, table = this.table) {
    const ss = this.trickSuits(card, table);
    const r = ss.length ? Math.min(...ss.map(s => order.indexOf(s))) : 3;
    return [-r, card.n, card.suits.length];
  }
  weakestIndex(card) {
    const ss = this.trickSuits(card);
    return ss.length ? Math.max(...ss.map(s => this.order.indexOf(s))) : 3;
  }
  currentWinner(order = this.order, table = this.table) {
    let best = null, bk = null;
    for (const [s, c] of this.played) {
      const k = this.tkey(c, order, table);
      if (!bk || cmpArr(k, bk) > 0) { best = s; bk = k; }
    }
    return best;
  }

  async play() {
    const N = this.N;
    await this.emit('setup_done');
    for (let r = 0; r < 4; r++) {
      this.round = r; this.curPile = this.piles[r];
      this.played = new Map(); this.placed = [];
      await this.emit('pile_revealed', { round: r, cards: this.curPile.slice() });
      const seats = Array.from({ length: N }, (_, k) => (this.lead + k) % N);
      const abil = new Map();
      for (let pos = 0; pos < N; pos++) {
        const s = seats[pos]; const hand = this.hands[s];
        await this.emit('turn_start', { seat: s, pos });
        const [a, c] = await this.bots[s].chooseTurn();
        if (!hand.includes(c)) throw new RuleError('carta da vaza não está na mão');
        if (a) {
          if (!hand.includes(a) || a === c || hand.length < 2) throw new RuleError('habilidade inválida');
          rm(hand, a); abil.set(s, a); this.placed.push(s); this.abilitiesUsed[s]++;
          await this.emit('ability_placed', { seat: s });
        }
        rm(hand, c); this.played.set(s, c);
        await this.emit('card_played', { seat: s, card: c });
      }
      const resOrder = [...abil.entries()].sort((x, y) =>
        (x[1].n - y[1].n) || (this.weakestIndex(y[1]) - this.weakestIndex(x[1])) || (seats.indexOf(x[0]) - seats.indexOf(y[0])));
      for (const [s, a] of resOrder) await this.resolve(s, a);
      const w = this.currentWinner();
      this.tricksWon[w]++; this.trickWinners[r] = w;
      for (const [s, a] of abil) this.abilityLog.push({ round: r, seat: s, n: a.n });
      await this.emit('trick_won', { seat: w, round: r });
      await this.draft(w, r);
      if (this.compra) for (let s = 0; s < N; s++) if (this.deck.length) this.hands[s].push(this.deck.pop());
      await this.emit('refill', { round: r, compra: this.compra });
      this.lead = w;
    }
    return this.finish();
  }

  async resolve(s, a) {
    const bot = this.bots[s]; const hand = this.hands[s];
    await this.emit('ability_revealed', { seat: s, card: a });
    const k = a.n;
    if (k <= 1) {
      const ch = (this.conq[s].length && hand.length) ? await bot.ability01(a) : null;
      if (ch) {
        const [x, h] = ch;
        if (!this.conq[s].includes(x) || !hand.includes(h)) throw new RuleError('troca 0/1 inválida');
        rm(this.conq[s], x); rm(hand, h); this.conq[s].push(h); hand.push(x);
      }
      this.discard.push(a);
      await this.emit('ability_discarded', { card: a });
      await this.emit('conq_swap', { seat: s, swapped: !!ch, semConquistadas: !this.conq[s].length });
    } else if (k <= 3) {
      const drawn = [];
      for (let i = 0; i < 2 && this.deck.length; i++) drawn.push(this.deck.pop());
      hand.push(...drawn);
      const ret = await bot.ability23Return(drawn.length, drawn);
      if (ret.length !== drawn.length || ret.some(x => !hand.includes(x)) || new Set(ret).size !== ret.length)
        throw new RuleError('devolução 2/3 inválida');
      for (const x of ret) { rm(hand, x); this.deck.unshift(x); }
      this.discard.push(a);
      await this.emit('ability_discarded', { card: a });
      await this.emit('draw_return', { seat: s, n: drawn.length });
    } else if (k <= 5) {
      const ch = (this.curPile.length && hand.length) ? await bot.ability45(a) : null;
      if (ch) {
        const [p, h] = ch;
        if (!this.curPile.includes(p) || !hand.includes(h)) throw new RuleError('troca 4/5 inválida');
        rm(this.curPile, p); this.curPile.push(h); rm(hand, h); hand.push(p);
        await this.emit('pile_swap', { seat: s, took: p, gave: h });
      } else await this.emit('pile_noswap', { seat: s });
      this.discard.push(a);
      await this.emit('ability_discarded', { card: a });
    } else if (k <= 7) {
      const suits = a.suits.length ? a.suits : (this.table ? this.table.suits : []);
      if (suits.length) {
        const [su, d] = await bot.ability67(a, suits);
        if (!suits.includes(su) || !['forte', 'fraco'].includes(d)) throw new RuleError('movimento 6/7 inválido');
        this.order.splice(this.order.indexOf(su), 1);
        if (d === 'forte') this.order.unshift(su); else this.order.push(su);
        await this.emit('order_changed', { order: this.order.slice(), seat: s, suit: su, direcao: d });
      } else await this.emit('order_unchanged', { seat: s });
      this.discard.push(a);
      await this.emit('ability_discarded', { card: a });
    } else {
      const old = this.table;
      this.discard.push(old);
      await this.emit('table_discarded', { card: old });
      await this.setTable(a);
    }
  }

  async draft(w, r) {
    const N = this.N;
    let pool = [...this.played.values(), this.table, ...this.curPile];
    const seats = Array.from({ length: N }, (_, k) => (w + k) % N);
    const nextpile = r < 3 ? this.piles[r + 1] : null;
    await this.emit('draft_start', { round: r, pool: pool.slice(), seats: seats.slice() });
    for (let idx = 0; idx < N; idx++) {
      const s = seats[idx]; const bot = this.bots[s];
      if (idx === 0) {
        await this.emit('draft_turn', { seat: s, idx, acao: 'separar' });
        const send = await bot.draftSend(pool.slice());
        if (!pool.includes(send)) throw new RuleError('carta enviada inválida');
        rm(pool, send);
        if (nextpile) nextpile.push(send);
        await this.emit('draft_sent', { seat: s, round: r });
      }
      await this.emit('draft_turn', { seat: s, idx, acao: idx === N - 1 ? 'ultimo' : 'conquistar' });
      if (idx === N - 1) {
        const [pick, tab] = await bot.draftLast(pool.slice());
        if (!pool.includes(pick) || !pool.includes(tab) || pick === tab) throw new RuleError('escolha do último inválida');
        rm(pool, pick); rm(pool, tab);
        this.conq[s].push(pick); this.lastInDraft[r] = s;
        if (nextpile) nextpile.push(...pool);
        const sobras = pool.length; pool = [];
        await this.emit('draft_picked', { seat: s, ultimo: true });
        await this.setTable(tab);
        await this.emit('draft_done', { round: r, table: tab, sobras });
      } else {
        const pick = await bot.draftPick(pool.slice(), idx);
        if (!pool.includes(pick)) throw new RuleError('carta conquistada inválida');
        rm(pool, pick); this.conq[s].push(pick);
        await this.emit('draft_picked', { seat: s, ultimo: false });
      }
    }
  }

  async finish() {
    const N = this.N;
    const semCarta = [];
    for (let s = 0; s < N; s++) {
      if (!this.hands[s].length) { semCarta.push(s); continue; }   // joga com as conquistadas + mesa
      const h = await this.bots[s].chooseFinal();
      rm(this.hands[s], h); this.conq[s].push(h);
    }
    const results = [];
    for (let s = 0; s < N; s++) {
      const [key, cat, cards5] = this.scorer.best([...this.conq[s], this.table]);
      results.push({ key, cat, cards5 });
    }
    let top = results[0].key;
    for (const r of results) if (cmpKey(r.key, top) > 0) top = r.key;
    const winners = results.map((r, s) => (cmpKey(r.key, top) === 0 ? s : -1)).filter(s => s >= 0);
    const out = {
      results, winners, semCarta, tricksWon: this.tricksWon.slice(), abilitiesUsed: this.abilitiesUsed.slice(),
      conq: this.conq.map(c => c.slice()), table: this.table, first: this.first,
      lastInDraft: this.lastInDraft.slice(), trickWinners: this.trickWinners.slice(), abilityLog: this.abilityLog.slice(),
    };
    await this.emit('game_end', { out });
    return out;
  }
}

return { SUITS, SUIT_NAMES, RNG, Card, DECK, COMBO_LABELS, DEFAULT_ORDER, RUNS, handCategories, cmpKey, cmpArr, Scorer, RuleError, Game };
})();
// ===== bots.mjs =====
__M['bots'] = (function () {
// RAFAZAS - bots (versão 3): pontuação + aleatoriedade (softmax).
// Novidades: parâmetro 'otimismo' (superestima a chance de completar combinações)
// e 'custo_mao_vazia' (modo sem compra: usar habilidade que esvazia a mão na última rodada).
const { DECK, RUNS, cmpArr, cmpKey } = __M['engine'];

const BITS = Array.from({ length: 1024 }, (_, m) => { const r = []; for (let n = 0; n < 10; n++) if ((m >> n) & 1) r.push(n); return r; });
const POP = Array.from({ length: 1024 }, (_, m) => BITS[m].length);
const ALL_RUNS = [];
for (const L of [3, 4, 5]) for (const r of RUNS[L]) ALL_RUNS.push([L, r]);
const RUN_CAT = { 3: 'seq3', 4: 'seq4', 5: 'seq5' };
const DEFAULTS = { escala_descarte_r4: 3.0, limiar_habilidade: 0.05, otimismo: 1.0, custo_mao_vazia: 2.0 };

function strength(c) {
  let s = (c.n + 1) / 10;
  if (c.kind === 'multi') s += 0.15 * (c.suits.length - 1);
  else if (c.kind === 'incolor') s += 0.1;
  return s;
}
function goodness(c) {
  let g = 0.3 * (1 - Math.abs(c.n - 4.5) / 4.5);
  if (c.kind === 'multi') g += c.suits.length === 2 ? 0.4 : 0.6;
  else if (c.kind === 'incolor') g += 0.05;
  return g;
}
const without = (arr, x) => arr.filter(y => y !== x);
const ckey = cards => cards.map(c => c.id).sort((a, b) => a - b).join(',');

class Bot {
  constructor(profile, params, scorer, rng) {
    this.profile = profile;
    this.p = { ...DEFAULTS, ...params };
    const ot = this.p.otimismo;
    if (ot !== 1) {                         // bot otimista: acha que vai completar combinações com mais facilidade
      this.p.q_base = 1 - (1 - this.p.q_base) ** ot;
      this.p.q_mao = Math.min(0.9, this.p.q_mao * ot);
      this.p.q_mesa = Math.min(0.9, this.p.q_mesa * ot);
    }
    this.sc = scorer; this.rng = rng;
    this.V = scorer.botValues(this.p.curva_valor);
  }

  setup(g, seat) {
    this.g = g; this.me = seat;
    this.others = []; for (let s = 0; s < g.N; s++) if (s !== seat) this.others.push(s);
    this.dead = new Set(); this.gone = new Set(); this.takenOthers = new Set();
    this.knownHand = new Map(this.others.map(s => [s, new Set()]));
    this.kn = new Map(this.others.map(s => [s, new Map()]));
    this.ctx = null; this.cache = new Map();
  }

  onEvent(kind, d) {
    if (kind === 'pile_revealed') {
      d.cards.forEach(c => this.dead.add(c));
      if (this.ctx && this.ctx.round === d.round - 1) this._resolveCtx(new Set(d.cards));
    } else if (kind === 'table_set') this.dead.add(d.card);
    else if (kind === 'card_played') {
      this.dead.add(d.card);
      if (d.seat !== this.me) this.knownHand.get(d.seat).delete(d.card);
    } else if (kind === 'ability_revealed') this.dead.add(d.card);
    else if (kind === 'ability_discarded' || kind === 'table_discarded') this.gone.add(d.card);
    else if (kind === 'pile_swap') {
      if (d.seat !== this.me) { this.dead.delete(d.took); this.knownHand.get(d.seat).add(d.took); }
      this.dead.add(d.gave);
    } else if (kind === 'conq_swap') {
      if (d.seat !== this.me && d.swapped) { const m = this.kn.get(d.seat); for (const [c, v] of m) m.set(c, v * 0.8); }
    } else if (kind === 'draft_start') {
      d.pool.forEach(c => this.dead.add(c));
      this.ctx = { round: d.round, pool: new Set(d.pool), seats: d.seats, pos: d.seats.indexOf(this.me) };
    } else if (kind === 'draft_done') {
      if (this.ctx) { this.ctx.table = d.table; if (d.round === 3) this._resolveCtx(null); }
    }
  }

  _resolveCtx(revealed) {
    const ctx = this.ctx, mem = this.p.memoria;
    this.ctx = null;
    if (mem <= 0 || !ctx.mine || !ctx.table) return;
    const { seats, pos, pool: P, mine, table } = ctx;
    const minus = (A, ...rem) => { const r = new Set(A); for (const B of rem) for (const x of B) r.delete(x); return r; };
    const groups = [];
    if (revealed) {
      const taken = minus(P, revealed, [table, mine]);
      taken.forEach(c => this.takenOthers.add(c));
      if (pos === 0) groups.push([seats.slice(1), taken]);
      else {
        const pb = minus(minus(P, ctx.seen), revealed);
        groups.push([seats.slice(0, pos), pb]);
        groups.push([seats.slice(pos + 1), minus(taken, pb)]);
      }
    } else if (pos === 0) groups.push([seats.slice(1), minus(P, [ctx.sent, mine, table])]);
    else {
      groups.push([seats.slice(0, pos), minus(P, ctx.seen)]);
      groups.push([seats.slice(pos + 1), minus(ctx.seen, [mine, table])]);
    }
    for (const [players, cards0] of groups) {
      const cards = [...cards0].filter(c => c);
      if (!players.length || !cards.length) continue;
      if (mem === 1 && !(players.length === 1 && cards.length === 1)) continue;
      const pr = 1 / cards.length;
      for (const s of players) { const m = this.kn.get(s); for (const c of cards) m.set(c, Math.max(m.get(c) || 0, pr)); }
    }
  }

  refresh() {
    const g = this.g, me = this.me;
    const mine = new Set([...g.hands[me], ...g.conq[me]]);
    const excl = new Set([...mine, ...this.gone]);
    if (this.p.memoria >= 1) this.takenOthers.forEach(c => excl.add(c));
    const avNum = new Array(10).fill(0), avSn = [0, 1, 2, 3].map(() => new Array(10).fill(0)), avS = [0, 0, 0, 0];
    for (const c of DECK) {
      if (excl.has(c)) continue;
      avNum[c.n]++;
      for (let i = 0; i < 4; i++) if ((c.mask >> i) & 1) { avSn[i][c.n]++; avS[i]++; }
    }
    this.setAvail(avNum, avSn, avS);
    const pool = DECK.filter(c => !mine.has(c) && !this.dead.has(c));
    for (const s of this.others) for (const x of this.knownHand.get(s)) if (!pool.includes(x)) pool.push(x);
    this.oppPool = pool;
  }

  setAvail(avNum, avSn, avS) {
    const qb = this.p.q_base;
    this.qNum = avNum.map(a => 1 - (1 - qb) ** a);
    this.qSn = avSn.map(row => row.map(a => 1 - (1 - qb) ** a));
    this.avNum = avNum; this.avS = avS;
    this.cache = new Map();
  }

  _alloc(qs, cover, picks) {
    if (!qs.length) return 1;
    qs = qs.slice().sort((a, b) => b - a);
    let P = 1;
    if (cover) { P *= this.p.manter_mao; qs = qs.slice(0, -1); }
    const draft = qs.slice(0, picks), over = qs.slice(picks);
    for (const q of draft) P *= q;
    const slots = cover ? [this.p.q_mesa] : [this.p.q_mao, this.p.q_mesa];
    if (over.length > slots.length) return 0;
    over.forEach((q, i) => { P *= q * slots[i]; });
    return P;
  }

  pot(conq, hand, picks) {
    const key = ckey(conq) + '|' + ckey(hand) + '|' + picks;
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    const V = this.V;
    const cnt = new Array(10).fill(0); let nm = 0; const sm = [0, 0, 0, 0], sc = [0, 0, 0, 0];
    for (const c of conq) { cnt[c.n]++; nm |= 1 << c.n; for (let i = 0; i < 4; i++) if ((c.mask >> i) & 1) { sm[i] |= 1 << c.n; sc[i]++; } }
    const hcnt = new Array(10).fill(0); let hn = 0; const hs = [0, 0, 0, 0], hsc = [0, 0, 0, 0];
    for (const c of hand) { hcnt[c.n]++; hn |= 1 << c.n; for (let i = 0; i < 4; i++) if ((c.mask >> i) & 1) { hs[i] |= 1 << c.n; hsc[i]++; } }
    const lim = picks + 2;
    let b1 = 0, b2 = 0;
    const push = v => { if (v > b1) { b2 = b1; b1 = v; } else if (v > b2) b2 = v; };
    for (const [L, rmask] of ALL_RUNS) {
      const cat = RUN_CAT[L];
      let miss = rmask & ~nm;
      if (V[cat] && POP[miss] <= lim) push(V[cat] * this._alloc(BITS[miss].map(n => this.qNum[n]), !!(miss & hn), picks));
      const vs = V[cat + '_naipe'];
      if (!vs) continue;
      for (let i = 0; i < 4; i++) {
        miss = rmask & ~sm[i];
        if (POP[miss] <= lim) { const q = this.qSn[i]; push(vs * this._alloc(BITS[miss].map(n => q[n]), !!(miss & hs[i]), picks)); }
      }
    }
    const qb = this.p.q_base;
    for (let i = 0; i < 4; i++) {
      const need = 5 - sc[i];
      if (need <= 0) push(V.flush);
      else if (need <= lim) {
        const qs = []; for (let j = 0; j < need; j++) qs.push(1 - (1 - qb) ** Math.max(0, this.avS[i] - j));
        push(V.flush * this._alloc(qs, hsc[i] > 0, picks));
      }
    }
    const cand = []; for (let x = 0; x < 10; x++) if (cnt[x] || hcnt[x]) cand.push(x);
    const kinds = [[2, 'par'], [3, 'trinca'], [4, 'quadra'], [5, 'quina']];
    const qk = {};
    for (const x of cand) {
      qk[x] = []; for (let j = 0; j < 5; j++) qk[x].push(1 - (1 - qb) ** Math.max(0, this.avNum[x] - j));
      for (const [k, cat] of kinds) {
        const need = k - cnt[x];
        if (need <= 0) push(V[cat]);
        else if (need <= lim) push(V[cat] * this._alloc(qk[x].slice(0, need), hcnt[x] > 0, picks));
      }
    }
    for (const a of cand) for (const b of cand) {
      if (a === b) continue;
      let na = Math.max(0, 3 - cnt[a]), nb = Math.max(0, 2 - cnt[b]);
      if (na + nb <= lim) push(V.full_house * this._alloc([...qk[a].slice(0, na), ...qk[b].slice(0, nb)], hcnt[a] > 0 || hcnt[b] > 0, picks));
      if (a < b) {
        na = Math.max(0, 2 - cnt[a]); nb = Math.max(0, 2 - cnt[b]);
        if (na + nb <= lim) push(V.dois_pares * this._alloc([...qk[a].slice(0, na), ...qk[b].slice(0, nb)], hcnt[a] > 0 || hcnt[b] > 0, picks));
      }
    }
    push(V.maior_carta);
    const hi = conq.reduce((s, c) => s + c.n, 0) / 45;
    const v = b1 + 0.25 * b2 + 0.3 * hi;
    this.cache.set(key, v);
    return v;
  }

  pickval(c, hand = this.g.hands[this.me]) { return this.pot([...this.g.conq[this.me], c], hand, 3 - this.g.round); }

  hq(hand) {
    const g = this.g, p = this.p;
    const col = p.peso_colecao * p.peso_mao * this.pot(g.conq[this.me], hand, 4 - g.round);
    const st = hand.map(strength).sort((a, b) => b - a).slice(0, 3);
    const suits = new Set(); hand.forEach(c => c.suits.forEach(s => suits.add(s)));
    return col + p.peso_futuro * st.reduce((a, b) => a + b, 0) + 0.3 * suits.size / 3;
  }

  exactValue(cards) {
    const [key, cat] = this.sc.best(cards);
    const nums = key[1];
    return this.V[cat] + 0.05 * (nums.length ? nums[0] : 0) / 9 + 0.01 * nums.reduce((a, b) => a + b, 0) / 45;
  }

  tkey(card, order, table) {
    const ss = card.suits.length ? card.suits : (table ? table.suits : []);
    const r = ss.length ? Math.min(...ss.map(s => order.indexOf(s))) : 3;
    return [-r, card.n, card.suits.length];
  }

  trickDist(c, order, table, played, later, nHidden) {
    const g = this.g, p = this.p;
    const allp = new Map(played); allp.set(this.me, c);
    let lead = null, k = null;
    for (const [s, x] of allp) { const kk = this.tkey(x, order, table); if (!k || cmpArr(kk, k) > 0) { lead = s; k = kk; } }
    let dist = new Array(g.N).fill(0);
    if (later.length && p.amostras_mc > 0) dist = this._distMc(lead, k, order, table, later);
    else {
      dist[lead] = 1;
      const pool = this.oppPool;
      if (later.length && pool.length) {
        let b = pool.filter(x => cmpArr(this.tkey(x, order, table), k) > 0).length / pool.length;
        for (const s of later) {
          const h = g.hands[s].length;
          const q = p.disputa * (1 - (1 - b) ** h);
          const tot = dist.reduce((a, v) => a + v, 0);
          for (let t = 0; t < dist.length; t++) dist[t] *= (1 - q);
          dist[s] += q * tot;
          b *= 0.6;
        }
      }
    }
    const flip = 1 - (1 - p.risco_habilidade) ** (nHidden + 0.35 * later.length);
    if (flip > 0 && g.N > 1) {
      const moved = dist.map(v => v * flip);
      const tot = moved.reduce((a, v) => a + v, 0);
      dist = dist.map((v, s) => v - moved[s] + tot / g.N);
    }
    return dist;
  }

  _distMc(lead, k, order, table, later) {
    const g = this.g, rng = this.rng, pool = this.oppPool, S = this.p.amostras_mc;
    const sizes = later.map(s => g.hands[s].length);
    const need = sizes.reduce((a, b) => a + b, 0);
    const cnt = new Array(g.N).fill(0);
    for (let it = 0; it < S; it++) {
      const sample = rng.sample(pool, Math.min(pool.length, need));
      let i = 0, best = k, who = lead;
      later.forEach((s, j) => {
        const hand = [...sample.slice(i, i + sizes[j]), ...this.knownHand.get(s)]; i += sizes[j];
        const beat = hand.map(x => this.tkey(x, order, table)).filter(kk => cmpArr(kk, best) > 0);
        if (beat.length && rng.random() < this.p.disputa) {
          best = beat.reduce((a, b) => (cmpArr(b, a) < 0 ? b : a)); who = s;
        }
      });
      cnt[who]++;
    }
    return cnt.map(v => v / S);
  }

  draftValues(poolCards) {
    const g = this.g, p = this.p;
    const vals = poolCards.map(x => this.pickval(x)).sort((a, b) => b - a);
    const L = vals.length;
    const pen = g.round < 3 ? p.penalidade_abrir : 0;
    const ev = {};
    for (let i = 1; i < g.N; i++) {
      const pess = vals[Math.min(i + 1, L - 1)], mid = vals[Math.min(Math.floor((i + 1) / 2), L - 1)];
      ev[i] = 0.5 * pess + 0.5 * mid;
    }
    const evs = Object.values(ev);
    const base = evs.length ? evs.reduce((a, b) => a + b, 0) / evs.length : vals[0];
    return [vals[0] - pen, ev, base];
  }

  outcomeValue(winner, dv) {
    const g = this.g, p = this.p; const [vWin, ev, base] = dv;
    if (winner === this.me) return p.peso_colecao * base + p.peso_vaza * (vWin - base);
    const i = ((this.me - winner) % g.N + g.N) % g.N;
    let v = ev[i];
    if (i === g.N - 1) v += this.lastValue();
    return p.peso_colecao * v;
  }

  lastValue() { return this.p.bonus_ultimo * (this.g.round === 3 ? 1.5 : 1.0); }

  evalTrick(c, order, table, poolBase, played, later, nHidden, handAfter) {
    const g = this.g, p = this.p, r = g.round;
    const dist = this.trickDist(c, order, table, played, later, nHidden);
    const dv = this.draftValues([...poolBase, c]);
    let ev = 0;
    dist.forEach((pr, s) => { if (pr > 0) ev += pr * this.outcomeValue(s, dv); });
    const pw = dist[this.me];
    const handTerm = p.peso_colecao * p.peso_mao * this.pot(g.conq[this.me], handAfter, 4 - r);
    let score = ev + handTerm - p.peso_futuro * strength(c) * (3 - r) / 3 - p.custo_entregar * goodness(c) * (1 - pw);
    // modo sem compra: terminar a última rodada sem cartas custa a carta final
    if (!g.compra && r === 3 && handAfter.length === 0) score -= p.custo_mao_vazia;
    return [score, pw];
  }

  bestSwap01(hand) {
    const g = this.g, conq = g.conq[this.me], r = g.round;
    if (!conq.length || !hand.length) return [0, null];
    const base = this.pot(conq, hand, 4 - r);
    let best = 0, ch = null;
    for (const x of conq) for (const h of hand) {
      const v = this.pot([...without(conq, x), h], [...without(hand, h), x], 4 - r) - base;
      if (v > best) { best = v; ch = [x, h]; }
    }
    return [best, ch];
  }

  bestSwap45(hand, pile, pw) {
    if (!pile.length || !hand.length) return [0, null];
    const base = this.hq(hand);
    let best = 0, ch = null;
    for (const x of pile) for (const h of hand) {
      const v = this.hq([...without(hand, h), x]) - base + 0.3 * pw * (this.pickval(h) - this.pickval(x));
      if (v > best) { best = v; ch = [x, h]; }
    }
    return [best, ch];
  }

  gain23(hand) {
    const pool = this.oppPool.filter(x => !hand.includes(x));
    if (pool.length < 2) return 0;
    const base = this.hq(hand);
    let tot = 0;
    for (let it = 0; it < 3; it++) {
      const h2 = [...hand, ...this.rng.sample(pool, 2)];
      for (let j = 0; j < 2; j++) {
        let bx = null, bv = -Infinity;
        for (const x of h2) { const v = this.hq(without(h2, x)); if (v > bv) { bv = v; bx = x; } }
        h2.splice(h2.indexOf(bx), 1);
      }
      tot += this.hq(h2) - base;
    }
    return tot / 3;
  }

  abilityGain(a, handRes, pw) {
    const p = this.p, r = this.g.round;
    if (a.n <= 1) return p.peso_h01 * p.fator_rodada_h01[r] * this.bestSwap01(handRes)[0];
    if (a.n <= 3) return p.peso_h23 * this.gain23(handRes);
    if (a.n <= 5) return p.peso_h45 * this.bestSwap45(handRes, this.g.curPile, pw)[0];
    return 0;
  }

  abilityCost(a) {
    const g = this.g, p = this.p, r = g.round;
    const used = g.abilitiesUsed[this.me];
    return p.custo_habilidade * p.peso_futuro * strength(a) * (3 - r) / 3
      + p.custo_mao_menor * (3 - r) / 3
      + p.penalidade_excesso * Math.max(0, used + 1 - p.alvo_habilidades);
  }

  chooseTurn() {
    const g = this.g, p = this.p, me = this.me;
    this.refresh();
    const hand = g.hands[me].slice();
    const order = g.order.slice(), table = g.table;
    const played = new Map(g.played);
    const seats = Array.from({ length: g.N }, (_, k) => (g.lead + k) % g.N);
    const pos = seats.indexOf(me);
    const later = seats.slice(pos + 1);
    const nHidden = g.placed.length;
    const pile = g.curPile.slice();
    const poolBase = [...played.values(), table, ...pile];
    const opts = [], scores = [];
    for (const c of hand) {
      const [s] = this.evalTrick(c, order, table, poolBase, played, later, nHidden, without(hand, c));
      opts.push([null, c]); scores.push(s);
    }
    if (hand.length >= 2) {
      const bluff = this.rng.random() < p.taxa_blefe && (pos === 0 || (g.N > 2 && played.has((me + 1) % g.N)));
      for (const a of hand) {
        const hw = without(hand, a);
        const cost = this.abilityCost(a);
        for (const c of hw) {
          const ha = without(hw, c);
          const [s0, pw0] = this.evalTrick(c, order, table, poolBase, played, later, nHidden, ha);
          let s = s0, gain;
          if (a.n === 6 || a.n === 7) {
            const suits = a.suits.length ? a.suits : (table ? table.suits : []);
            let best = s0;
            for (const su of suits) for (const d of ['forte', 'fraco']) {
              const o2 = order.filter(x => x !== su);
              if (d === 'forte') o2.unshift(su); else o2.push(su);
              best = Math.max(best, this.evalTrick(c, o2, table, poolBase, played, later, nHidden, ha)[0]);
            }
            s = s0 + p.peso_h67 * (best - s0); gain = p.peso_h67 * (best - s0);
          } else if (a.n === 8 || a.n === 9) {
            const o2 = order.slice();
            if (a.suits.length) {
              const wk = a.suits.reduce((x, y) => (o2.indexOf(y) > o2.indexOf(x) ? y : x));
              o2.splice(o2.indexOf(wk), 1); o2.unshift(wk);
            }
            const pb2 = [...played.values(), a, ...pile];
            const e = this.evalTrick(c, o2, a, pb2, played, later, nHidden, ha)[0];
            s = s0 + p.peso_h89 * (e - s0); gain = p.peso_h89 * (e - s0);
          } else {
            gain = this.abilityGain(a, ha, pw0); s += gain;
          }
          const isBluff = bluff && a.n <= 3;
          if (gain <= p.limiar_habilidade && !isBluff) continue;
          s -= cost;
          if (isBluff) s += p.bonus_blefe;
          opts.push([a, c]); scores.push(s);
        }
      }
    }
    return this.choose(opts, scores);
  }

  ability01() { this.refresh(); return this.bestSwap01(this.g.hands[this.me])[1]; }

  ability23Return(k) {
    this.refresh();
    const hand = this.g.hands[this.me].slice(), ret = [];
    for (let j = 0; j < k; j++) {
      let bx = null, bv = -Infinity;
      for (const x of hand) { const v = this.hq(without(hand, x)); if (v > bv) { bv = v; bx = x; } }
      hand.splice(hand.indexOf(bx), 1); ret.push(bx);
    }
    return ret;
  }

  ability45() {
    const g = this.g; this.refresh();
    const pw = g.currentWinner() === this.me ? 1 : 0.3;
    return this.bestSwap45(g.hands[this.me], g.curPile, pw)[1];
  }

  ability67(a, suits) {
    const g = this.g; this.refresh();
    const dv = this.draftValues([...g.played.values(), g.table, ...g.curPile]);
    const opts = [], scores = [];
    for (const su of suits) for (const d of ['forte', 'fraco']) {
      const o2 = g.order.filter(x => x !== su);
      if (d === 'forte') o2.unshift(su); else o2.push(su);
      opts.push([su, d]); scores.push(this.outcomeValue(g.currentWinner(o2), dv));
    }
    return this.choose(opts, scores, this.p.temperatura * 0.5);
  }

  threat(c, players, minPr = 0.5) {
    if (this.p.memoria <= 0 || !players.length) return 0.5 * goodness(c);
    const picks = Math.max(0, 3 - this.g.round);
    let best = 0;
    for (const s of players) {
      const known = [...this.kn.get(s)].filter(([, pr]) => pr >= minPr).map(([x]) => x);
      best = Math.max(best, this.pot([...known, c], [], picks) - this.pot(known, [], picks));
    }
    return best + 0.2 * goodness(c);
  }

  threatFinal(c) {
    let best = 0;
    for (const s of this.others) {
      const known = [...this.kn.get(s)].filter(([, pr]) => pr >= 0.3).map(([x]) => x);
      const v = this.p.memoria > 0 ? this.pot([...known, c], [], 0) - this.pot(known, [], 0) : 0;
      best = Math.max(best, v);
    }
    return best + 0.6 * goodness(c) + 0.04 * c.n;
  }

  ctxSeen(pool) { if (this.ctx && !this.ctx.seen) this.ctx.seen = new Set(pool); }

  draftSend(pool) {
    const g = this.g, p = this.p;
    this.refresh(); this.ctxSeen(pool);
    let intended = null, iv = -Infinity;
    for (const c of pool) { const v = p.peso_colecao * this.pickval(c); if (v > iv) { iv = v; intended = c; } }
    const hand = g.hands[this.me];
    const pNext = Math.min(1, hand.reduce((a, c) => a + strength(c), 0) / Math.max(1, hand.length));
    const opts = [], scores = [];
    for (const c of pool) {
      if (c === intended && pool.length > 1) continue;
      let s;
      if (g.round === 3) s = p.escala_descarte_r4 * (p.peso_negar > 0 ? this.threatFinal(c) : 0.2 * goodness(c));
      else s = p.peso_negar * this.threat(c, this.others) + 0.5 * pNext * p.peso_colecao * this.pickval(c);
      opts.push(c); scores.push(s);
    }
    const send = this.choose(opts, scores);
    if (this.ctx) this.ctx.sent = send;
    return send;
  }

  draftPick(pool, idx) {
    const g = this.g, p = this.p;
    this.refresh();
    if (idx > 0) this.ctxSeen(pool);
    const seats = this.ctx ? this.ctx.seats : [];
    const after = seats.length ? seats.slice(idx + 1) : this.others;
    const has01 = g.hands[this.me].some(h => h.n <= 1);
    const opts = [], scores = [];
    for (const c of pool) {
      let s = p.peso_colecao * this.pickval(c) + p.peso_negar * this.threat(c, after);
      if (has01) s += 0.3 * goodness(c);
      opts.push(c); scores.push(s);
    }
    const pick = this.choose(opts, scores);
    if (this.ctx) this.ctx.mine = pick;
    return pick;
  }

  handFit(order, table) {
    const hand = this.g.hands[this.me];
    if (!hand.length) return 0;
    let tot = 0;
    for (const c of hand) { const r = -this.tkey(c, order, table)[0]; tot += (3 - r) / 3 * (0.5 + c.n / 18); }
    return tot / hand.length;
  }

  draftLast(pool) {
    const g = this.g, p = this.p, r = g.round;
    this.refresh(); this.ctxSeen(pool);
    const conq = g.conq[this.me], hand = g.hands[this.me];
    const pv = new Map(pool.map(c => [c, this.pickval(c)]));
    const opts = [], scores = [];
    for (const pk of pool) for (const t of pool) {
      if (t === pk) continue;
      let s;
      if (r === 3) {
        const val = hand.length ? Math.max(...hand.map(h => this.exactValue([...conq, pk, h, t]))) : this.exactValue([...conq, pk, t]);
        s = p.peso_colecao * val - p.peso_negar * this.threat(t, this.others);
      } else {
        const o2 = g.order.slice();
        if (t.suits.length) {
          const wk = t.suits.reduce((x, y) => (o2.indexOf(y) > o2.indexOf(x) ? y : x));
          o2.splice(o2.indexOf(wk), 1); o2.unshift(wk);
        }
        s = p.peso_colecao * pv.get(pk) + p.peso_trunfo_mesa * this.handFit(o2, t)
          + 0.15 * p.peso_colecao * pv.get(t) - 0.3 * p.peso_negar * this.threat(t, this.others);
      }
      opts.push([pk, t]); scores.push(s);
    }
    const ch = this.choose(opts, scores);
    if (this.ctx) this.ctx.mine = ch[0];
    return ch;
  }

  chooseFinal() {
    const g = this.g, conq = g.conq[this.me];
    let best = null, bk = null;
    for (const h of g.hands[this.me]) {
      const k = this.sc.best([...conq, h, g.table])[0];
      if (!bk || cmpKey(k, bk) > 0) { bk = k; best = h; }
    }
    return best;
  }

  choose(opts, scores, temp) {
    const t = temp === undefined ? this.p.temperatura : temp;
    if (t <= 0 || opts.length === 1) {
      let bi = 0; scores.forEach((s, i) => { if (s > scores[bi]) bi = i; });
      return opts[bi];
    }
    const m = Math.max(...scores);
    const ws = scores.map(s => Math.exp((s - m) / t));
    let x = this.rng.random() * ws.reduce((a, b) => a + b, 0);
    for (let i = 0; i < opts.length; i++) { x -= ws[i]; if (x <= 0) return opts[i]; }
    return opts[opts.length - 1];
  }
}

return { strength, goodness, Bot };
})();
// ===== app.mjs =====
__M['app'] = (function () {
// RAFAZAS - aplicativo para navegador (Jogador vs IA).
// Toda a tela é desenhada num "palco" de 1280 x 640 ampliado ou reduzido para caber na janela.
const { Game, Scorer, RNG, COMBO_LABELS, SUIT_NAMES, DECK } = __M['engine'];
const { Bot } = __M['bots'];
const { CONFIG, MODOS, VERSAO, paramsBot } = __M['config'];

// ======================= AJUSTES =======================
const VELOCIDADE = globalThis.RAFAZAS_VELOCIDADE ?? 1.0;   // 1,0 = normal; 0,5 = IAs mais rápidas; 2,0 = mais lentas
const TOQUES_MODO = 5;                                       // toques na carta 5 tricolor do menu para trocar o modo
// =======================================================

const LW = 1280, LH = 640, RATIO = 88 / 63.5;
const COR = {
  dourado: '#E0A526', branco: '#F5F5F5', cinza: '#A0A6B2', cinzaEsc: '#5F6470',
  roxo: '#BEA0FF', azulInfo: '#82C8FF', vermelho: '#F57369', laranja: '#FF9A3C',
};
const NAIPE_RGB = { R: '#D2342B', B: '#1F5FB4', Y: '#F2C230', G: '#9A9A9A' };
const NAIPE_TXT = { R: '#F57369', B: '#78AAF5', Y: '#F5CD5A', G: '#C3C3C3' };
const ORD = 'RBY';
const HAB = {
  0: 'Troque 1 carta conquistada por 1 carta da sua mão.',
  2: 'Compre 2 cartas e devolva 2 cartas da mão ao fundo do baralho.',
  4: 'Troque 1 carta da mão com 1 carta do monte da rodada.',
  6: 'Mova um naipe desta carta para a posição mais forte ou mais fraca.',
  8: 'Esta carta vira a nova carta da mesa (a antiga é descartada).',
};
const HAB_CURTO = { 0: 'Trocar conquistada', 2: 'Comprar 2', 4: 'Trocar c/ monte', 6: 'Mover naipe', 8: 'Nova mesa' };
const habTxt = n => HAB[n - (n % 2)];
const habCurto = n => HAB_CURTO[n - (n % 2)];

class Abortar extends Error {}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const ordenar = cs => cs.slice().sort((a, b) => (a.n - b.n) || (a.id - b.id));
const nomeCarta = c => !c.suits.length ? `${c.n} incolor`
  : `${c.n} ` + c.suits.slice().sort((a, b) => ORD.indexOf(a) - ORD.indexOf(b)).map(s => SUIT_NAMES[s]).join('/');
const ordemTxt = o => o.map(s => SUIT_NAMES[s]).join(' > ');
const comboNome = c => (c === 'maior_carta' ? 'Nenhuma combinação' : COMBO_LABELS[c]);

function lerModo() {
  try { const m = localStorage.getItem('rafazas_modo'); return MODOS[m] ? m : 'standard'; } catch (e) { return 'standard'; }
}
function salvarModo(m) { try { localStorage.setItem('rafazas_modo', m); } catch (e) { /* sem armazenamento */ } }

// ======================================================================
// Construtores de HTML (coordenadas do palco)
// ======================================================================
const ANC = { tl: '0,0', tc: '-50%,0', tr: '-100%,0', c: '-50%,-50%', ml: '0,-50%', mr: '-100%,-50%', bc: '-50%,-100%', bl: '0,-100%', br: '-100%,-100%' };
function txt(s, x, y, size = 16, cor = COR.branco, bold = false, anc = 'tl', extra = '') {
  return `<div class="txt" style="left:${x}px;top:${y}px;font-size:${size}px;color:${cor};font-weight:${bold ? 700 : 400};transform:translate(${ANC[anc]});${extra}">${esc(s)}</div>`;
}
function bloco(html, x, y, w, size = 14, cor = COR.branco, extra = '', cls = '') {
  return `<div class="bloco ${cls}" style="left:${x}px;top:${y}px;width:${w}px;font-size:${size}px;color:${cor};${extra}">${html}</div>`;
}
function painel(x, y, w, h, borda = '#3C4864', alpha = 0.8, extra = '') {
  return `<div class="painel" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-color:${borda};background:rgba(12,18,32,${alpha});${extra}"></div>`;
}
function botao(rot, x, y, w, h, act, { primario = false, marcado = false, ativo = true, size = 17 } = {}) {
  const cls = ['btn', primario ? 'primario' : '', marcado ? 'marcado' : ''].join(' ');
  return `<button class="${cls}" ${ativo ? `data-act="${act}"` : 'disabled'} style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;font-size:${size}px">${esc(rot)}</button>`;
}
function carta(key, cx, cy, w, o = {}) {
  const h = Math.round(w * RATIO), raise = o.raise || 0;
  const cls = ['carta', o.cls || '', o.glow ? 'glow-' + o.glow : '', o.act ? 'clicavel' : ''].join(' ');
  let s = `<div class="${cls}" ${o.act ? `data-act="${o.act}"` : ''} style="left:${cx - w / 2}px;top:${cy - h / 2 - raise}px;width:${w}px;height:${h}px;border-radius:${(w * 0.055).toFixed(1)}px;${o.rot ? `transform:rotate(${o.rot}deg);` : ''}${o.sombra === false ? 'box-shadow:none;' : ''}"><img src="img/cartas/${key}.webp" alt="" draggable="false"></div>`;
  if (o.lbl) s += txt(o.lbl, cx, cy - h / 2 - raise - 3, o.lblSize || 12, o.lblCor || COR.dourado, true, 'bc');
  if (o.under) s += txt(o.under, cx, cy + h / 2 + 4, o.underSize || 12, o.underCor || COR.cinza, true, 'tc');
  return s;
}
function iconeSvg(su, cor, contorno = null, size = 20) {
  const st = contorno ? `stroke="${contorno}" stroke-width="0.12"` : '';
  const f = { R: `<polygon points="0,-0.88 -0.84,0.66 0.84,0.66" fill="${cor}" ${st}/>`,
    B: `<circle r="0.75" fill="${cor}" ${st}/>`, Y: `<rect x="-0.66" y="-0.66" width="1.32" height="1.32" fill="${cor}" ${st}/>` }[su];
  return `<svg width="${size}" height="${size}" viewBox="-1 -1 2 2">${f}</svg>`;
}
function icone(su, cx, cy, size, cor, contorno = null) {
  return `<div class="ico" style="left:${cx - size / 2}px;top:${cy - size / 2}px">${iconeSvg(su, cor, contorno, size)}</div>`;
}
function token(su, cx, cy, r, claro) {
  const cor = NAIPE_RGB[su];
  return `<div class="token ${claro ? 'claro' : 'escuro'}" style="left:${cx - r}px;top:${cy - r}px;width:${2 * r}px;height:${2 * r}px;--cor:${cor}">`
    + iconeSvg(su, claro ? '#FFFFFF' : cor, claro ? '#14213D' : null, r * 1.05) + '</div>';
}
function fileira(cartas, cx, cy, w, espaco, passoMax) {
  if (!cartas.length) return '';
  let passo = 0;
  if (cartas.length > 1) passo = Math.min(passoMax, (espaco - w) / (cartas.length - 1));
  const x0 = cx - passo * (cartas.length - 1) / 2;
  return cartas.map((c, i) => carta(c.key(), x0 + i * passo, cy, w)).join('');
}

// ======================================================================
// Jogador humano
// ======================================================================
class Humano {
  constructor(app, scorer, nomes) {
    this.app = app; this.sc = scorer; this.nomes = nomes; this.profile = 'você';
    this.log = []; this.vez = null; this.status = {}; this.fase = 'vaza'; this.draft = null;
    this.habRev = new Map(); this.vazaEnc = false; this.pedido = null; this.pid = 0;
    this.fim = null; this.abortado = false; this.placedVis = new Set();
  }
  n(s) { return s === this.me ? 'Você' : this.nomes[s]; }
  add(t, cor = COR.branco) { this.log.push([t, cor]); if (this.log.length > 200) this.log.shift(); }
  async espera(seg) { await sleep(seg * 1000 * VELOCIDADE); if (this.abortado) throw new Abortar(); }
  abortar() { this.abortado = true; if (this.rejeitar) this.rejeitar(new Abortar()); }
  pedir(tipo, dados = {}) {
    if (this.abortado) return Promise.reject(new Abortar());
    this.pid++;
    this.pedido = { id: this.pid, tipo, ...dados };
    this.app.render();
    return new Promise((res, rej) => { this.resolver = res; this.rejeitar = rej; });
  }
  responder(v) {
    const r = this.resolver;
    this.pedido = null; this.resolver = null; this.rejeitar = null;
    this.app.render();
    if (r) r(v);
  }
  setup(g, seat) { this.g = g; this.me = seat; }

  async onEvent(k, d) {
    if (this.abortado) throw new Abortar();
    if (k === 'table_set' && d.inicial) return;
    const g = this.g;
    let pausa = 0;
    switch (k) {
      case 'setup_done':
        if (!g.compra) this.add(`Modo developing: cada jogador começa com ${g.maoInicial} cartas e não compra por rodada.`, COR.laranja);
        this.add(`Ordem inicial dos naipes: ${ordemTxt(g.order)}.`, COR.cinza);
        this.add(`Carta da mesa inicial: ${nomeCarta(g.table)}.`, COR.cinza);
        this.add(`Quem abre a rodada 1: ${this.n(g.first)}.`, COR.cinza);
        break;
      case 'pile_revealed':
        this.fase = 'vaza'; this.draft = null; this.habRev = new Map(); this.vazaEnc = false; this.placedVis = new Set();
        this.add(`RODADA ${d.round + 1} — monte revelado: ${d.cards.map(nomeCarta).join(', ')}.`, COR.dourado);
        pausa = 0.6; break;
      case 'turn_start':
        this.vez = d.seat; this.status[d.seat] = 'jogando...';
        if (d.seat !== this.me) pausa = 0.35;
        break;
      case 'ability_placed': this.placedVis.add(d.seat); break;
      case 'card_played': {
        const s = d.seat, hab = this.placedVis.has(s) ? ' e baixou uma habilidade oculta' : '';
        this.add(`${this.n(s)} jogou ${nomeCarta(d.card)}${hab}.`, hab ? COR.roxo : COR.branco);
        if (s !== this.me) pausa = 0.8;
        this.vez = null; break;
      }
      case 'ability_revealed':
        this.vez = null; this.habRev.set(d.seat, d.card);
        this.add(`${this.n(d.seat)} revela ${nomeCarta(d.card)}: ${habTxt(d.card.n)}`, COR.roxo);
        pausa = 1.1; break;
      case 'conq_swap':
        if (d.seat !== this.me)
          this.add(d.semConquistadas ? '   sem cartas conquistadas: sem efeito.'
            : d.swapped ? '   trocou uma conquistada por uma carta da mão.' : '   não fez troca.', COR.cinza);
        pausa = 0.6; break;
      case 'draw_return':
        if (d.seat !== this.me) { this.add('   comprou 2 cartas e devolveu 2 ao fundo do baralho.', COR.cinza); pausa = 0.6; }
        break;
      case 'pile_swap':
        if (d.seat !== this.me) { this.add(`   pegou ${nomeCarta(d.took)} do monte e deixou ${nomeCarta(d.gave)}.`, COR.cinza); pausa = 0.7; }
        break;
      case 'pile_noswap':
        if (d.seat !== this.me) this.add('   não fez troca com o monte.', COR.cinza);
        break;
      case 'order_changed':
        this.add(`   ${SUIT_NAMES[d.suit][0].toUpperCase() + SUIT_NAMES[d.suit].slice(1)} vai para a posição mais ${d.direcao === 'forte' ? 'forte' : 'fraca'}. Nova ordem: ${ordemTxt(d.order)}.`, COR.cinza);
        pausa = 0.8; break;
      case 'table_discarded':
        this.add(`   A carta da mesa ${nomeCarta(d.card)} é descartada.`, COR.cinza); break;
      case 'table_set':
        if (this.fase === 'vaza') this.add(`   Nova carta da mesa: ${nomeCarta(d.card)}.`, COR.cinza);
        pausa = 0.7; break;
      case 'trick_won':
        this.vazaEnc = true;
        this.add(`${this.n(d.seat)} venceu a vaza.`, COR.dourado);
        await this.pedir('continuar', { vencedor: d.seat });
        return;
      case 'draft_start':
        this.fase = 'draft';
        this.draft = { pool: d.pool.slice(), ordem: d.seats.slice(), feitos: new Set(), atual: null };
        this.add('Draft: ' + d.seats.map(s => this.n(s)).join(' → ') + '.', COR.azulInfo);
        pausa = 0.5; break;
      case 'draft_turn':
        this.draft.atual = d.seat; this.vez = d.seat;
        this.status[d.seat] = d.acao === 'separar' ? 'separando...' : 'escolhendo...';
        if (d.seat !== this.me) pausa = 0.5;
        break;
      case 'draft_sent':
        if (d.seat !== this.me) {
          this.add(`${this.n(d.seat)} separou 1 carta ${d.round < 3 ? 'para o próximo monte' : 'para descarte'} (virada para baixo).`, COR.cinza);
          pausa = 0.4;
        }
        break;
      case 'draft_picked':
        this.draft.feitos.add(d.seat); this.vez = null;
        if (d.seat !== this.me) { this.add(`${this.n(d.seat)} conquistou 1 carta.`, COR.cinza); pausa = 0.4; }
        break;
      case 'draft_done': {
        const s = g.lastInDraft[d.round];
        if (s !== this.me) this.add(`${this.n(s)} escolheu a carta da mesa: ${nomeCarta(d.table)}.`, COR.azulInfo);
        if (d.sobras) this.add(`   ${d.sobras} carta(s) que sobraram ${d.round < 3 ? 'vão para o próximo monte (viradas para baixo)' : 'são descartadas'}.`, COR.cinza);
        this.add(`   Ordem dos naipes: ${ordemTxt(g.order)}.`, COR.cinza);
        pausa = 1.0; break;
      }
      case 'refill':
        if (d.round < 3 && d.compra) this.add('Todos compram 1 carta.', COR.cinza);
        break;
      case 'game_end':
        for (const s of d.out.semCarta)
          this.add(`${this.n(s)} ficou sem cartas: joga com as conquistadas + carta da mesa.`, COR.laranja);
        this.fase = 'fim'; this.fim = d.out; break;
    }
    this.app.render();
    if (pausa) await this.espera(pausa);
  }

  async chooseTurn() { return this.pedir('turno', { mao: ordenar(this.g.hands[this.me]) }); }
  async ability01(a) {
    const g = this.g;
    return this.pedir('h01', { carta: a, conq: g.conq[this.me].slice(), mao: ordenar(g.hands[this.me]) });
  }
  async ability23Return(k, drawn) { return this.pedir('h23', { k, mao: ordenar(this.g.hands[this.me]), novas: drawn.slice() }); }
  async ability45(a) {
    const g = this.g;
    return this.pedir('h45', { carta: a, monte: g.curPile.slice(), mao: ordenar(g.hands[this.me]) });
  }
  async ability67(a, suits) {
    const g = this.g, ops = [];
    for (const s of suits.slice().sort((x, y) => ORD.indexOf(x) - ORD.indexOf(y)))
      for (const d of ['forte', 'fraco']) {
        const o2 = g.order.filter(x => x !== s);
        if (d === 'forte') o2.unshift(s); else o2.push(s);
        ops.push({ su: s, d, ordem: o2, vence: this.n(g.currentWinner(o2)) });
      }
    return this.pedir('h67', { carta: a, ops });
  }
  async draftSend(pool) { return this.pedir('enviar', { pool: ordenar(pool), rodada: this.g.round }); }
  async draftPick(pool) { return this.pedir('conquistar', { pool: ordenar(pool) }); }
  async draftLast(pool) { return this.pedir('ultimo', { pool: ordenar(pool), rodada: this.g.round }); }
  async chooseFinal() {
    const g = this.g, mao = ordenar(g.hands[this.me]);
    const combos = mao.map(h => this.sc.best([...g.conq[this.me], h, g.table])[1]);
    return this.pedir('final', { mao, combos });
  }
}

// ======================================================================
// Aplicativo
// ======================================================================
const ESTILOS = ['disputador', 'colecionador', 'manipulador', 'oportunista'];
const NIVEL = ['facil', 'normal', 'dificil'];

function perfisIA(dific, n, rng) {
  if (dific === 2) return Array(n).fill('calculista');      // Difícil: especialistas
  return Array.from({ length: n }, () => rng.choice(ESTILOS));
}

const POS_ADV = {
  2: [[640, 52]],
  3: [[470, 52], [810, 52]],
  4: [[330, 215], [640, 52], [950, 215]],
  5: [[330, 225], [530, 52], [750, 52], [950, 225]],
};
const CENTRO = [640, 250];
function posVaza(n, i) {
  if (i === 0) return [640, 334];
  const [px, py] = POS_ADV[n][i - 1];
  const dx = px - CENTRO[0], dy = py - CENTRO[1], d = Math.max(1, Math.hypot(dx, dy));
  return [CENTRO[0] + dx / d * 150, CENTRO[1] + dy / d * 96];
}
function maoPos(n) {
  const gap = n > 6 ? 8 : 14;
  const w = Math.min(96, (840 - (n - 1) * gap) / Math.max(1, n));
  const total = n * w + (n - 1) * gap, x0 = 640 - total / 2 + w / 2;
  return Array.from({ length: n }, (_, i) => [x0 + i * (w + gap), 548, w]);
}

class App {
  constructor(stage) {
    this.stage = stage;
    this.estado = 'menu'; this.overlay = null;
    this.nJog = 4; this.dific = 1;
    this.modo = lerModo();
    this.toquesLogo = []; this.aviso = null;
    this.h = null; this.ui = {}; this.pedidoVisto = null; this.erro = null;
    this.scorer = new Scorer(CONFIG.ordem_combinacoes);
    stage.addEventListener('click', e => {
      const el = e.target.closest('[data-act]');
      if (el && stage.contains(el)) this.acao(el.dataset.act);
    });
    window.addEventListener('keydown', e => this.tecla(e));
    window.addEventListener('resize', () => this.ajustar());
    this.ajustar();
    this.precarregar();
    this.render();
  }

  precarregar() {
    this._imgs = ['verso', ...DECK.map(c => c.key())].map(k => { const im = new Image(); im.src = `img/cartas/${k}.webp`; return im; });
  }

  ajustar() {
    const s = Math.min(window.innerWidth / LW, window.innerHeight / LH);
    this.stage.style.transform = `translate(${(window.innerWidth - LW * s) / 2}px, ${(window.innerHeight - LH * s) / 2}px) scale(${s})`;
  }

  // ------------------------------------------------------------ modo (botão escondido)
  toqueLogo() {
    const agora = Date.now();
    this.toquesLogo = this.toquesLogo.filter(t => agora - t < 3000);
    this.toquesLogo.push(agora);
    if (this.toquesLogo.length >= TOQUES_MODO) {
      this.toquesLogo = [];
      this.modo = this.modo === 'standard' ? 'developing' : 'standard';
      salvarModo(this.modo);
      this.mostrarAviso(this.modo === 'developing'
        ? 'Modo DEVELOPING ativado: 8 cartas iniciais, sem compra.'
        : 'Modo STANDARD ativado: regra original.');
    }
  }
  mostrarAviso(t) {
    this.aviso = t; this.render();
    clearTimeout(this._tAviso);
    this._tAviso = setTimeout(() => { this.aviso = null; this.render(); }, 2600);
  }

  // ------------------------------------------------------------ partida
  novaPartida(semente) {
    if (this.h) this.h.abortar();
    const seed = semente ?? Math.floor(Math.random() * 1e9) + 1;
    const rng = new RNG(seed);
    const perfis = perfisIA(this.dific, this.nJog - 1, rng);
    const nivel = NIVEL[this.dific];
    const nomes = ['Você', ...perfis.map((_, i) => `IA ${i + 1}`)];
    const h = new Humano(this, this.scorer, nomes);
    const jogadores = [h, ...perfis.map((p, i) => new Bot(p, paramsBot(p, nivel), this.scorer, new RNG(seed * 31 + i + 1)))];
    this.h = h; this.perfis = perfis; this.nomes = nomes; this.semente = seed; this.modoPartida = this.modo;
    this.ui = {}; this.pedidoVisto = null; this.erro = null; this.overlay = null; this.estado = 'jogo';
    const g = new Game(jogadores, this.scorer, rng, MODOS[this.modo]);
    this.render();
    g.play().then(() => this.render()).catch(e => {
      if (e instanceof Abortar || h !== this.h) return;
      console.error(e); this.erro = (e && e.stack) || String(e); this.render();
    });
  }
  irMenu() { if (this.h) this.h.abortar(); this.h = null; this.overlay = null; this.estado = 'menu'; this.render(); }

  // ------------------------------------------------------------ entrada
  tecla(e) {
    if (e.key === 'Escape') {
      if (this.overlay) this.overlay = null;
      else if (this.estado === 'jogo') this.overlay = 'pausa';
      this.render(); return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && this.estado === 'jogo' && !this.overlay && this.h) {
      const p = this.h.pedido;
      if (p && p.tipo === 'continuar') { e.preventDefault(); this.h.responder(null); }
      else if (p && p.tipo === 'turno' && this.ui.sel != null) { e.preventDefault(); this.jogarCarta(); }
    }
  }

  acao(a) {
    const [cmd, arg] = a.split(':'); const i = arg !== undefined ? +arg : null;
    const h = this.h, p = h && h.pedido, ui = this.ui;
    const alterna = (k, v) => { ui[k] = ui[k] === v ? null : v; };
    switch (cmd) {
      case 'logo': this.toqueLogo(); return;
      case 'jog': this.nJog = i; break;
      case 'dif': this.dific = i; break;
      case 'jogar': this.novaPartida(); return;
      case 'ajuda': this.overlay = 'ajuda'; break;
      case 'fechar': this.overlay = null; break;
      case 'pausa': this.overlay = 'pausa'; break;
      case 'menu': this.irMenu(); return;
      case 'telacheia': this.telaCheia(); return;
      case 'mao': this.clicarMao(i); break;
      case 'modohab': if (ui.hab != null) { ui.hab = null; ui.modoHab = false; } else ui.modoHab = !ui.modoHab; break;
      case 'jogarcarta': this.jogarCarta(); return;
      case 'continuar': if (p) h.responder(null); return;
      case 'sel': alterna('x', i); break;
      case 'selc': alterna('c', i); break;
      case 'selm': alterna('m', i); break;
      case 'selp': alterna('p', i); break;
      case 'op': ui.op = i; break;
      case 'ret': {
        ui.ret = ui.ret || new Set();
        if (ui.ret.has(i)) ui.ret.delete(i); else if (ui.ret.size < p.k) ui.ret.add(i);
        break;
      }
      case 'ult':
        if (ui.pk === i) ui.pk = null; else if (ui.mesa === i) ui.mesa = null;
        else if (ui.pk == null) ui.pk = i; else ui.mesa = i;
        break;
      case 'ok': this.confirmar(); return;
      case 'naotrocar': if (p) h.responder(null); return;
    }
    this.render();
  }

  clicarMao(k) {
    const ui = this.ui, mao = this.h.pedido.mao;
    if (ui.modoHab) {
      ui.hab = k; ui.modoHab = false;
      if (ui.sel === k) ui.sel = null;
      if (mao.length === 2) ui.sel = 1 - k;
    } else if (ui.hab === k) ui.hab = null;
    else ui.sel = ui.sel === k ? null : k;
  }
  jogarCarta() {
    const p = this.h.pedido, ui = this.ui;
    if (!p || p.tipo !== 'turno' || ui.sel == null) return;
    const r = [ui.hab != null ? p.mao[ui.hab] : null, p.mao[ui.sel]];
    this.ui = {};
    this.h.responder(r);
  }
  confirmar() {
    const h = this.h, p = h.pedido, ui = this.ui;
    if (!p) return;
    switch (p.tipo) {
      case 'h01': if (ui.c != null && ui.m != null) h.responder([p.conq[ui.c], p.mao[ui.m]]); break;
      case 'h45': if (ui.p != null && ui.m != null) h.responder([p.monte[ui.p], p.mao[ui.m]]); break;
      case 'h23': if (ui.ret && ui.ret.size === p.k) h.responder([...ui.ret].sort((a, b) => a - b).map(i => p.mao[i])); break;
      case 'h67': if (ui.op != null) h.responder([p.ops[ui.op].su, p.ops[ui.op].d]); break;
      case 'enviar': case 'conquistar': case 'final': if (ui.x != null) h.responder((p.pool || p.mao)[ui.x]); break;
      case 'ultimo': if (ui.pk != null && ui.mesa != null) h.responder([p.pool[ui.pk], p.pool[ui.mesa]]); break;
    }
  }
  telaCheia() {
    const el = document.documentElement;
    if (!document.fullscreenElement) {
      (el.requestFullscreen ? el.requestFullscreen() : Promise.reject()).then(() => {
        if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
      }).catch(() => {});
    } else document.exitFullscreen();
  }

  // ------------------------------------------------------------ desenho
  render() {
    let html = this.estado === 'menu' ? this.telaMenu() : this.telaJogo();
    if (this.overlay === 'ajuda') html += this.telaAjuda();
    else if (this.overlay === 'pausa') html += this.telaPausa();
    html += this.selo();
    if (this.aviso) html += `<div class="aviso">${esc(this.aviso)}</div>`;
    this.stage.innerHTML = html;
  }

  selo() {
    const modo = this.estado === 'jogo' && this.modoPartida ? this.modoPartida : this.modo;
    const dev = modo === 'developing';
    return txt(`${VERSAO} · ${modo}`, 1274, 636, 11, dev ? COR.laranja : COR.cinzaEsc, dev, 'br');
  }

  telaMenu() {
    let s = '';
    const fan = ['9_RB', '0_BY', '7_RY', '5_RBY', '3_Y', '6_B', '8_R'];
    fan.forEach((k, i) => {
      s += carta(k, 640 + (i - 3) * 66, 128 + Math.abs(i - 3) * 9, 100, { rot: (i - 3) * 9, act: k === '5_RBY' ? 'logo' : null });
    });
    s += txt('RAFAZAS', 640, 222, 76, COR.branco, true, 'tc', 'letter-spacing:2px');
    ['R', 'B', 'Y'].forEach((su, i) => { s += icone(su, 590 + i * 50, 322, 26, NAIPE_RGB[su], '#FFFFFF'); });
    s += txt('Um jogo de vazas avançado com coleção de cartas', 640, 342, 17, COR.cinza, false, 'tc');
    s += txt('Jogadores', 640, 374, 17, COR.dourado, true, 'tc');
    [2, 3, 4, 5].forEach((n, i) => { s += botao(String(n), 486 + i * 80, 398, 68, 40, `jog:${n}`, { marcado: n === this.nJog }); });
    s += txt('recomendado: 3 ou 4', 640, 443, 12, COR.cinzaEsc, false, 'tc');
    s += txt('Dificuldade', 640, 462, 17, COR.dourado, true, 'tc');
    ['Fácil', 'Normal', 'Difícil'].forEach((nm, i) => { s += botao(nm, 448 + i * 132, 486, 120, 40, `dif:${i}`, { marcado: i === this.dific }); });
    if (this.modo === 'developing') s += txt('Modo developing: 8 cartas iniciais, sem compra por rodada', 640, 531, 13, COR.laranja, true, 'tc');
    s += botao('Jogar', 430, 552, 180, 52, 'jogar', { primario: true, size: 20 });
    s += botao('Como jogar', 622, 552, 140, 52, 'ajuda');
    s += botao('Tela cheia', 774, 552, 120, 52, 'telacheia', { size: 15 });
    s += txt('ESC: pausa\u00a0\u00a0·\u00a0\u00a0Enter: confirmar', 8, 636, 11, COR.cinzaEsc, false, 'bl');
    return s;
  }

  telaJogo() {
    const h = this.h;
    if (this.erro) return this.telaErro();
    if (!h || !h.g) return txt('Embaralhando...', 640, 320, 28, COR.branco, true, 'c');
    const g = h.g, p = h.pedido, N = g.N;
    if (p && this.pedidoVisto !== p.id) { this.pedidoVisto = p.id; this.ui = {}; }
    const ui = this.ui, tipo = p ? p.tipo : null;
    let s = '';

    s += painel(8, 8, 204, 624);
    s += txt(`RODADA ${g.round + 1} / 4`, 110, 20, 22, COR.dourado, true, 'tc');
    s += txt('Força dos naipes', 110, 56, 14, COR.cinza, false, 'tc');
    g.order.forEach((su, i) => {
      const cx = 46 + i * 64;
      s += token(su, cx, 100, 21, i === 0);
      if (i < 2) s += txt('>', cx + 32, 100, 20, COR.cinza, true, 'c');
      s += txt(i === 0 ? 'CLARO' : `${i + 1}º`, cx, 126, 11, i === 0 ? COR.dourado : COR.cinza, true, 'tc');
    });
    s += txt('Carta da mesa', 110, 148, 14, COR.cinza, false, 'tc');
    if (g.table) s += carta(g.table.key(), 110, 236, 98);
    s += txt('Monte da rodada', 110, 312, 14, COR.cinza, false, 'tc');
    s += g.curPile.length ? fileira(g.curPile, 110, 376, 60, 180, 66) : txt('vazio', 110, 370, 13, COR.cinzaEsc, false, 'tc');
    s += txt('Suas conquistadas', 110, 428, 14, COR.cinza, false, 'tc');
    s += txt('(só você vê)', 110, 445, 11, COR.cinzaEsc, false, 'tc');
    s += g.conq[0].length ? fileira(g.conq[0], 110, 506, 50, 184, 54) : txt('nenhuma ainda', 110, 500, 13, COR.cinzaEsc, false, 'tc');
    s += txt(`Vazas vencidas: ${g.tricksWon[0]}`, 110, 596, 16, COR.branco, true, 'tc');

    POS_ADV[N].forEach(([cx, cy], k) => {
      const i = k + 1, vez = h.vez === i, x = cx - 105, y = cy - 44;
      s += painel(x, y, 210, 88, vez ? COR.dourado : '#3C4864');
      s += txt(h.n(i), cx, y + 6, 17, vez ? COR.dourado : COR.branco, true, 'tc');
      const nm = g.hands[i].length, passo = nm > 5 ? 7 : 11;
      for (let j = 0; j < nm; j++) s += carta('verso', x + 22 + j * passo, y + 52, 26, { sombra: false });
      s += txt(`${nm} na mão`, x + 10, y + 70, 11, COR.cinza);
      s += txt(`Conquistadas: ${g.conq[i].length}`, x + 200, y + 30, 12, COR.cinza, false, 'tr');
      s += txt(`Vazas: ${g.tricksWon[i]}`, x + 200, y + 47, 12, COR.cinza, false, 'tr');
      if (vez) s += txt(h.status[i] || 'jogando...', x + 200, y + 66, 12, COR.dourado, true, 'tr');
    });

    s += (h.fase === 'draft' && h.draft) ? this.desenharDraft() : this.desenharVaza();

    let msg = '', corMsg = COR.branco;
    if (tipo === 'turno') [msg, corMsg] = this.msgTurno();
    else if (tipo === 'continuar') {
      msg = (p.vencedor === 0 ? 'Você venceu a vaza!' : `${h.n(p.vencedor)} venceu a vaza.`) + '  Toque em Continuar.';
      corMsg = COR.dourado;
    } else if (!tipo && !h.fim && h.vez != null && h.vez !== 0) { msg = `Vez de ${h.n(h.vez)}...`; corMsg = COR.cinza; }
    if (msg) s += txt(msg, 640, 424, 17, corMsg, true, 'c');

    const mao = tipo === 'turno' ? p.mao : ordenar(g.hands[0]);
    maoPos(mao.length).forEach(([cx, cy, w], k) => {
      const c = mao[k], eHab = tipo === 'turno' && ui.hab === k, eSel = tipo === 'turno' && ui.sel === k;
      const ss = c.suits.length ? c.suits : (g.table ? g.table.suits : []);
      let under = 'sem naipe', underCor = NAIPE_TXT.G;
      if (ss.length) {
        const su = ss.reduce((a, b) => (g.order.indexOf(b) < g.order.indexOf(a) ? b : a));
        under = `${SUIT_NAMES[su]} ${g.order.indexOf(su) + 1}º`; underCor = NAIPE_TXT[su];
      }
      let lbl = null, lblCor = COR.dourado;
      if (eHab) { lbl = 'HABILIDADE'; lblCor = COR.roxo; }
      else if (eSel) lbl = 'VAZA';
      else if (tipo === 'turno' && ui.modoHab) { lbl = habCurto(c.n); lblCor = COR.roxo; }
      s += carta(c.key(), cx, cy, w, {
        act: tipo === 'turno' ? `mao:${k}` : null, cls: tipo === 'turno' ? 'mao' : '',
        raise: (eHab || eSel) ? 22 : 0, glow: eHab ? 'roxo' : (eSel ? 'dourado' : null),
        lbl, lblCor, lblSize: w < 90 ? 10 : 11, under, underCor, underSize: w < 90 ? 11 : 12,
      });
    });

    s += painel(1068, 8, 204, 404);
    s += txt('Acontecimentos', 1170, 16, 15, COR.dourado, true, 'tc');
    s += bloco(h.log.slice(-40).map(([t, c]) => `<div style="color:${c}">${esc(t)}</div>`).join(''), 1078, 40, 186, 12.5, COR.branco, 'height:364px', 'log');
    const turno = tipo === 'turno';
    s += botao('Usar habilidade', 1068, 422, 204, 46, 'modohab', { ativo: turno && p.mao.length >= 2, marcado: !!(ui.modoHab || ui.hab != null), size: 16 });
    if (tipo === 'continuar') s += botao('Continuar', 1068, 476, 204, 60, 'continuar', { primario: true, size: 19 });
    else s += botao('Jogar carta', 1068, 476, 204, 60, 'jogarcarta', { primario: true, ativo: turno && ui.sel != null, size: 19 });
    s += botao('Ajuda', 1068, 546, 98, 42, 'ajuda', { size: 15 });
    s += botao('Sair', 1174, 546, 98, 42, 'pausa', { size: 15 });

    if (h.fim) s += this.telaFim();
    else if (p && !['turno', 'continuar'].includes(tipo)) s += this.janelaDecisao();
    return s;
  }

  msgTurno() {
    const ui = this.ui, g = this.h.g, mao = this.h.pedido.mao;
    const esvazia = !g.compra && g.round === 3 && mao.length === 2;
    if (ui.modoHab) return [esvazia ? 'Atenção: usar habilidade agora deixa você sem a carta final.' : 'Escolha a carta que será a HABILIDADE (fica oculta até a resolução).', esvazia ? COR.laranja : COR.roxo];
    if (ui.hab != null) {
      const hb = mao[ui.hab];
      if (ui.sel == null) return [`Habilidade ${hb.n}: ${habTxt(hb.n)} Agora escolha a carta da VAZA.`, COR.roxo];
      if (esvazia) return ['Você ficará sem cartas: jogará com as conquistadas + carta da mesa. Toque em Jogar carta.', COR.laranja];
      return [`Habilidade ${hb.n} + vaza ${mao[ui.sel].n}. Toque em Jogar carta.`, COR.dourado];
    }
    if (ui.sel != null) return ['Toque em Jogar carta para confirmar.', COR.dourado];
    return ["Sua vez: escolha a carta da VAZA (ou toque em 'Usar habilidade').", COR.dourado];
  }

  desenharVaza() {
    const h = this.h, g = h.g, N = g.N;
    let s = '', rot = '', venc = null;
    if (g.played.size) venc = g.currentWinner();
    for (const [i, c] of g.played) {
      const [px, py] = posVaza(N, i);
      const fora = i === 0 || Math.abs(px - CENTRO[0]) < 1;
      const lado = fora ? (i === 0 ? -1 : 1) : (px < CENTRO[0] ? 1 : -1);
      const hx = px + lado * 50, hy = py + 38;
      if (h.habRev.has(i)) {
        s += carta(h.habRev.get(i).key(), hx, hy, 50, { rot: lado * 12 });
        rot += txt('habilidade', hx, hy + 38, 11, COR.roxo, true, 'tc') + txt('revelada', hx, hy + 51, 11, COR.roxo, true, 'tc');
      } else if (h.placedVis.has(i)) {
        s += carta('verso', hx, hy, 50, { rot: lado * 12 });
        rot += txt('habilidade', hx, hy + 38, 11, COR.roxo, true, 'tc') + txt('oculta', hx, hy + 51, 11, COR.roxo, true, 'tc');
      }
      s += carta(c.key(), px, py, 78, { glow: i === venc ? 'dourado' : null });
    }
    if (venc != null) {
      const [px, py] = posVaza(N, venc);
      s += txt(h.vazaEnc ? 'VENCEU' : 'vencendo', px, py - 58, h.vazaEnc ? 14 : 12, COR.dourado, true, 'bc');
    }
    return s + rot;
  }

  desenharDraft() {
    const h = this.h, d = h.draft;
    const x = 440, y = 100, w = 400, hgt = 300;
    let s = painel(x, y, w, hgt, '#3C4864', 0.72);
    s += txt('DRAFT', 640, y + 10, 20, COR.dourado, true, 'tc');
    s += txt(`Cartas do draft (${d.pool.length}) — vistas por todos no início`, 640, y + 36, 12, COR.cinza, false, 'tc');
    s += fileira(ordenar(d.pool), 640, y + 108, 60, 370, 66);
    s += txt('Ordem de escolha:', x + 18, y + 162, 13, COR.cinza, true);
    d.ordem.forEach((st, k) => {
      let papel = '';
      if (k === 0) papel = ' (venceu: separa 1)';
      else if (k === d.ordem.length - 1) papel = ' (último: escolhe a mesa)';
      const feito = d.feitos.has(st), atual = st === d.atual && !feito;
      s += txt(`${atual ? '► ' : ''}${h.n(st)}${papel}${feito ? ' — feito' : ''}`, x + 28, y + 184 + k * 21, 13,
        feito ? COR.cinzaEsc : (atual ? COR.dourado : COR.branco), atual);
    });
    return s;
  }

  caixa(titulo, sub, x = 190, y = 36, w = 900, hgt = 568) {
    let s = '<div class="escurece" style="background:rgba(0,0,0,0.55)"></div>';
    s += painel(x, y, w, hgt, COR.dourado, 0.96);
    s += txt(titulo, x + w / 2, y + 14, 24, COR.dourado, true, 'tc');
    s += bloco(esc(sub), x + 40, y + 50, w - 80, 15, COR.branco, 'text-align:center');
    return s;
  }
  linha(rotulo, cartas, y, w, { marcas = {}, act = null, unders = null, cx = 640 } = {}) {
    let s = txt(rotulo, cx, y, 14, COR.cinza, true, 'tc');
    y += act ? 46 : 22;
    const gap = 14; let ww = w;
    const n = Math.max(1, cartas.length);
    if (n * ww + (n - 1) * gap > 840) ww = (840 - (n - 1) * gap) / n;
    const hh = ww * RATIO, total = n * ww + (n - 1) * gap, x0 = cx - total / 2 + ww / 2;
    if (!cartas.length) return [s + txt('(nenhuma)', cx, y + 10, 14, COR.cinzaEsc, false, 'tc'), y + 40];
    cartas.forEach((c, i) => {
      const m = marcas[i];
      s += carta(c.key(), x0 + i * (ww + gap), y + hh / 2, ww, {
        act: act ? `${act}:${i}` : null, cls: act ? 'escolha' : '', raise: m ? 4 : 0,
        glow: m ? m[2] : null, lbl: m ? m[0] : null, lblCor: m ? m[1] : null,
        under: unders && unders[i] ? unders[i][0] : null, underCor: unders && unders[i] ? unders[i][1] : null,
      });
    });
    return [s, y + hh + (unders ? 24 : 10)];
  }
  botoesCaixa(defs, y = 540) {
    const w = 200, total = defs.length * w + (defs.length - 1) * 18;
    let x = 640 - total / 2, s = '';
    for (const [rot, ativo, prim, act] of defs) { s += botao(rot, x, y, w, 50, act, { primario: prim, ativo, size: 18 }); x += w + 18; }
    return s;
  }
  contexto(y) {
    const g = this.h.g;
    let s = txt('Suas conquistadas', 440, y, 13, COR.cinza, true, 'tc') + txt('Sua mão', 840, y, 13, COR.cinza, true, 'tc');
    const conq = g.conq[0], mao = ordenar(g.hands[0]);
    s += conq.length ? fileira(conq, 440, y + 58, 56, 300, 62) : txt('(nenhuma)', 440, y + 40, 13, COR.cinzaEsc, false, 'tc');
    s += mao.length ? fileira(mao, 840, y + 58, 56, 300, 62) : txt('(nenhuma)', 840, y + 40, 13, COR.cinzaEsc, false, 'tc');
    return s;
  }

  janelaDecisao() {
    const p = this.h.pedido, ui = this.ui, t = p.tipo;
    const AZUL = COR.azulInfo, VERM = COR.vermelho;
    let s = '', r, y;
    if (t === 'h01') {
      s += this.caixa(`Habilidade ${p.carta.n}: troca com conquistada`, 'Escolha 1 carta conquistada para voltar à mão e 1 carta da mão para virar conquistada. Ou toque em Não trocar.');
      [r, y] = this.linha('Suas conquistadas', p.conq, 118, 90, { act: 'selc', marcas: ui.c != null ? { [ui.c]: ['VAI PARA A MÃO', AZUL, 'azul'] } : {} }); s += r;
      [r, y] = this.linha('Sua mão', p.mao, y + 8, 90, { act: 'selm', marcas: ui.m != null ? { [ui.m]: ['VIRA CONQUISTADA', COR.dourado, 'dourado'] } : {} }); s += r;
      s += this.botoesCaixa([['Trocar', ui.c != null && ui.m != null, true, 'ok'], ['Não trocar', true, false, 'naotrocar']]);
    } else if (t === 'h23') {
      const sel = ui.ret || new Set();
      s += this.caixa('Habilidade 2/3: devolver cartas', `Você comprou ${p.k} carta(s), marcadas como NOVA. Escolha ${p.k} carta(s) da mão para devolver ao fundo do baralho.`);
      const marcas = {}; sel.forEach(i => { marcas[i] = ['DEVOLVER', VERM, 'vermelho']; });
      const unders = p.mao.map(c => (p.novas.includes(c) ? ['NOVA', COR.roxo] : null));
      [r] = this.linha('Sua mão', p.mao, 166, 110, { act: 'ret', marcas, unders }); s += r;
      s += this.botoesCaixa([[`Devolver (${sel.size}/${p.k})`, sel.size === p.k, true, 'ok']]);
    } else if (t === 'h45') {
      s += this.caixa(`Habilidade ${p.carta.n}: troca com o monte`, 'Escolha 1 carta do monte da rodada para pegar e 1 carta da mão para deixar no lugar. Ou toque em Não trocar.');
      [r, y] = this.linha('Monte da rodada', p.monte, 118, 90, { act: 'selp', marcas: ui.p != null ? { [ui.p]: ['PEGAR', COR.dourado, 'dourado'] } : {} }); s += r;
      [r, y] = this.linha('Sua mão', p.mao, y + 8, 90, { act: 'selm', marcas: ui.m != null ? { [ui.m]: ['VAI PARA O MONTE', AZUL, 'azul'] } : {} }); s += r;
      s += this.botoesCaixa([['Trocar', ui.p != null && ui.m != null, true, 'ok'], ['Não trocar', true, false, 'naotrocar']]);
    } else if (t === 'h67') {
      s += this.caixa(`Habilidade ${p.carta.n}: mover um naipe`, "Escolha o movimento. 'Venceria agora' considera as cartas na mesa, mas não as habilidades que ainda serão resolvidas.");
      p.ops.forEach((op, i) => {
        const yy = 128 + i * 92, marc = ui.op === i;
        s += `<div class="opcao ${marc ? 'marcada' : ''}" data-act="op:${i}" style="left:260px;top:${yy}px;width:760px;height:78px"></div>`;
        s += txt(`${SUIT_NAMES[op.su][0].toUpperCase() + SUIT_NAMES[op.su].slice(1)} para a posição mais ${op.d === 'forte' ? 'forte' : 'fraca'}`, 284, yy + 39, 18, COR.branco, true, 'ml', 'pointer-events:none');
        op.ordem.forEach((su, j) => { s += token(su, 640 + j * 50, yy + 39, 18, j === 0); });
        s += txt(`venceria agora: ${op.vence}`, 1000, yy + 39, 16, COR.dourado, true, 'mr', 'pointer-events:none');
      });
      s += this.botoesCaixa([['Confirmar', ui.op != null, true, 'ok']]);
    } else if (t === 'enviar' || t === 'conquistar') {
      const env = t === 'enviar';
      s += this.caixa(env ? 'Você venceu a vaza: separe 1 carta' : 'Draft: conquiste 1 carta',
        env ? `Primeiro, escolha 1 carta ${p.rodada < 3 ? 'para o PRÓXIMO MONTE (virada para baixo)' : 'para DESCARTE'}. Depois você conquista outra.`
          : 'Escolha 1 carta para as suas conquistadas.');
      [r, y] = this.linha('Cartas disponíveis', p.pool, 118, 100, {
        act: 'sel', marcas: ui.x != null ? { [ui.x]: env ? ['SEPARAR', VERM, 'vermelho'] : ['CONQUISTAR', COR.dourado, 'dourado'] } : {} });
      s += r + this.contexto(Math.max(y + 16, 340));
      s += this.botoesCaixa([[env ? 'Separar' : 'Conquistar', ui.x != null, true, 'ok']]);
    } else if (t === 'ultimo') {
      s += this.caixa('Você é o último do draft', 'Escolha 1 carta para CONQUISTAR e 1 carta para ser a nova CARTA DA MESA. Toque primeiro na que vai conquistar.');
      const marcas = {};
      if (ui.pk != null) marcas[ui.pk] = ['CONQUISTAR', COR.dourado, 'dourado'];
      if (ui.mesa != null) marcas[ui.mesa] = ['MESA', AZUL, 'azul'];
      [r, y] = this.linha('Cartas disponíveis', p.pool, 118, 100, { act: 'ult', marcas }); s += r;
      if (ui.mesa != null) {
        const c = p.pool[ui.mesa], o2 = this.h.g.order.slice();
        if (c.suits.length) { const wk = c.suits.reduce((a, b) => (o2.indexOf(b) > o2.indexOf(a) ? b : a)); o2.splice(o2.indexOf(wk), 1); o2.unshift(wk); }
        s += txt('Ordem dos naipes ficaria:', 600, y + 14, 15, COR.cinza, true, 'mr');
        o2.forEach((su, j) => { s += token(su, 640 + j * 46, y + 14, 16, j === 0); });
      }
      s += this.contexto(Math.max(y + 40, 366));
      s += this.botoesCaixa([['Confirmar', ui.pk != null && ui.mesa != null, true, 'ok']]);
    } else if (t === 'final') {
      s += this.caixa('Fim da partida: complete suas 5 conquistadas', 'Escolha 1 carta da mão. Abaixo de cada carta aparece a sua melhor combinação com ela (junto com a carta da mesa).');
      [r, y] = this.linha('Sua mão', p.mao, 118, 104, {
        act: 'sel', marcas: ui.x != null ? { [ui.x]: ['ESCOLHIDA', COR.dourado, 'dourado'] } : {},
        unders: p.combos.map(c => [comboNome(c), COR.dourado]) });
      s += r;
      const g = this.h.g;
      [r] = this.linha('Suas conquistadas + carta da mesa', [...g.conq[0], g.table], y + 6, 70); s += r;
      s += this.botoesCaixa([['Confirmar', ui.x != null, true, 'ok']]);
    }
    return s;
  }

  telaFim() {
    const h = this.h, fim = h.fim, N = fim.conq.length, w = fim.winners;
    let s = '<div class="escurece" style="background:rgba(0,0,0,0.78)"></div>';
    const tit = w.length > 1 ? 'Empate entre ' + w.map(i => h.n(i)).join(', ') : (w[0] === 0 ? 'Você venceu!' : `${h.n(w[0])} venceu a partida`);
    s += txt(tit, 640, 14, 34, COR.dourado, true, 'tc');
    s += txt('Carta da mesa final:', 600, 84, 16, COR.cinza, true, 'mr');
    s += carta(fim.table.key(), 640, 84, 40);
    const alt = Math.min(92, (440 - (N - 1) * 8) / N);
    for (let i = 0; i < N; i++) {
      const y = 116 + i * (alt + 8), venc = w.includes(i), res = fim.results[i];
      s += painel(70, y, 1140, alt, venc ? COR.dourado : '#3C4864', 0.9);
      s += txt(h.n(i) + (i === 0 ? '' : `  (${this.perfis[i - 1]})`), 88, y + alt * 0.12, Math.min(18, alt * 0.22), venc ? COR.dourado : COR.branco, true);
      s += txt(comboNome(res.cat), 88, y + alt * 0.42, Math.min(16, alt * 0.2), COR.branco, true);
      const semC = fim.semCarta.includes(i) ? '\u00a0\u00a0\u00a0(sem carta final)' : '';
      s += txt(`Vazas: ${fim.tricksWon[i]}\u00a0\u00a0\u00a0Habilidades: ${fim.abilitiesUsed[i]}${semC}`, 88, y + alt * 0.72, Math.min(13, alt * 0.17), semC ? COR.laranja : COR.cinza);
      const usadas = new Set(res.cards5), cw = (alt - 12) / RATIO;
      ordenar(fim.conq[i]).forEach((c, j) => {
        s += carta(c.key(), 520 + j * (cw + 10), y + alt / 2, cw, { glow: usadas.has(c) ? 'dourado' : null, sombra: false });
      });
      if (usadas.has(fim.table)) s += txt('+ carta da mesa', 520 + 5 * (cw + 10), y + alt / 2, 15, COR.dourado, true, 'ml');
    }
    s += txt('Cartas com contorno dourado formam a melhor mão.', 640, 562, 13, COR.cinza, false, 'tc');
    s += botao('Jogar novamente', 410, 582, 220, 50, 'jogar', { primario: true, size: 18 });
    s += botao('Menu principal', 650, 582, 220, 50, 'menu', { size: 18 });
    s += txt(`Semente: ${this.semente}`, 8, 636, 11, COR.cinzaEsc, false, 'bl');
    return s;
  }

  telaAjuda() {
    const dev = (this.estado === 'jogo' ? this.modoPartida : this.modo) === 'developing';
    let s = '<div class="escurece" style="background:rgba(0,0,0,0.75)"></div>';
    s += painel(60, 20, 1160, 600, COR.dourado, 0.97);
    s += txt('Como jogar', 640, 30, 28, COR.dourado, true, 'tc');
    const sec = t => `<div class="sec">${esc(t)}</div>`, par = t => `<p>${esc(t)}</p>`;
    const c1 = sec('A RODADA')
      + par('1. Cada jogador pode baixar 1 habilidade (oculta) e joga 1 carta na vaza. Não é obrigatório seguir o naipe.')
      + par('2. As habilidades são reveladas e resolvidas do menor para o maior número.')
      + par('3. Vence a vaza o naipe mais forte; empate: maior número; depois mais naipes.')
      + par('4. Draft: o vencedor separa 1 carta para o próximo monte e conquista 1; os demais conquistam em sentido horário; o último conquista 1 e escolhe a nova carta da mesa.')
      + (dev
        ? par('5. Modo developing: cada jogador começa com 8 cartas e NÃO compra por rodada. Após 4 rodadas, adiciona 1 carta da mão às conquistadas; quem ficar sem cartas joga com as conquistadas + carta da mesa.')
        : par('5. Todos compram 1 carta. Após 4 rodadas, cada um adiciona 1 carta da mão às conquistadas e forma a melhor mão de 5 com elas e a carta da mesa.'))
      + sec('NAIPES')
      + par('O naipe CLARO é o mais forte. A carta da mesa leva o seu naipe mais fraco para a posição mais forte. Incolores assumem o naipe da carta da mesa na vaza.')
      + sec('HABILIDADES') + [0, 2, 4, 6, 8].map(k => par(`${k}/${k + 1}: ${HAB[k]}`)).join('');
    s += bloco(c1, 96, 76, 640, 14.5, COR.branco, 'line-height:1.35');
    const c2 = sec('COMBINAÇÕES (da mais forte para a mais fraca)')
      + this.scorer.order.map((c, i) => par(`${i + 1}. ${COMBO_LABELS[c]}`)).join('')
      + par(`${this.scorer.order.length + 1}. Nenhuma combinação (vale a carta mais alta)`)
      + `<p style="color:${COR.cinza}">Sequências não dão a volta (8-9-0 não vale).</p>`;
    s += bloco(c2, 790, 76, 400, 14.5, COR.branco, 'line-height:1.35');
    s += botao('Fechar', 540, 556, 200, 48, 'fechar', { primario: true, size: 18 });
    return s;
  }

  telaPausa() {
    let s = '<div class="escurece" style="background:rgba(0,0,0,0.65)"></div>';
    s += painel(460, 170, 360, 300, COR.dourado, 0.97);
    s += txt('Pausa', 640, 190, 30, COR.dourado, true, 'tc');
    s += botao('Continuar jogando', 500, 252, 280, 54, 'fechar', { primario: true, size: 18 });
    s += botao('Menu principal', 500, 320, 280, 54, 'menu', { size: 18 });
    s += botao('Como jogar', 500, 388, 280, 54, 'ajuda', { size: 18 });
    return s;
  }

  telaErro() {
    let s = txt('Ocorreu um erro na partida', 640, 40, 28, COR.vermelho, true, 'tc');
    s += txt('Copie a mensagem abaixo e envie para correção.', 640, 80, 15, COR.cinza, false, 'tc');
    s += bloco(esc(this.erro).replace(/\n/g, '<br>'), 100, 120, 1080, 12, COR.branco, 'height:400px;overflow:auto;user-select:text;font-family:monospace;pointer-events:auto');
    s += botao('Menu principal', 540, 560, 200, 50, 'menu', { primario: true });
    return s;
  }
}

function iniciar(stage) { return new App(stage); }

return { iniciar };
})();
window.rafazas = __M['app'].iniciar(document.getElementById('palco'));
})();
