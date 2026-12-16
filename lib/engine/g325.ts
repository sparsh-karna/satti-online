import { SUITS, type Card, type Suit } from "../game";
import { shuffle, type Diff, type Rng, type Seat } from "./core";

export type Play = { seat: number; card: Card };
export type G325 = {
  round: number; targets: number[]; phase: "trump" | "exchange" | "play" | "roundEnd";
  hands: Card[][]; trump: Suit | null; chooser: number; turn: number;
  trick: Play[]; lastTrick: { plays: Play[]; winner: number } | null;
  won: number[]; trickNo: number; played: Card[];
  units: { over: number; under: number }[]; lastSwap: { over: number; under: number } | null;
  history: { round: number; targets: number[]; won: number[]; delta: number[] }[];
  roundsWon: number[]; net: number[]; dealId: number;
};
export type Move = { type: "trump"; suit: Suit } | { type: "give"; card: Card; index: number } | { type: "play"; card: Card };
const same = (a: Card, b: Card) => a.suit === b.suit && a.rank === b.rank;
/** A K Q J 10 9 8 in all four suits, plus the 7♠ and 7♥ = 30 cards. Ace = 14. */
export const deck325 = (): Card[] => [...SUITS.flatMap(suit => [14, 13, 12, 11, 10, 9, 8].map(rank => ({ suit, rank }))), { suit: "S" as Suit, rank: 7 }, { suit: "H" as Suit, rank: 7 }];

