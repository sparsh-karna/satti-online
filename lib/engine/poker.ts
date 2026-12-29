import { SUITS, type Card } from "../game";
import { shuffle, type Diff, type Rng } from "./core";

export type Variant = "holdem" | "pineapple" | "fruit";
export type PokerCfg = { sb: number; bb: number; stack: number; cur?: string };
export const CURRENCIES = ["$", "₹", "€", "£", ""];
export const BLINDS: [number, number][] = [[5, 10], [10, 20], [25, 50], [50, 100], [100, 200]];
export const STACKS = [500, 1000, 2000, 5000, 10000];
export const DEFAULT_CFG: PokerCfg = { sb: 10, bb: 20, stack: 2000, cur: "$" };
const PER: Record<Variant, number> = { holdem: 2, pineapple: 3, fruit: 6 };

/* ───────────── hand evaluation (ace = 14) ───────────── */
const K = 15 ** 5;
export function eval5(c: Card[]): number {
  const r = c.map(x => x.rank).sort((a, b) => b - a), flush = c.every(x => x.suit === c[0].suit);
  const cnt = new Map<number, number>(); r.forEach(x => cnt.set(x, (cnt.get(x) ?? 0) + 1));
  const g = [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]), shape = g.map(x => x[1]).join(""), ranks = g.map(x => x[0]);
  const u = [...cnt.keys()].sort((a, b) => b - a); let sh = 0;
  if (u.length === 5) { if (u[0] - u[4] === 4) sh = u[0]; else if (u[0] === 14 && u[1] === 5) sh = 5; } // A-2-3-4-5 wheel
  let cat = 0, k = r;
  if (sh && flush) { cat = 8; k = [sh]; } else if (shape === "41") { cat = 7; k = ranks; } else if (shape === "32") { cat = 6; k = ranks; }
  else if (flush) cat = 5; else if (sh) { cat = 4; k = [sh]; } else if (shape === "311") { cat = 3; k = ranks; }
  else if (shape === "221") { cat = 2; k = ranks; } else if (shape === "2111") { cat = 1; k = ranks; }
  let s = cat; for (let i = 0; i < 5; i++) s = s * 15 + (k[i] ?? 0); return s;
}
export function eval7(cs: Card[]): number {
  let best = 0; const n = cs.length;
  const pick = (start: number, chosen: Card[]) => {
    if (chosen.length === 5) { const v = eval5(chosen); if (v > best) best = v; return; }
    for (let i = start; i <= n - (5 - chosen.length); i++) { chosen.push(cs[i]); pick(i + 1, chosen); chosen.pop(); }
  };
  pick(0, []); return best;
}
const RN: Record<number, string> = { 14: "Ace", 13: "King", 12: "Queen", 11: "Jack", 10: "Ten", 9: "Nine", 8: "Eight", 7: "Seven", 6: "Six", 5: "Five", 4: "Four", 3: "Three", 2: "Two" };
const pl = (r: number) => (r === 6 ? "Sixes" : `${RN[r]}s`);
export function describe(score: number): string {
  const d = [0, 1, 2, 3, 4, 5].map(i => Math.floor(score / 15 ** (5 - i)) % 15), cat = Math.floor(score / K), [a, b] = [d[1], d[2]];
  return ["High card " + RN[a], `Pair of ${pl(a)}`, `Two pair, ${pl(a)} and ${pl(b)}`, `Three ${pl(a)}`, `Straight, ${RN[a]} high`, `Flush, ${RN[a]} high`,
    `Full house, ${pl(a)} full of ${pl(b)}`, `Four ${pl(a)}`, a === 14 ? "Royal flush" : `Straight flush, ${RN[a]} high`][cat];
}
const fullDeck = (): Card[] => SUITS.flatMap(suit => Array.from({ length: 13 }, (_, i) => ({ suit, rank: i + 2 })));
const ck = (c: Card) => c.suit + c.rank;

