import { sattiNew, sattiNext, sattiPlay, sattiPass, sattiBot, type SattiData } from "../lib/engine/satti";
import { g325New, g325NextRound, g325Bot, g325Trump, g325Give, g325Play, type G325 } from "../lib/engine/g325";
import type { Diff, Seat } from "../lib/engine/core";
let s = Number(process.env.SEED ?? 7);
const rng = (n: number) => { s = (s * 1664525 + 1013904223) >>> 0; return (s >>> 8) % n; };
const mk = (diffs: Diff[]): Seat[] => diffs.map((d, i) => ({ id: `p${i}`, name: `P${i}`, secretHash: "", bot: d }));

function satti(diffs: Diff[]) {
  const seats = mk(diffs), d: SattiData = sattiNew(seats.length, rng);
  while (d.phase !== "gameOver") {
    if (d.phase === "handOver") { sattiNext(d, rng); continue; }
    const c = sattiBot(d, d.turn, diffs[d.turn], rng);
    const e = c ? sattiPlay(d, seats, d.turn, c, 0) : sattiPass(d, d.turn); if (e) throw new Error(e);
  }
  return d.scores;
}
function game325(diffs: Diff[], rounds: number) {
  const d: G325 = g325New(rng);
  while (d.history.length < rounds) {
    if (d.phase === "roundEnd") { g325NextRound(d, rng); continue; }
    const a = d.phase === "trump" ? d.chooser : d.phase === "exchange" ? d.xfer[0].over : d.turn;
    const m = g325Bot(d, a, diffs[a], rng);
    const e = m.type === "trump" ? g325Trump(d, a, m.suit) : m.type === "give" ? g325Give(d, a, m.card, m.index, rng) : g325Play(d, a, m.card);
    if (e) throw new Error(e);
  }
  return d.net;
}
const ds: Diff[] = ["easy", "medium", "hard"];
function perm<T>(a: T[]): T[][] { return a.length < 2 ? [a] : a.flatMap((x, i) => perm([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p])); }
const N = Number(process.env.N ?? 60);

// Satti: every seating order of easy/medium/hard; lower score is better
{ const wins: Record<string, number> = { easy: 0, medium: 0, hard: 0 }, pts: Record<string, number> = { easy: 0, medium: 0, hard: 0 }; let g = 0;
  for (let k = 0; k < N; k++) for (const o of perm(ds)) { const sc = satti(o); g++; wins[o[sc.indexOf(Math.min(...sc))]]++; o.forEach((df, i) => pts[df] += sc[i]); }
  console.log(`SATTI ${g} games (3 hands each)`, ds.map(x => `${x}: wins ${(100 * wins[x] / g).toFixed(1)}%  avg pts ${(pts[x] / g).toFixed(1)}`).join(" | ")); }
// 3-2-5: average net (tricks beyond target) per round
{ const net: Record<string, number> = { easy: 0, medium: 0, hard: 0 }; let r = 0;
  for (let k = 0; k < N; k++) for (const o of perm(ds)) { const n = game325(o, 12); r += 12; o.forEach((df, i) => net[df] += n[i]); }
  console.log(`3-2-5 ${r} rounds`, ds.map(x => `${x}: net/round ${(net[x] / (r / 3)).toFixed(2)}`).join(" | ")); }
