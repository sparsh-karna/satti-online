export const SUITS = ["S", "H", "D", "C"] as const;

export type Suit = (typeof SUITS)[number];
export type Card = { suit: Suit; rank: number };
export type Board = Record<Suit, Card[]>;

export type Player = {
  id: string;
  name: string;
  cardsLeft: number;
  clear: number;
  score: number;
  /** Present only on the authenticated player's own sanitized RPC response. */
  hand?: Card[];
  /** Calculated by PostgreSQL from the latest locked game state. */
  playableCards?: Card[];
  bot?: "easy" | "medium" | "hard";
};

export type Announcement = {
  id: string;
  playerId: string;
  clear: number;
  text: string;
  revision: number;
};

export type GameState = {
  players: Player[];
  board: Board;
  turn: number;
  status: "lobby" | "playing" | "finished";
  winner: string | null;
  lastMove: { playerId: string; card: Card } | null;
  activity: Announcement[];
  handsPlayed: number;
  totalHands: number;
  mustPlaySevenHearts: boolean;
  dealId?: number;
  voided?: { seat: number; count: number; post: boolean }[];
};

export type Room = {
  id: string;
  code: string;
  host_id: string;
  status: "waiting" | "playing" | "finished";
  revision: number;
  state: GameState;
};

export const cardKey = (card: Card) => `${card.suit}-${card.rank}`;

export function isLegalCard(card: Card, board: Board): boolean {
  const row = board[card.suit] ?? [];
  if (row.length === 0) return card.rank === 7;

  const ranks = row.map((placed) => placed.rank);
  return card.rank === Math.min(...ranks) - 1 || card.rank === Math.max(...ranks) + 1;
}

export function getPlayableCards(hand: Card[], board: Board): Card[] {
  return hand.filter((card) => isLegalCard(card, board));
}

/**
 * Reference implementation of the PostgreSQL CLEAR calculation.
 *
 * The input hand and board are never mutated. Each suit uses a copied set of
 * ranks and simulated boundaries, so chained cards count even when they are
 * not playable on the original board.
 */
export function calculateClear(hand: Card[], board: Board): number {
  let clear = 0;

  for (const suit of SUITS) {
    const remaining = new Set(
      hand.filter((card) => card.suit === suit).map((card) => card.rank),
    );
    const row = board[suit] ?? [];
    let low: number;
    let high: number;

    if (row.length === 0) {
      if (!remaining.has(7)) continue;
      remaining.delete(7);
      low = 7;
      high = 7;
      clear += 1;
    } else {
      const ranks = row.map((card) => card.rank);
      low = Math.min(...ranks);
      high = Math.max(...ranks);
    }

    let added = true;
    while (added) {
      added = false;

      if (low > 1 && remaining.has(low - 1)) {
        remaining.delete(low - 1);
        low -= 1;
        clear += 1;
        added = true;
      }

      if (high < 13 && remaining.has(high + 1)) {
        remaining.delete(high + 1);
        high += 1;
        clear += 1;
        added = true;
      }
    }
  }

  return clear;
}

export type ClearStatus = Pick<Player, "id" | "name" | "cardsLeft" | "clear">;

/**
 * Reference logic for the announcement de-duplication performed by SQL.
 * Announcements begin at three cards left and repeat only when CLEAR changes.
 * Suppressed when a player has 0 cards (won) or the game is finished.
 */
export function getThreeCardAnnouncements(
  players: ClearStatus[],
  previouslyAnnounced: Record<string, number>,
  revision: number,
  gameFinished = false,
): { announcements: Announcement[]; announcedClear: Record<string, number> } {
  const announcedClear = { ...previouslyAnnounced };
  const announcements: Announcement[] = [];

  for (const player of players) {
    if (player.cardsLeft === 0 || player.cardsLeft > 3 || gameFinished || announcedClear[player.id] === player.clear) continue;

    announcedClear[player.id] = player.clear;
    announcements.push({
      id: `${revision}:${player.id}:${player.clear}`,
      playerId: player.id,
      clear: player.clear,
      text: `${player.name.toUpperCase()} HAS ${player.clear} CARD${player.clear === 1 ? "" : "S"} CLEAR!`,
      revision,
    });
  }

  return { announcements, announcedClear };
}

export function rankLabel(rank: number): string {
  return rank === 1 || rank === 14 ? "A" : rank === 11 ? "J" : rank === 12 ? "Q" : rank === 13 ? "K" : String(rank);
}

export function cardScore(rank: number): number {
  return rank; // A=1, 2-10=face, J=11, Q=12, K=13
}