/** Monte-Carlo chance to win (ties split) against `opps` random hands. */
export function equity(hole: Card[], board: Card[], opps: number, samples: number, rng: Rng): number {
  const used = new Set([...hole, ...board].map(ck)), rest = fullDeck().filter(c => !used.has(ck(c))), bn = 5 - board.length, need = bn + 2 * Math.max(opps, 1);
  let w = 0;
  for (let s = 0; s < samples; s++) {
    const a = rest.slice(); for (let j = 0; j < need; j++) { const x = j + rng(a.length - j); [a[j], a[x]] = [a[x], a[j]]; }
    const full = [...board, ...a.slice(0, bn)], mine = eval7([...hole, ...full]); let lost = false, ties = 0;
    for (let o = 0; o < Math.max(opps, 1) && !lost; o++) { const sc = eval7([a[bn + 2 * o], a[bn + 2 * o + 1], ...full]); if (sc > mine) lost = true; else if (sc === mine) ties++; }
    if (!lost) w += 1 / (ties + 1);
  }
  return w / samples;
}
/** Chen-style starting-hand score for two cards. */
export function chen(a: Card, b: Card): number {
  const pts = (r: number) => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r / 2), hi = Math.max(a.rank, b.rank), lo = Math.min(a.rank, b.rank);
  let s = pts(hi); if (a.rank === b.rank) return Math.max(5, s * 2);
  if (a.suit === b.suit) s += 2; const gap = hi - lo - 1; s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5; if (gap <= 1 && hi < 12) s += 1; return s;
}
const PARTS: number[][][] = (() => { // all 15 ways to split six cards into three pairs
  const out: number[][][] = [];
  for (let b = 1; b < 6; b++) { const rest = [1, 2, 3, 4, 5].filter(x => x !== b);
    for (let c = 1; c < 4; c++) { const p = [[0, b], [rest[0], rest[c]], rest.filter((_, i) => i !== 0 && i !== c)]; out.push(p); } }
  return out;
})();

/* ───────────── state ───────────── */
export type Result = { won: number[]; hands: (string | null)[]; shown: (Card[] | null)[]; uncontested: boolean; pots: { amount: number; winners: number[] }[]; text: string };
export type PokerData = {
  variant: Variant; cfg: PokerCfg; n: number; stacks: number[]; bets: number[]; totalIn: number[]; folded: boolean[]; allIn: boolean[]; inHand: boolean[]; acted: boolean[]; pending: boolean[];
  hole: Card[][]; pairs: Card[][][]; board: Card[]; deck: Card[]; acts: string[]; dealer: number; sbSeat: number; bbSeat: number;
  phase: "pair" | "discard" | "bet" | "handOver" | "gameOver"; street: number; turn: number; currentBet: number; minRaise: number;
  handNo: number; dealId: number; dealOrder: number[]; result: Result | null; winner: number | null;
};
export type Ctx = { bots: (Diff | undefined)[]; rng: Rng };
const STREETS = ["PRE-FLOP", "FLOP", "TURN", "RIVER"];
export const streetName = (s: number) => STREETS[s];

const nextWhere = (d: PokerData, from: number, f: (i: number) => boolean) => { for (let k = 1; k <= d.n; k++) { const i = (from + k) % d.n; if (f(i)) return i; } return from; };
const aliveIdx = (d: PokerData) => d.folded.map((f, i) => (f ? -1 : i)).filter(i => i >= 0);
const put = (d: PokerData, i: number, amt: number) => { const p = Math.min(d.stacks[i], amt); d.stacks[i] -= p; d.bets[i] += p; d.totalIn[i] += p; if (d.stacks[i] === 0) d.allIn[i] = true; return p; };

