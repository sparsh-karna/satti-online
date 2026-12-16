import type { GameState } from "./game";
import type { Diff } from "./engine/core";
export type { Diff };
export type State325 = ReturnType<typeof import("./engine/g325").g325Public>;
export type PRoom = {
  id: string; code: string; host_id: string; game: "satti" | "325"; status: "waiting" | "playing" | "finished";
  revision: number; seats: { id: string; name: string; bot?: Diff }[]; botTurn: boolean; timer: number; deadline: number | null; serverNow: number; notice: { id: string; text: string } | null; state: GameState | State325 | null;
};
export const GAMES = {
  satti: { name: "Satti", blurb: "Build every suit outward from its 7. Empty your hand first.", players: "2–6 players" },
  "325": { name: "3-2-5", blurb: "Trick-taking with hidden targets. Hit 3, 2 or 5 tricks — or trade cards.", players: "3 players" },
} as const;
