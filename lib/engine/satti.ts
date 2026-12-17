import { calculateClear, cardScore, isLegalCard, SUITS, type Announcement, type Board, type Card, type GameState } from "../game";
import { shuffle, type Diff, type Rng, type Seat, type Voided } from "./core";

export type SattiData = {
  phase: "playing" | "handOver" | "gameOver";
  hands: Card[][]; board: Board; turn: number; scores: number[];
  winner: string | null; lastMove: { playerId: string; card: Card } | null;
  activity: Announcement[]; announced: Record<string, number>;
  handsPlayed: number; totalHands: number; mustSeven: boolean; dealId: number; seq: number; voided: Voided[];
};
const emptyBoard = (): Board => ({ S: [], H: [], D: [], C: [] });
const same = (a: Card, b: Card) => a.suit === b.suit && a.rank === b.rank;

function deal(d: SattiData, n: number, rng: Rng) {
  d.voided = [];
  for (;;) { // a hand with 3 or more kings voids the deal: shuffle and deal again
    const deck = shuffle(SUITS.flatMap(suit => Array.from({ length: 13 }, (_, k) => ({ suit, rank: k + 1 }))), rng);
    d.hands = Array.from({ length: n }, (_, i) => deck.filter((_, k) => k % n === i));
    const seat = d.hands.findIndex(h => h.filter(c => c.rank === 13).length >= 3);
    if (seat < 0) break;
    d.voided.push({ seat, count: d.hands[seat].filter(c => c.rank === 13).length, post: false });
  }
  d.board = emptyBoard(); d.mustSeven = true; d.winner = null; d.lastMove = null; d.announced = {}; d.phase = "playing"; d.dealId++;
  d.turn = Math.max(0, d.hands.findIndex(h => h.some(c => c.suit === "H" && c.rank === 7)));
}
export function sattiNew(n: number, rng: Rng): SattiData {
  const d: SattiData = { phase: "playing", hands: [], board: emptyBoard(), turn: 0, scores: Array(n).fill(0), winner: null, lastMove: null, activity: [], announced: {}, handsPlayed: 0, totalHands: n, mustSeven: true, dealId: 0, seq: 0, voided: [] };
  deal(d, n, rng); return d;
}
export const sattiLegal = (d: SattiData, i: number): Card[] =>
  d.hands[i].filter(c => (d.mustSeven ? c.suit === "H" && c.rank === 7 : isLegalCard(c, d.board)));

function announce(d: SattiData, seats: Seat[], rev: number) {
  d.hands.forEach((h, i) => {
    if (!h.length || h.length > 3) return;
    const clear = calculateClear(h, d.board);
    if (d.announced[seats[i].id] === clear) return; // never repeat an unchanged count
    d.announced[seats[i].id] = clear;
    d.activity = [...d.activity, { id: `${d.dealId}-${++d.seq}`, playerId: seats[i].id, clear, revision: rev,
      text: `${seats[i].name.toUpperCase()} HAS ${clear} CARD${clear === 1 ? "" : "S"} CLEAR!` }].slice(-20);
  });
}
export function sattiPlay(d: SattiData, seats: Seat[], i: number, card: Card, rev: number): string | null {
  if (d.phase !== "playing") return "The hand is not in progress.";
  if (d.turn !== i) return "It is not your turn.";
  const k = d.hands[i].findIndex(c => same(c, card));
  if (k < 0) return "That card is not in your hand.";
  if (!sattiLegal(d, i).some(c => same(c, card))) return d.mustSeven ? "The first card must be the 7 of Hearts." : "That card cannot be placed yet.";
  d.hands[i].splice(k, 1);
  d.board[card.suit] = [...d.board[card.suit], { suit: card.suit, rank: card.rank }].sort((a, b) => a.rank - b.rank);
  d.mustSeven = false; d.lastMove = { playerId: seats[i].id, card: { suit: card.suit, rank: card.rank } };
  if (!d.hands[i].length) {
    d.hands.forEach((h, j) => { if (j !== i) d.scores[j] += h.reduce((s, c) => s + cardScore(c.rank), 0); });
    d.handsPlayed++; d.winner = seats[i].id; d.phase = "handOver";
    if (d.handsPlayed >= d.totalHands) { d.phase = "gameOver"; d.winner = seats[d.scores.indexOf(Math.min(...d.scores))].id; }
    return null;
  }
  d.turn = (i + 1) % seats.length; announce(d, seats, rev); return null;
}
export function sattiPass(d: SattiData, i: number): string | null {
  if (d.phase !== "playing") return "The hand is not in progress.";
  if (d.turn !== i) return "It is not your turn.";
  if (sattiLegal(d, i).length) return "You have a legal card and must play it.";
  d.turn = (i + 1) % d.hands.length; return null;
}
export function sattiNext(d: SattiData, rng: Rng): string | null {
  if (d.phase !== "handOver") return "There is no next hand to deal.";
  deal(d, d.hands.length, rng); return null;
}
/** easy: random legal card. medium: dump the highest-scoring legal card. hard: keep the most of my hand playable (max CLEAR), dump points, keep 7s as blockers. */
export function sattiBot(d: SattiData, i: number, diff: Diff, rng: Rng): Card | null {
  const l = sattiLegal(d, i);
  if (!l.length) return null;
  if (diff === "easy") return l[rng(l.length)];
  if (diff === "medium") return [...l].sort((a, b) => b.rank - a.rank)[0];
  // hard: (1) keep my own cards chainable (CLEAR), (2) don't hand opponents a new playable card
  // (a freshly exposed neighbour only helps others when I don't hold it myself), (3) dump points early,
  // (4) hold back 7s that would open a suit for everyone. Blocking matters more the closer an opponent is to going out.
  const minOpp = Math.min(...d.hands.filter((_, j) => j !== i).map(h => h.length));
  const urgency = minOpp <= 3 ? 2 : 1;
  const mine = (suit: string, rank: number) => d.hands[i].some(x => x.suit === suit && x.rank === rank);
  let best = l[0], bs = -Infinity;
  for (const c of l) {
    const rest = d.hands[i].filter(x => !same(x, c));
    const b2 = { ...d.board, [c.suit]: [...d.board[c.suit], c] } as Board;
    const opening = d.board[c.suit].length === 0;
    const exposed = (opening ? [c.rank - 1, c.rank + 1] : c.rank < d.board[c.suit][0].rank ? [c.rank - 1] : [c.rank + 1])
      .filter(r => r >= 1 && r <= 13 && !mine(c.suit, r)).length;
    const s = calculateClear(rest, b2) * 40 - exposed * 25 * urgency + c.rank * 3 - (opening ? 12 : 0);
    if (s > bs) { bs = s; best = c; }
  }
  return best;
}
export function sattiActor(d: SattiData): number | null { return d.phase === "playing" ? d.turn : null; }
export function sattiPublic(d: SattiData, seats: Seat[], me: number): GameState {
  const playing = d.phase === "playing";
  return {
    players: seats.map((s, i) => ({ id: s.id, name: s.name, bot: s.bot, cardsLeft: d.hands[i].length, score: d.scores[i],
      clear: playing ? calculateClear(d.hands[i], d.board) : 0,
      ...(i === me ? { hand: d.hands[i], playableCards: playing ? sattiLegal(d, i) : [] } : {}) })),
    board: d.board, turn: d.turn, status: playing ? "playing" : "finished", winner: d.winner, lastMove: d.lastMove,
    activity: d.activity, handsPlayed: d.handsPlayed, totalHands: d.totalHands, mustPlaySevenHearts: d.mustSeven, dealId: d.dealId, voided: d.voided,
  };
}