export function pokerNew(variant: Variant, bots: (Diff | undefined)[], cfg: PokerCfg, rng: Rng): PokerData {
  const n = bots.length, z = <T,>(v: T) => Array.from({ length: n }, () => v);
  const d: PokerData = { variant, cfg, n, stacks: z(cfg.stack), bets: z(0), totalIn: z(0), folded: z(false), allIn: z(false), inHand: z(true), acted: z(false), pending: z(false),
    hole: z([] as Card[]).map(() => []), pairs: z([] as Card[][]).map(() => []), board: [], deck: [], acts: z(""), dealer: rng(n), sbSeat: 0, bbSeat: 0, phase: "bet", street: 0, turn: 0,
    currentBet: 0, minRaise: cfg.bb, handNo: 0, dealId: 0, dealOrder: [], result: null, winner: null };
  startHand(d, { bots, rng }); return d;
}
function startHand(d: PokerData, c: Ctx) {
  const n = d.n, live = d.stacks.map(s => s > 0), liveN = live.filter(Boolean).length;
  d.handNo++; d.dealId++; if (d.handNo > 1) d.dealer = nextWhere(d, d.dealer, i => live[i]); else while (!live[d.dealer]) d.dealer = (d.dealer + 1) % n;
  Object.assign(d, { bets: Array(n).fill(0), totalIn: Array(n).fill(0), folded: live.map(l => !l), allIn: Array(n).fill(false), inHand: live, acted: Array(n).fill(false),
    pending: Array(n).fill(false), hole: Array.from({ length: n }, () => []), pairs: Array.from({ length: n }, () => []), board: [], acts: Array(n).fill(""), street: 0, result: null });
  d.sbSeat = liveN === 2 ? d.dealer : nextWhere(d, d.dealer, i => live[i]); d.bbSeat = nextWhere(d, d.sbSeat, i => live[i]);
  put(d, d.sbSeat, d.cfg.sb); put(d, d.bbSeat, d.cfg.bb); d.acts[d.sbSeat] = `SB ${d.bets[d.sbSeat]}`; d.acts[d.bbSeat] = `BB ${d.bets[d.bbSeat]}`;
  d.currentBet = Math.max(...d.bets); d.minRaise = d.cfg.bb; d.deck = shuffle(fullDeck(), c.rng);
  d.dealOrder = []; for (let k = 1; k <= n; k++) { const i = (d.dealer + k) % n; if (live[i]) d.dealOrder.push(i); }
  for (let r = 0; r < PER[d.variant]; r++) for (const i of d.dealOrder) d.hole[i].push(d.deck.pop()!);
  if (d.variant === "holdem") { enterBetting(d, c); return; }
  d.phase = d.variant === "fruit" ? "pair" : "discard"; d.pending = live.slice(); settle(d, c);
}

/** Bots decide pair/discard steps instantly; a phase ends once nobody is pending. */
function settle(d: PokerData, c: Ctx) {
  if (d.phase !== "pair" && d.phase !== "discard") return;
  d.pending.forEach((p, i) => { if (p && c.bots[i]) autoChoose(d, i, c.bots[i]!, c.rng); });
  if (!d.pending.some(Boolean)) enterBetting(d, c);
}
function enterBetting(d: PokerData, c: Ctx) {
  const can = d.stacks.map((_, i) => !d.folded[i] && !d.allIn[i]), list = can.map((x, i) => (x ? i : -1)).filter(i => i >= 0);
  d.acted = Array(d.n).fill(false);
  if (list.length === 0 || (list.length === 1 && d.bets[list[0]] >= d.currentBet)) { closeRound(d, c); return; }
  d.phase = "bet"; d.turn = nextWhere(d, d.street === 0 ? d.bbSeat : d.dealer, i => can[i]);
}
function closeRound(d: PokerData, c: Ctx) {
  d.bets.fill(0); d.currentBet = 0; d.minRaise = d.cfg.bb; d.acts.fill("");
  if (d.street === 3) { showdown(d); return; }
  d.street++; const k = d.street === 1 ? 3 : 1; for (let j = 0; j < k; j++) d.board.push(d.deck.pop()!);
  if (d.variant === "fruit" && d.street < 3) { d.phase = "discard"; d.pending = d.folded.map(f => !f); settle(d, c); return; }
  enterBetting(d, c);
}
function afterAction(d: PokerData, i: number, c: Ctx) {
  const alive = aliveIdx(d); if (alive.length === 1) { award(d, alive[0]); return; }
  const need = (j: number) => !d.folded[j] && !d.allIn[j] && (!d.acted[j] || d.bets[j] !== d.currentBet);
  if (d.stacks.some((_, j) => need(j))) d.turn = nextWhere(d, i, need); else closeRound(d, c);
}