/** Over-performers swap with under-performers; units pair them off by excess/shortfall. */
export function exchangeUnits(delta: number[]) {
  const over = delta.map((v, s) => ({ s, n: Math.max(v, 0) })).filter(x => x.n > 0);
  const under = delta.map((v, s) => ({ s, n: Math.max(-v, 0) })).filter(x => x.n > 0);
  const units: { over: number; under: number }[] = [];
  for (const o of over) for (const u of under) { const x = Math.min(o.n, u.n); for (let k = 0; k < x; k++) units.push({ over: o.s, under: u.s }); o.n -= x; u.n -= x; }
  return units;
}
function deal(d: G325, rng: Rng) {
  const deck = shuffle(deck325(), rng);
  d.hands = [0, 1, 2].map(i => deck.slice(i * 10, i * 10 + 10));
  d.trump = null; d.chooser = d.targets.indexOf(5); d.turn = d.chooser; d.trick = []; d.lastTrick = null;
  d.won = [0, 0, 0]; d.trickNo = 0; d.played = []; d.phase = "trump"; d.lastSwap = null; d.dealId++;
}
export function g325New(rng: Rng): G325 {
  const d: G325 = { round: 1, targets: shuffle([3, 2, 5], rng), phase: "trump", hands: [], trump: null, chooser: 0, turn: 0, trick: [], lastTrick: null, won: [0, 0, 0], trickNo: 0, played: [], units: [], lastSwap: null, history: [], roundsWon: [0, 0, 0], net: [0, 0, 0], dealId: 0 };
  deal(d, rng); return d;
}
export function g325NextRound(d: G325, rng: Rng): string | null {
  if (d.phase !== "roundEnd") return "The round is not over yet.";
  d.targets = [d.targets[2], d.targets[0], d.targets[1]]; // targets move one seat clockwise
  d.round++; deal(d, rng); d.units = exchangeUnits(d.history[d.history.length - 1].delta); return null;
}
export function trickWinner(trick: Play[], trump: Suit | null): number {
  let best = trick[0];
  for (const p of trick.slice(1)) {
    const bt = best.card.suit === trump, pt = p.card.suit === trump;
    if (pt && !bt) best = p;
    else if (pt === bt && p.card.suit === best.card.suit && p.card.rank > best.card.rank) best = p;
  }
  return best.seat;
}
export function g325Legal(d: G325, i: number): Card[] {
  if (d.phase !== "play" || d.turn !== i) return [];
  const h = d.hands[i];
  if (!d.trick.length) return h;
  const f = h.filter(c => c.suit === d.trick[0].card.suit);
  return f.length ? f : h;
}
export function g325Trump(d: G325, i: number, suit: Suit): string | null {
  if (d.phase !== "trump") return "Trump has already been chosen.";
  if (i !== d.chooser) return "Only the player with target 5 chooses trump.";
  if (!SUITS.includes(suit)) return "Pick a suit.";
  d.trump = suit; d.phase = d.units.length ? "exchange" : "play"; d.turn = d.chooser; return null;
}
/** One swap: the over-performer chooses a card to give and blindly takes the card at `index` of the under-performer's hand. */
export function g325Give(d: G325, i: number, card: Card, index: number): string | null {
  if (d.phase !== "exchange") return "No exchange is in progress.";
  const u = d.units[0];
  if (u.over !== i) return "It is not your exchange.";
  const k = d.hands[i].findIndex(c => same(c, card));
  if (k < 0) return "That card is not in your hand.";
  if (!Number.isInteger(index) || index < 0 || index >= d.hands[u.under].length) return "Pick one of the face-down cards.";
  const [taken] = d.hands[u.under].splice(index, 1);
  const [given] = d.hands[i].splice(k, 1);
  d.hands[i].push(taken); d.hands[u.under].push(given);
  d.lastSwap = { over: u.over, under: u.under }; d.units.shift();
  if (!d.units.length) { d.phase = "play"; d.turn = d.chooser; }
  return null;
}
export function g325Play(d: G325, i: number, card: Card): string | null {
  if (d.phase !== "play") return "Cards cannot be played right now.";
  if (d.turn !== i) return "It is not your turn.";
  const k = d.hands[i].findIndex(c => same(c, card));
  if (k < 0) return "That card is not in your hand.";
  if (!g325Legal(d, i).some(c => same(c, card))) return "You must follow the leading suit.";
  const [c] = d.hands[i].splice(k, 1);
  d.trick.push({ seat: i, card: c }); d.played.push(c);
  if (d.trick.length < 3) { d.turn = (i + 1) % 3; return null; }
  const w = trickWinner(d.trick, d.trump);
  d.won[w]++; d.lastTrick = { plays: d.trick, winner: w }; d.trick = []; d.trickNo++; d.turn = w;
  if (d.trickNo === 10) {
    const delta = d.won.map((v, s) => v - d.targets[s]), max = Math.max(...delta);
    d.history.push({ round: d.round, targets: [...d.targets], won: [...d.won], delta });
    delta.forEach((v, s) => { d.net[s] += v; if (max > 0 && v === max) d.roundsWon[s]++; });
    d.phase = "roundEnd";
  }
  return null;
}
export function g325Actor(d: G325): number | null {
  return d.phase === "trump" ? d.chooser : d.phase === "exchange" ? d.units[0].over : d.phase === "play" ? d.turn : null;
}
const low = (a: Card, b: Card) => a.rank - b.rank;
export function g325Bot(d: G325, i: number, diff: Diff, rng: Rng): Move {
  const hand = d.hands[i];
  if (d.phase === "trump") {
    const first = hand.slice(0, 5);
    const val = (s: Suit) => { const c = first.filter(x => x.suit === s); return diff === "hard" ? c.length * 3 + c.reduce((t, x) => t + Math.max(0, x.rank - 10), 0) : c.length * 100 + c.reduce((t, x) => t + x.rank, 0); };
    if (diff === "easy") return { type: "trump", suit: SUITS[rng(4)] };
    return { type: "trump", suit: [...SUITS].sort((a, b) => val(b) - val(a))[0] };
  }
  if (d.phase === "exchange") {
    const index = rng(d.hands[d.units[0].under].length);
    if (diff === "easy") return { type: "give", card: hand[rng(hand.length)], index };
    const count = (s: Suit) => hand.filter(c => c.suit === s).length;
    const order = diff === "medium" ? [...hand].sort(low)
      : [...hand].sort((a, b) => Number(a.suit === d.trump) - Number(b.suit === d.trump) || count(a.suit) - count(b.suit) || low(a, b));
    return { type: "give", card: order[0], index };
  }
  const L = g325Legal(d, i);
  if (diff === "easy") return { type: "play", card: L[rng(L.length)] };
  const wins = (c: Card) => trickWinner([...d.trick, { seat: i, card: c }], d.trump) === i;
  const count = (s: Suit) => hand.filter(c => c.suit === s).length;
  const dump = () => [...L].sort((a, b) => Number(a.suit === d.trump) - Number(b.suit === d.trump) || low(a, b) || count(a.suit) - count(b.suit))[0];
  const high = (a: Card, b: Card) => b.rank - a.rank;
  if (diff === "medium") {
    if (!d.trick.length) return { type: "play", card: [...L].sort((a, b) => Number(a.suit === d.trump) - Number(b.suit === d.trump) || high(a, b))[0] };
    const w = L.filter(wins).sort((a, b) => Number(a.suit === d.trump) - Number(b.suit === d.trump) || low(a, b));
    return { type: "play", card: w[0] ?? dump() };
  }
  // hard: card counting. unseen = cards not in my hand, not yet played, not on the table.
  const seen = [...hand, ...d.played, ...d.trick.map(p => p.card)];
  const unseen = deck325().filter(c => !seen.some(s => same(s, c)));
  const boss = (c: Card) => !unseen.some(u => u.suit === c.suit && u.rank > c.rank);
  if (!d.trick.length) {
    const bosses = L.filter(boss).sort((a, b) => Number(a.suit === d.trump) - Number(b.suit === d.trump) || count(b.suit) - count(a.suit));
    if (bosses.length) return { type: "play", card: bosses[0] };
    const nonTrump = L.filter(c => c.suit !== d.trump);
    const pool = nonTrump.length ? nonTrump : L;
    return { type: "play", card: [...pool].sort((a, b) => count(a.suit) - count(b.suit) || low(a, b))[0] };
  }
  const w = L.filter(wins).sort((a, b) => Number(a.suit === d.trump) - Number(b.suit === d.trump) || low(a, b));
  const last = d.trick.length === 2;
  const sure = w.find(boss);
  return { type: "play", card: (!last && sure) ? sure : w[0] ?? dump() };
}
export function g325Public(d: G325, seats: Seat[], me: number) {
  const mine = d.hands[me];
  return {
    round: d.round, targets: d.targets, phase: d.phase, trump: d.trump, chooser: d.chooser, turn: d.turn,
    trick: d.trick, lastTrick: d.lastTrick, trickNo: d.trickNo, history: d.history, dealId: d.dealId,
    exchange: d.phase === "exchange" ? { over: d.units[0].over, under: d.units[0].under, left: d.units.length, underCount: d.hands[d.units[0].under].length } : null,
    lastSwap: d.lastSwap,
    players: seats.map((s, i) => ({ id: s.id, name: s.name, bot: s.bot, cardsLeft: d.hands[i].length, target: d.targets[i], won: d.won[i], roundsWon: d.roundsWon[i], net: d.net[i] })),
    hand: d.phase === "trump" && me === d.chooser ? mine.slice(0, 5) : mine, // the target-5 player sees only 5 cards until trump is chosen
    playable: g325Legal(d, me),
  };
}
