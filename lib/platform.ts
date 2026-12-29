import type { GameState } from "./game";
import type { Diff, Kind } from "./engine/core";
export type { Diff };
export type State325 = ReturnType<typeof import("./engine/g325").g325Public>;
export type PokerState = ReturnType<typeof import("./engine/poker").pokerPublic>;
export type PRoom = {
  id: string; code: string; host_id: string; game: Kind; cfg: { sb: number; bb: number; stack: number; cur?: string }; status: "waiting" | "playing" | "finished";
  revision: number; seats: { id: string; name: string; bot?: Diff }[]; botTurn: boolean; timer: number; deadline: number | null; serverNow: number; notice: { id: string; text: string } | null; state: GameState | State325 | PokerState | null;
};
export const GAMES = {
  satti: { name: "Satti", blurb: "Build every suit outward from its 7. Empty your hand first.", players: "2–6 players" },
  "325": { name: "3-2-5", blurb: "Trick-taking with hidden targets. Hit 3, 2 or 5 tricks — or trade cards.", players: "3 players" },
  holdem: { name: "Texas Hold'em", blurb: "Two hole cards, five on the board. Best five-card hand wins the pot.", players: "2–8 players" },
  pineapple: { name: "Pineapple", blurb: "Hold'em with three hole cards — discard one before the betting starts.", players: "2–8 players" },
  fruit: { name: "Fruit", blurb: "Six cards in three fixed pairs. Discard a pair after the flop and again after the turn.", players: "2–7 players" },
} as const;