/* ───────────── pots & showdown ───────────── */
function finish(d: PokerData, r: Result) {
  d.result = r; d.stacks.forEach((_, i) => { d.stacks[i] += r.won[i]; });
  const live = d.stacks.map((s, i) => (s > 0 ? i : -1)).filter(i => i >= 0);
  if (live.length <= 1) { d.phase = "gameOver"; d.winner = live[0] ?? null; } else d.phase = "handOver";
}
function award(d: PokerData, w: number) {
  const total = d.totalIn.reduce((a, b) => a + b, 0), won = Array(d.n).fill(0); won[w] = total;
  finish(d, { won, hands: Array(d.n).fill(null), shown: Array(d.n).fill(null), uncontested: true, pots: [{ amount: total, winners: [w] }], text: "Everyone else folded" });
}
export function sidePots(totalIn: number[], alive: number[]) {
  const levels = [...new Set(alive.map(i => totalIn[i]))].sort((a, b) => a - b), pots: { amount: number; eligible: number[] }[] = []; let prev = 0;
  for (const lv of levels) {
    const amount = totalIn.reduce((s, t) => s + Math.max(0, Math.min(t, lv) - prev), 0);
    if (amount > 0) pots.push({ amount, eligible: alive.filter(i => totalIn[i] >= lv) }); prev = lv;
  }
  const extra = totalIn.reduce((s, t) => s + Math.max(0, t - prev), 0); if (extra && pots.length) pots[pots.length - 1].amount += extra;
  return pots;
}
function showdown(d: PokerData) {
  const alive = aliveIdx(d), score = new Map<number, number>(), won = Array(d.n).fill(0), pots: Result["pots"] = [];
  alive.forEach(i => score.set(i, eval7([...d.hole[i], ...d.board])));
  for (const p of sidePots(d.totalIn, alive)) {
    const best = Math.max(...p.eligible.map(i => score.get(i)!)), ws = p.eligible.filter(i => score.get(i) === best);
    ws.sort((a, b) => ((a - d.dealer - 1 + d.n) % d.n) - ((b - d.dealer - 1 + d.n) % d.n)); // odd chips go left of the dealer
    const share = Math.floor(p.amount / ws.length); let rem = p.amount - share * ws.length;
    ws.forEach(i => { won[i] += share + (rem-- > 0 ? 1 : 0); }); pots.push({ amount: p.amount, winners: ws });
  }
  const top = Math.max(...won.map((w, i) => (w > 0 && score.has(i) ? score.get(i)! : -1))), tw = alive.filter(i => won[i] > 0 && score.get(i) === top);
  finish(d, { won, hands: d.hole.map((_, i) => (score.has(i) ? describe(score.get(i)!) : null)), shown: d.hole.map((h, i) => (score.has(i) ? [...h] : null)), uncontested: false, pots,
    text: tw.length ? describe(top) : "" });
}

