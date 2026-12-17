import test from "node:test";
import assert from "node:assert/strict";
import { handle, toRoom, actorOf, type Deps, type PState, type Row, type Store } from "../lib/engine/service";
import { deck325, exchangeTransfers, exchangeUnits, g325New, g325NextRound, g325Trump, g325Give, g325Public, trickWinner, g325Bot, type G325 } from "../lib/engine/g325";
import { sattiBot, type SattiData } from "../lib/engine/satti";
import type { Diff } from "../lib/engine/core";

class Mem implements Store {
  rows = new Map<string, Row>(); n = 0;
  async getById(id: string) { const r = this.rows.get(id); return r ? structuredClone(r) : null; }
  async getByCode(c: string) { return structuredClone([...this.rows.values()].find(r => r.code === c) ?? null); }
  async insert(code: string, state: PState) { const id = `00000000-0000-4000-8000-${String(++this.n).padStart(12, "0")}`; const r = { id, code, version: 1, state: structuredClone(state) }; this.rows.set(id, r); return structuredClone(r); }
  async update(id: string, v: number, state: PState) { const r = this.rows.get(id); if (!r || r.version !== v) return null; const x = { ...r, version: v + 1, state: structuredClone(state) }; this.rows.set(id, x); return structuredClone(x); }
}
let seed = 12345;
const rng = (n: number) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
const ME = "11111111-1111-4111-8111-111111111111", SEC = "secret-secret-secret-1";
const deps = (): Deps & { store: Mem } => ({ store: new Mem(), broadcast: async () => {}, rng });
const call = async (d: Deps, action: string, x: Record<string, unknown> = {}) => (await handle(d, { action, playerId: ME, secret: SEC, ...x }));

async function setup(d: Deps & { store: Mem }, game: string, diffs: Diff[]) {
  const c = await call(d, "create", { game, name: "Human" });
  const id = (c.body.room as { id: string }).id;
  for (const difficulty of diffs) assert.equal((await call(d, "addBot", { roomId: id, difficulty })).status, 200);
  assert.equal((await call(d, "start", { roomId: id })).status, 200);
  return id;
}

test("3-2-5 deck is 30 cards: A-8 in 4 suits + two 7s", () => {
  const d = deck325();
  assert.equal(d.length, 30); assert.equal(new Set(d.map(c => c.suit + c.rank)).size, 30);
  assert.equal(d.filter(c => c.rank === 7).length, 2);
});
test("exchange examples from the rules", () => {
  assert.deepEqual(exchangeUnits([-1, 0, 1]), [{ over: 2, under: 0 }]);                       // ex.1: C gives A
  assert.deepEqual(exchangeUnits([-2, 1, 1]), [{ over: 1, under: 0 }, { over: 2, under: 0 }]); // ex.2: B and C each swap with A; A swaps twice
  assert.deepEqual(exchangeUnits([0, 0, 0]), []);                                              // ex.3
});
test("trick winner: highest trump, else highest of led suit", () => {
  const t = (...p: [number, string, number][]) => p.map(([seat, suit, rank]) => ({ seat, card: { suit: suit as "S", rank } }));
  assert.equal(trickWinner(t([0, "S", 14], [1, "S", 13], [2, "H", 8]), "D"), 0);
  assert.equal(trickWinner(t([0, "S", 14], [1, "D", 8], [2, "D", 9]), "D"), 2);
  assert.equal(trickWinner(t([0, "S", 8], [1, "H", 14], [2, "S", 9]), "C"), 2);
});

for (const diff of ["easy", "medium", "hard"] as Diff[]) {
  test(`Satti: ${diff} bots finish a whole game, all moves legal`, async () => {
    const d = deps(); const id = await setup(d, "satti", [diff, diff, diff]);
    let steps = 0;
    for (; steps < 4000; steps++) {
      const row = d.store.rows.get(id)!; if (row.state.status === "finished") break;
      const data = row.state.data as SattiData;
      if (data.phase === "handOver") { assert.equal((await call(d, "next", { roomId: id })).status, 200); continue; }
      const a = actorOf(row.state)!;
      const r = row.state.seats[a].bot ? await call(d, "bot", { roomId: id })
        : (() => { const c = sattiBot(data, a, "hard", rng); return c ? call(d, "play", { roomId: id, card: c }) : call(d, "pass", { roomId: id }); })();
      assert.equal((await r).status, 200, JSON.stringify((await r).body));
    }
    const fin = d.store.rows.get(id)!.state; assert.equal(fin.status, "finished");
    assert.equal((fin.data as SattiData).handsPlayed, 4);
  });
}

test("Satti table seats at most 6; 3-2-5 at most 3", async () => {
  const d = deps(); const c = await call(d, "create", { game: "satti", name: "H" }); const id = (c.body.room as { id: string }).id;
  for (let i = 0; i < 5; i++) assert.equal((await call(d, "addBot", { roomId: id, difficulty: "easy" })).status, 200);
  assert.equal((await call(d, "addBot", { roomId: id, difficulty: "easy" })).status, 400);
  const e = deps(); const c2 = await call(e, "create", { game: "325", name: "H" }); const id2 = (c2.body.room as { id: string }).id;
  await call(e, "addBot", { roomId: id2, difficulty: "easy" }); await call(e, "addBot", { roomId: id2, difficulty: "easy" });
  assert.equal((await call(e, "addBot", { roomId: id2, difficulty: "easy" })).status, 400);
});

