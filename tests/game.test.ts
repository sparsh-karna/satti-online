import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateClear,
  getPlayableCards,
  getThreeCardAnnouncements,
  type Board,
  type Card,
  type ClearStatus,
} from "../lib/game";

const emptyBoard = (): Board => ({ S: [], H: [], D: [], C: [] });
const card = (suit: Card["suit"], rank: number): Card => ({ suit, rank });
const withCards = (cards: Card[]): Board => {
  const board = emptyBoard();
  for (const placed of cards) board[placed.suit].push(placed);
  return board;
};

test("1. one immediately playable card", () => {
  const board = withCards([card("S", 7)]);
  const hand = [card("S", 8), card("H", 2)];

  assert.deepEqual(getPlayableCards(hand, board), [card("S", 8)]);
  assert.equal(calculateClear(hand, board), 1);
});

test("2. multiple consecutive cards in the same suit", () => {
  const board = withCards([card("S", 7)]);
  const hand = [card("S", 6), card("S", 5), card("S", 4), card("H", 13)];

  assert.deepEqual(getPlayableCards(hand, board), [card("S", 6)]);
  assert.equal(calculateClear(hand, board), 3);
});

test("3. consecutive cards on both ends of a suit", () => {
  const board = withCards([card("S", 6), card("S", 7), card("S", 8)]);
  const hand = [card("S", 5), card("S", 4), card("S", 9), card("S", 10)];

  assert.equal(calculateClear(hand, board), 4);
});

test("4. a suit not yet initiated requires its 7 before chaining", () => {
  assert.equal(
    calculateClear([card("H", 7), card("H", 6), card("H", 8), card("H", 5)], emptyBoard()),
    4,
  );
  assert.equal(calculateClear([card("H", 6), card("H", 8)], emptyBoard()), 0);
});

test("5. multiple independent suits are summed", () => {
  const board = withCards([card("S", 7), card("D", 7)]);
  const hand = [card("S", 8), card("S", 9), card("D", 6), card("H", 7), card("H", 8)];

  assert.equal(calculateClear(hand, board), 5);
});

test("6. a player with zero clear cards", () => {
  const board = withCards([card("S", 7)]);
  const hand = [card("S", 5), card("H", 6), card("D", 13), card("C", 1)];

  assert.equal(calculateClear(hand, board), 0);
});

test("7. a player with all cards clear", () => {
  const board = withCards([card("S", 7), card("H", 7)]);
  const hand = [card("S", 6), card("S", 8), card("H", 8), card("D", 7), card("C", 7)];

  assert.equal(calculateClear(hand, board), hand.length);
});

test("8. CLEAR changes after another player plays a card", () => {
  const hand = [card("S", 6), card("S", 5), card("S", 4)];
  const before = emptyBoard();
  const after = withCards([card("S", 7)]);

  assert.equal(calculateClear(hand, before), 0);
  assert.equal(calculateClear(hand, after), 3);
});

test("9. three-card announcement triggers when a player reaches three cards", () => {
  const players: ClearStatus[] = [
    { id: "p2", name: "Player 2", cardsLeft: 3, clear: 3 },
    { id: "p1", name: "Sparsh", cardsLeft: 4, clear: 1 },
  ];

  const result = getThreeCardAnnouncements(players, {}, 12);
  assert.equal(result.announcements.length, 1);
  assert.equal(result.announcements[0].text, "PLAYER 2 HAS 3 CARDS CLEAR!");
  assert.deepEqual(result.announcedClear, { p2: 3 });
});

test("10. unchanged values do not produce duplicate announcements", () => {
  const players: ClearStatus[] = [{ id: "p2", name: "Player 2", cardsLeft: 3, clear: 2 }];
  const first = getThreeCardAnnouncements(players, {}, 12);
  const duplicate = getThreeCardAnnouncements(players, first.announcedClear, 13);

  assert.equal(first.announcements.length, 1);
  assert.equal(duplicate.announcements.length, 0);
});

test("a changed CLEAR value announces again while at three cards or fewer", () => {
  const players: ClearStatus[] = [{ id: "p2", name: "Player 2", cardsLeft: 2, clear: 2 }];
  const first = getThreeCardAnnouncements(players, {}, 12);
  const changed = getThreeCardAnnouncements([{ ...players[0], clear: 1 }], first.announcedClear, 13);

  assert.equal(changed.announcements.length, 1);
  assert.equal(changed.announcements[0].text, "PLAYER 2 HAS 1 CARD CLEAR!");
});

test("no announcement when a player has 0 cards (won)", () => {
  const players: ClearStatus[] = [{ id: "p1", name: "Winner", cardsLeft: 0, clear: 0 }];
  const result = getThreeCardAnnouncements(players, {}, 1);
  assert.equal(result.announcements.length, 0);
});

test("no announcement when the game is finished", () => {
  const players: ClearStatus[] = [{ id: "p2", name: "Player 2", cardsLeft: 2, clear: 1 }];
  const result = getThreeCardAnnouncements(players, {}, 1, true);
  assert.equal(result.announcements.length, 0);
});

test("CLEAR uses a simulation and never mutates the hand or board", () => {
  const board = withCards([card("S", 3)]);
  const hand = [card("S", 2), card("S", 1), card("H", 8), card("D", 13)];
  const boardSnapshot = structuredClone(board);
  const handSnapshot = structuredClone(hand);

  assert.equal(calculateClear(hand, board), 2);
  assert.deepEqual(board, boardSnapshot);
  assert.deepEqual(hand, handSnapshot);
});