/* ───────────── player actions ───────────── */
export function pokerActor(d: PokerData): number | null {
  if (d.phase === "bet") return d.turn;
  if (d.phase === "pair" || d.phase === "discard") { const i = d.pending.findIndex(Boolean); return i < 0 ? null : i; }
  return null;
}
export function pokerLegal(d: PokerData, i: number) {
  const toCall = Math.min(d.currentBet - d.bets[i], d.stacks[i]), maxTo = d.bets[i] + d.stacks[i];
  return { toCall, canCheck: d.currentBet === d.bets[i], canRaise: d.stacks[i] > d.currentBet - d.bets[i], minTo: Math.min(d.currentBet + d.minRaise, maxTo), maxTo };
}
export function pokerAct(d: PokerData, i: number, m: { t: string; to?: number }, c: Ctx): string | null {
  if (d.phase !== "bet") return "No betting right now."; if (d.turn !== i) return "It is not your turn.";
  const toCall = d.currentBet - d.bets[i];
  if (m.t === "fold") { d.folded[i] = true; d.acts[i] = "FOLD"; }
  else if (m.t === "check") { if (toCall > 0) return "You must call or fold."; d.acts[i] = "CHECK"; }
  else if (m.t === "call") { if (toCall <= 0) return "Nothing to call — check instead."; const p = put(d, i, toCall); d.acts[i] = d.allIn[i] ? `ALL-IN ${d.bets[i]}` : `CALL ${p}`; }
  else if (m.t === "raise") {
    const maxTo = d.bets[i] + d.stacks[i], to = Math.floor(Number(m.to));
    if (!Number.isFinite(to) || to <= d.currentBet) return "A raise must be above the current bet.";
    if (to > maxTo) return "You do not have that many chips.";
    if (to < maxTo && to < d.currentBet + d.minRaise) return `The minimum raise is to ${d.currentBet + d.minRaise}.`;
    const was = d.currentBet, size = to - was; put(d, i, to - d.bets[i]); d.currentBet = to;
    if (size >= d.minRaise) d.minRaise = size;
    d.acted.forEach((_, j) => { if (j !== i) d.acted[j] = false; });
    d.acts[i] = d.allIn[i] ? `ALL-IN ${to}` : was === 0 ? `BET ${to}` : `RAISE ${to}`;
  } else return "Unknown move.";
  d.acted[i] = true; afterAction(d, i, c); return null;
}
export function pokerPair(d: PokerData, i: number, pairs: unknown, c: Ctx): string | null {
  if (d.phase !== "pair" || !d.pending[i]) return "You do not need to pair cards now.";
  const p = pairs as number[][];
  if (!Array.isArray(p) || p.length !== 3 || p.some(x => !Array.isArray(x) || x.length !== 2) || new Set(p.flat()).size !== 6 || p.flat().some(x => !Number.isInteger(x) || x < 0 || x > 5)) return "Split your six cards into three pairs.";
  doPair(d, i, p); settle(d, c); return null;
}
function doPair(d: PokerData, i: number, p: number[][]) { d.pairs[i] = p.map(x => x.map(k => d.hole[i][k])); d.hole[i] = d.pairs[i].flat(); d.pending[i] = false; }
export function pokerDiscard(d: PokerData, i: number, index: number, c: Ctx): string | null {
  if (d.phase !== "discard" || !d.pending[i]) return "You do not need to discard now.";
  const max = d.variant === "fruit" ? d.pairs[i].length : d.hole[i].length;
  if (!Number.isInteger(index) || index < 0 || index >= max) return "Choose what to discard.";
  doDiscard(d, i, index); settle(d, c); return null;
}
function doDiscard(d: PokerData, i: number, index: number) {
  if (d.variant === "fruit") { d.pairs[i].splice(index, 1); d.hole[i] = d.pairs[i].flat(); } else d.hole[i].splice(index, 1);
  d.pending[i] = false;
}
export function pokerNext(d: PokerData, c: Ctx): string | null {
  if (d.phase !== "handOver") return "The hand is not over yet."; startHand(d, c); return null;
}

