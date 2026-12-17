export type Diff = "easy" | "medium" | "hard";
export type Kind = "satti" | "325";
export type Rng = (n: number) => number;
export type Seat = { id: string; name: string; secretHash: string; bot?: Diff };
export const MAX_SEATS: Record<Kind, number> = { satti: 6, "325": 3 };
export const BOT_NAMES = ["Ada", "Bishop", "Cleo", "Dash", "Echo", "Finn", "Gus", "Hana", "Ivy", "Jett", "Kai", "Luna"];
export function shuffle<T>(a: T[], rng: Rng): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) { const j = rng(i + 1); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}

/** A deal that was thrown away (3+ kings in Satti, 3+ aces in 3-2-5). `post` = found after the 3-2-5 exchange, so the clients saw that deal already. */
export type Voided = { seat: number; count: number; post: boolean };
