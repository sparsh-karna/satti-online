import test from "node:test";
import assert from "node:assert/strict";
import type { Card, Suit } from "../lib/game";
import { eval5, eval7, describe as desc, sidePots, pokerNew, pokerBotAct, pokerNext, pokerAct, pokerPublic, pokerActor, pokerTimeout, DEFAULT_CFG, type Variant } from "../lib/engine/poker";

const C = (s: string): Card[] => s.split(" ").map(x => ({ rank: "23456789TJQKA".indexOf(x[0]) + 2, suit: x[1].toUpperCase() as Suit }));
const CFG = { sb: 50, bb: 100, stack: 1000 };
const rng = (n: number) => Math.floor(Math.random() * n);

test("hand ranking order and descriptions", () => {
  const hands = ["AS KS QS JS TS", "9H 9D 9S 9C 2D", "KH KD KS 2C 2D", "AH 9H 6H 4H 2H", "5C 6D 7H 8S 9D", "QH QD QS 3C 2D", "JH JD 8S 8C AD", "AH AD 9S 5C 2D", "AH KD 9S 5C 2D"].map(h => eval5(C(h)));
  for (let i = 1; i < hands.length; i++) assert.ok(hands[i - 1] > hands[i], `rank ${i}`);
  assert.ok(eval5(C("AS 2D 3H 4C 5S")) < eval5(C("2S 3D 4H 5C 6S")), "wheel is the lowest straight");
  assert.equal(desc(eval5(C("AS KS QS JS TS"))), "Royal flush");
  assert.equal(desc(eval7(C("KH KD KS 2C 2D 7S 9H"))), "Full house, Kings full of Twos");
  assert.ok(eval7(C("AS KD 2C 7H 9D 3S 4C")) > eval7(C("KS QD 2C 7H 9D 3S 4C")));
});
test("side pots split correctly", () => {
  const p = sidePots([50, 100, 300, 100], [0, 2, 3]); // seat 1 folded after putting in 100
  assert.deepEqual(p.map(x => [x.amount, x.eligible]), [[200, [0, 2, 3]], [150, [2, 3]], [200, [2]]]);
  assert.equal(p.reduce((a, b) => a + b.amount, 0), 550);
});
for (const v of ["holdem", "pineapple", "fruit"] as Variant[]) {
  test(`${v}: bot games finish, chips are conserved, cards stay private`, () => {
    for (let g = 0; g < 4; g++) {
      const n = Math.min(v === "fruit" ? 7 : 8, 2 + (g % 4) * 2), bots = Array.from({ length: n }, (_, i) => (["easy", "medium", "hard"] as const)[i % 3]), c = { bots, rng };
      const d = pokerNew(v, bots, CFG, rng), total = CFG.stack * n;
      for (let step = 0; step < 60000 && (d.phase as string) !== "gameOver"; step++) {
        assert.equal(d.stacks.reduce((a, b) => a + b, 0) + d.totalIn.reduce((a, b) => a + b, 0) - ((d.phase as string) === "handOver" || (d.phase as string) === "gameOver" ? d.totalIn.reduce((a, b) => a + b, 0) : 0), total);
        if ((d.phase as string) === "handOver") { assert.equal(d.stacks.reduce((a, b) => a + b, 0), total); assert.equal(pokerNext(d, c), null); continue; }
        const a = pokerActor(d); assert.notEqual(a, null, `stuck in ${d.phase}`);
        if (v === "fruit" && (d.phase as string) === "bet" && !d.folded[a!]) assert.equal(d.hole[a!].length, [6, 4, 2, 2][d.street]);
        assert.equal(pokerBotAct(d, a!, bots[a!]!, c), null);
        const pub = pokerPublic(d, bots.map((b, i) => ({ id: "s" + i, name: "n" + i, bot: b })), 0);
        pub.players.forEach((p, i) => { if (i !== 0 && (d.phase as string) === "bet") assert.equal(p.shown, null); });
        assert.ok(!JSON.stringify(pub).includes('"deck"'));
      }
      assert.equal(d.phase as string, "gameOver"); assert.equal(d.stacks.reduce((a, b) => a + b, 0), total); assert.equal(d.stacks.filter(s => s > 0).length, 1);
    }
  });
}
test("fruit: 6→4→2 cards across the streets; pineapple discards before betting", () => {
  const bots = [undefined, "hard", "hard"] as const, c = { bots: [...bots], rng };
  const f = pokerNew("fruit", [...bots], DEFAULT_CFG, rng); assert.equal(f.phase, "pair"); assert.equal(pokerActor(f), 0);
  assert.equal(f.hole[1].length, 6); // bots already paired
  const p = pokerNew("pineapple", [...bots], DEFAULT_CFG, rng); assert.equal(p.phase, "discard"); assert.equal(p.hole[0].length, 3);
  assert.ok(pokerTimeout(p, c) === null && (p.phase as string) === "bet" && p.hole.every(h => h.length === 2 || h.length === 0));
  assert.ok(pokerTimeout(f, c) === null && (f.phase as string) === "bet" && f.pairs[0].length === 3);
  // walk to the flop with checks/calls; the human must then discard a pair
  for (let k = 0; k < 20 && (f.phase as string) === "bet" && f.street === 0; k++) pokerAct(f, f.turn, { t: f.currentBet === f.bets[f.turn] ? "check" : "call" }, c);
  assert.equal(f.street, 1); assert.equal(f.phase as string, "discard"); assert.equal(f.board.length, 3);
});
test("minimum raise, check/call rules and timeouts", () => {
  const bots = [undefined, undefined, undefined] as const, c = { bots: [...bots], rng }, d = pokerNew("holdem", [...bots], DEFAULT_CFG, rng);
  const a = d.turn; assert.match(pokerAct(d, a, { t: "check" }, c)!, /call or fold/); assert.match(pokerAct(d, a, { t: "raise", to: 30 }, c)!, /minimum raise/);
  assert.equal(pokerAct(d, a, { t: "raise", to: 60 }, c), null); assert.equal(d.currentBet, 60); assert.equal(d.minRaise, 40);
  assert.match(pokerAct(d, a, { t: "fold" }, c)!, /not your turn/);
  assert.equal(pokerTimeout(d, c), null); assert.ok(d.folded[d.dealer] || d.folded.some(Boolean));
});