/* ───────────── bots ───────────── */
function autoChoose(d: PokerData, i: number, diff: Diff, rng: Rng) {
  if (d.phase === "pair") {
    const h = d.hole[i], best = diff === "easy" ? PARTS[rng(PARTS.length)] : PARTS.reduce((a, b) => (sc(b) > sc(a) ? b : a));
    function sc(p: number[][]) { return p.reduce((s, [x, y]) => s + chen(h[x], h[y]), 0); }
    doPair(d, i, best); return;
  }
  if (d.variant === "pineapple") {
    const h = d.hole[i], idx = diff === "easy" ? rng(3) : [0, 1, 2].reduce((a, b) => { const o = (x: number) => h.filter((_, k) => k !== x); return chen(o(b)[0], o(b)[1]) < chen(o(a)[0], o(a)[1]) ? b : a; });
    doDiscard(d, i, idx); return;
  }
  const opps = Math.max(1, aliveIdx(d).length - 1), n = diff === "hard" ? 70 : 25;
  const e = d.pairs[i].map(p => (diff === "easy" ? chen(p[0], p[1]) + rng(6) : equity(p, d.board, opps, n, rng)));
  doDiscard(d, i, e.indexOf(Math.min(...e)));
}
function strength(d: PokerData, i: number, diff: Diff, rng: Rng): number {
  const opps = aliveIdx(d).length - 1, n = diff === "hard" ? 140 : diff === "medium" ? 45 : 14;
  const cands = d.variant === "fruit" && d.pairs[i].length ? d.pairs[i] : [d.hole[i]];
  const per = Math.max(12, Math.floor(n / cands.length));
  return Math.min(0.99, Math.max(...cands.map(h => equity(h, d.board, opps, per, rng))) + (cands.length - 1) * 0.025);
}
export function pokerBotAct(d: PokerData, i: number, diff: Diff, c: Ctx): string | null {
  const L = pokerLegal(d, i), pot = d.totalIn.reduce((a, b) => a + b, 0), noise = ((c.rng(2001) - 1000) / 1000) * (diff === "easy" ? 0.22 : diff === "medium" ? 0.09 : 0.03);
  const e = strength(d, i, diff, c.rng) + noise, odds = L.toCall / (pot + L.toCall || 1), bb = d.cfg.bb;
  const sizeTo = (f: number) => { const raw = d.currentBet + f * (pot + L.toCall), to = Math.max(L.minTo, Math.round(raw / bb) * bb); return Math.min(to, L.maxTo); };
  const th = diff === "hard" ? { bet: 0.58, raise: 0.7, m: 0.02 } : diff === "medium" ? { bet: 0.64, raise: 0.78, m: 0.05 } : { bet: 0.74, raise: 0.9, m: -0.08 };
  const bluff = diff === "hard" && c.rng(100) < 7 && L.canRaise;
  const raise = (to: number) => pokerAct(d, i, { t: "raise", to }, c);
  if (L.toCall === 0) return L.canRaise && (e > th.bet || bluff) ? raise(sizeTo(e > 0.8 ? 0.75 : 0.5)) : pokerAct(d, i, { t: "check" }, c);
  if (L.canRaise && e > th.raise && c.rng(100) < (diff === "easy" ? 20 : 75)) return raise(sizeTo(e > 0.85 ? 1 : 0.7));
  if (e > odds + th.m || (L.toCall >= d.stacks[i] * 0.6 && e > 0.45 && diff !== "easy")) return pokerAct(d, i, { t: "call" }, c);
  return pokerAct(d, i, { t: "fold" }, c);
}
/** A human's clock ran out: check if free, otherwise fold; pair/discard steps are chosen for everyone still pending. */
export function pokerTimeout(d: PokerData, c: Ctx): string | null {
  if (d.phase === "bet") return pokerAct(d, d.turn, { t: d.currentBet === d.bets[d.turn] ? "check" : "fold" }, c);
  if (d.phase === "pair" || d.phase === "discard") { d.pending.forEach((p, i) => { if (p) autoChoose(d, i, "medium", c.rng); }); if (!d.pending.some(Boolean)) enterBetting(d, c); return null; }
  return "Nothing to time out.";
}

/* ───────────── what a player may see ───────────── */
export function pokerPublic(d: PokerData, seats: { id: string; name: string; bot?: Diff }[], me: number) {
  const over = d.phase === "handOver" || d.phase === "gameOver", pot = d.totalIn.reduce((a, b) => a + b, 0);
  const actor = pokerActor(d);
  return {
    variant: d.variant, cfg: d.cfg, phase: d.phase, street: d.street, streetName: STREETS[d.street], dealer: d.dealer, sbSeat: d.sbSeat, bbSeat: d.bbSeat, turn: d.phase === "bet" ? d.turn : -1,
    pot, currentBet: d.currentBet, minRaise: d.minRaise, board: d.board, handNo: d.handNo, dealId: d.dealId, dealOrder: d.dealOrder, per: PER[d.variant], winner: d.winner,
    result: d.result, actor,
    players: seats.map((s, i) => ({ id: s.id, name: s.name, bot: s.bot, stack: d.stacks[i], bet: d.bets[i], folded: d.folded[i] && d.inHand[i], allIn: d.allIn[i] && !d.folded[i], inHand: d.inHand[i], act: d.acts[i],
      out: d.stacks[i] === 0 && (!d.inHand[i] || over), cards: d.folded[i] ? 0 : d.hole[i].length, pairsLeft: d.variant === "fruit" ? d.pairs[i].length : 0, pending: d.pending[i],
      shown: over && d.result ? d.result.shown[i] : null, hand: over && d.result ? d.result.hands[i] : null, won: d.result?.won[i] ?? 0 })),
    mine: me < 0 ? null : { hole: d.hole[me], pairs: d.pairs[me], pending: d.pending[me], legal: d.phase === "bet" && d.turn === me ? pokerLegal(d, me) : null },
  };
}