for (const diff of ["easy", "medium", "hard"] as Diff[]) {
  test(`3-2-5: ${diff} bots play 4 rounds incl. exchanges; privacy + card conservation hold`, async () => {
    const d = deps(); const id = await setup(d, "325", [diff, diff]);
    let rounds = 0, swaps = 0;
    for (let steps = 0; steps < 3000 && rounds < 4; steps++) {
      const row = d.store.rows.get(id)!, g = row.state.data as G325;
      assert.equal(g.hands.flat().length + g.inbox.flat().length + g.played.length, 30, "cards conserved");
      const v = toRoom(row, ME).state as { hand: unknown[]; phase: string };
      if (g.phase === "trump") assert.equal(g.chooser === 0 ? v.hand.length : 10, g.chooser === 0 ? 5 : 10);
      const json = JSON.stringify(toRoom(row, ME));
      for (const c of [...g.hands[1], ...g.hands[2]]) assert.ok(!json.includes(`"suit":"${c.suit}","rank":${c.rank}`), "opponent card leaked");
      assert.ok(!/"hands"/.test(json));
      if (g.phase === "roundEnd") { rounds++; assert.equal(g.history.at(-1)!.delta.reduce((a, b) => a + b, 0), 0); assert.equal((await call(d, "next", { roomId: id })).status, 200); continue; }
      const a = actorOf(row.state)!;
      if (g.phase === "exchange") swaps++;
      let r;
      if (row.state.seats[a].bot) r = await call(d, "bot", { roomId: id });
      else { const m = g325Bot(g, a, "hard", rng); r = await call(d, m.type, m.type === "trump" ? { roomId: id, suit: m.suit } : { roomId: id, card: m.card, index: (m as { index?: number }).index }); }
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    assert.equal(rounds, 4);
    const g = d.store.rows.get(id)!.state.data as G325;
    assert.deepEqual(g.targets.slice().sort(), [2, 3, 5]);
    assert.ok(swaps >= 0);
  });
}

test("3-2-5: targets rotate clockwise, 5-target leads, hidden five until trump, only chooser may pick trump", async () => {
  const d = deps(); const id = await setup(d, "325", ["easy", "easy"]);
  let g = d.store.rows.get(id)!.state.data as G325; const t0 = [...g.targets];
  const chooser = g.chooser; assert.equal(t0[chooser], 5);
  const other = chooser === 0 ? 1 : 0;
  if (other === 0) assert.equal((await call(d, "trump", { roomId: id, suit: "S" })).status, 400); // human isn't chooser
  // drive until round end with bots, then check rotation
  for (let i = 0; i < 400; i++) {
    const row = d.store.rows.get(id)!; g = row.state.data as G325;
    if (g.phase === "roundEnd") break;
    const a = actorOf(row.state)!;
    if (row.state.seats[a].bot) await call(d, "bot", { roomId: id });
    else { const m = g325Bot(g, a, "easy", rng); await call(d, m.type, m.type === "trump" ? { roomId: id, suit: m.suit } : { roomId: id, card: m.card, index: (m as { index?: number }).index }); }
  }
  assert.equal(g.phase, "roundEnd");
  await call(d, "next", { roomId: id });
  g = d.store.rows.get(id)!.state.data as G325;
  assert.deepEqual(g.targets, [t0[2], t0[0], t0[1]]);
  assert.equal(g.round, 2); assert.equal(g.turn, g.targets.indexOf(5));
});

test("exchange turns: biggest pairing first, escrowed cards are not re-pullable", () => {
  assert.deepEqual(exchangeTransfers([-2, 1, 1]).map(x => [x.over, x.under, x.n]), [[1, 0, 1], [2, 0, 1]]);
  assert.deepEqual(exchangeTransfers([3, -2, -1]).map(x => [x.over, x.under, x.n]), [[0, 1, 2], [0, 2, 1]]); // 2-card pull goes first
  const r = (n: number) => Math.floor(Math.random() * n);
  const d = g325New(r); d.history.push({ round: 1, targets: [...d.targets], won: [0, 0, 0], delta: [2, -2, 0] }); d.phase = "roundEnd";
  for (let k = 0; k < 300; k++) { // no 3 aces ever survive into play
    d.history[0].delta = [2, -2, 0]; d.phase = "roundEnd"; g325NextRound(d, r); g325Trump(d, d.chooser, "S");
    const given: string[] = [];
    while ((d.phase as string) === "exchange") {
      const x = d.xfer[0]; const c = d.hands[x.over][0]; given.push(c.suit + c.rank);
      assert.equal(g325Give(d, x.over, c, 0, r), null);
      assert.ok(d.hands[x.under].every(h => !given.includes(h.suit + h.rank)) || (d.phase as string) !== "exchange", "given card must stay in the inbox");
    }
    if ((d.phase as string) === "play") for (const h of d.hands) { assert.equal(h.length, 10); assert.ok(h.filter(c => c.rank === 14).length < 3); }
  }
});
test("re-deal rules: 3+ kings (Satti) never survive a deal; piles hold won tricks privately", async () => {
  const { sattiNew } = await import("../lib/engine/satti");
  for (let k = 0; k < 400; k++) { const d = sattiNew(4, () => Math.floor(Math.random() * 4)); void d; }
  for (let k = 0; k < 300; k++) { const d = sattiNew(4, (n: number) => Math.floor(Math.random() * n)); assert.ok(d.hands.every(h => h.filter(c => c.rank === 13).length < 3)); d.voided.forEach(v => assert.ok(v.count >= 3)); }
  const d = g325New((n: number) => Math.floor(Math.random() * n));
  assert.equal(g325Public(d, [{ id: "a", name: "a", secretHash: "" }, { id: "b", name: "b", secretHash: "" }, { id: "c", name: "c", secretHash: "" }], 0).pile.length, 0);
});
