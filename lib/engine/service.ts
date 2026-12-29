import { createHash, randomInt, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { SUITS, type Card, type Suit } from "../game";
import { BOT_NAMES, isPoker, MAX_SEATS, type Diff, type Kind, type Rng, type Seat } from "./core";
import { BLINDS, CURRENCIES, DEFAULT_CFG, pokerAct, pokerActor, pokerBotAct, pokerDiscard, pokerNew, pokerNext, pokerPair, pokerPublic, pokerTimeout, STACKS, type PokerCfg, type PokerData, type Variant } from "./poker";
import { g325Actor, g325Bot, g325Give, g325New, g325NextRound, g325Play, g325Public, g325Trump, type G325 } from "./g325";
import { sattiActor, sattiBot, sattiNew, sattiNext, sattiPass, sattiPlay, sattiPublic, type SattiData } from "./satti";

export type PState = { kind: Kind; hostId: string; status: "lobby" | "playing" | "finished"; seats: Seat[]; data: SattiData | G325 | PokerData | null; cfg?: PokerCfg;
  timer?: number; deadline?: number | null; notice?: { id: string; text: string } | null };
export type Row = { id: string; code: string; version: number; state: PState };
export interface Store {
  getById(id: string): Promise<Row | null>;
  getByCode(code: string): Promise<Row | null>;
  insert(code: string, state: PState): Promise<Row | null>;
  update(id: string, expected: number, state: PState): Promise<Row | null>;
}
export type Deps = { store: Store; broadcast: (roomId: string, version: number) => Promise<void>; rng?: Rng };
export type Reply = { status: number; body: Record<string, unknown> };

const fail = (status: number, error: string): Reply => ({ status, body: { error } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DIFFS: Diff[] = ["easy", "medium", "hard"];
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const eq = (a: string, b: string) => { const x = Buffer.from(a, "hex"), y = Buffer.from(b, "hex"); return x.length === y.length && timingSafeEqual(x, y); };
const cleanName = (v: unknown) => { if (typeof v !== "string") return null; const n = v.replace(/[\u0000-\u001f\u007f<>]/g, "").trim(); return n.length >= 1 && n.length <= 18 ? n : null; };
const card = (v: unknown): Card | null => { const c = v as Card; return c && SUITS.includes(c.suit) && Number.isInteger(c.rank) && c.rank >= 1 && c.rank <= 14 ? { suit: c.suit, rank: c.rank } : null; };

export function actorOf(s: PState): number | null {
  if (s.status !== "playing" || !s.data) return null;
  if (isPoker(s.kind)) return pokerActor(s.data as PokerData);
  return s.kind === "satti" ? sattiActor(s.data as SattiData) : g325Actor(s.data as G325);
}
const pctx = (s: PState, rng: Rng) => ({ bots: s.seats.map(x => x.bot), rng });
export function toRoom(row: Row, viewerId: string) {
  const s = row.state, me = s.seats.findIndex(x => x.id === viewerId), a = actorOf(s);
  return {
    id: row.id, code: row.code, host_id: s.hostId, game: s.kind, revision: row.version,
    status: s.status === "lobby" ? "waiting" : s.status, seats: s.seats.map(x => ({ id: x.id, name: x.name, bot: x.bot })),
    botTurn: a !== null && !!s.seats[a]?.bot, timer: s.timer ?? 0, deadline: s.deadline ?? null, serverNow: Date.now(), notice: s.notice ?? null,
    cfg: s.cfg ?? DEFAULT_CFG,
    state: !s.data ? null : isPoker(s.kind) ? pokerPublic(s.data as PokerData, s.seats, me) : s.kind === "satti" ? sattiPublic(s.data as SattiData, s.seats, me) : g325Public(s.data as G325, s.seats, me),
  };
}

/** One move for seat `a` using bot logic at `diff`. Used by bots and by the turn timer. */
function botMove(s: PState, a: number, diff: Diff, rev: number, rng: Rng): string | null {
  if (s.status !== "playing" || !s.data) return "The game is not in progress.";
  if (s.kind === "satti") {
    const d = s.data as SattiData, c = sattiBot(d, a, diff, rng);
    const e = c ? sattiPlay(d, s.seats, a, c, rev) : sattiPass(d, a);
    if (d.phase === "gameOver") s.status = "finished"; return e;
  }
  if (isPoker(s.kind)) return pokerBotAct(s.data as PokerData, a, diff, pctx(s, rng));
  const d = s.data as G325, m = g325Bot(d, a, diff, rng);
  return m.type === "trump" ? g325Trump(d, a, m.suit) : m.type === "give" ? g325Give(d, a, m.card, m.index, rng) : g325Play(d, a, m.card);
}

export async function handle(deps: Deps, body: unknown): Promise<Reply> {
  const b = (body ?? {}) as Record<string, unknown>;
  const pid = b.playerId, secret = b.secret;
  if (typeof pid !== "string" || !UUID.test(pid)) return fail(400, "Invalid player id.");
  if (typeof secret !== "string" || secret.length < 16 || secret.length > 128) return fail(400, "Invalid player secret.");
  const sh = hash(secret), rng = deps.rng ?? ((n: number) => randomInt(n));
  const ok = (row: Row): Reply => ({ status: 200, body: { room: toRoom(row, pid) } });
  const authed = (row: Row) => row.state.seats.find(x => x.id === pid && !x.bot && eq(x.secretHash, sh));

  /** Load → mutate a clone → compare-and-swap; retries if another action won the race. */
  async function mutate(roomId: unknown, fn: (s: PState, row: Row, seat: number) => string | null, hostOnly = false, bot = false): Promise<Reply> {
    for (let t = 0; t < 4; t++) {
      const row = typeof roomId === "string" && UUID.test(roomId) ? await deps.store.getById(roomId) : null;
      if (!row) return fail(404, "Room not found.");
      if (!authed(row)) return fail(403, "You are not seated at this table.");
      if (hostOnly && row.state.hostId !== pid) return fail(403, "Only the host can do that.");
      if (b.expectedVersion !== undefined && b.expectedVersion !== row.version) return fail(409, "The table just changed.");
      const s: PState = structuredClone(row.state);
      const err = fn(s, row, s.seats.findIndex(x => x.id === pid));
      if (err) return fail(400, err);
      const a = actorOf(s), human = a !== null && !s.seats[a].bot;
      const dd = (x: PState) => x.data as { dealId?: number; voided?: unknown[] } | null;
      const grace = dd(row.state)?.dealId !== dd(s)?.dealId ? 4000 + 5500 * (dd(s)?.voided?.length ?? 0) : 0; // let the deal (and any re-deal popups) finish
      s.deadline = s.timer && human ? Date.now() + s.timer * 1000 + grace : null;
      const next = await deps.store.update(row.id, row.version, s);
      if (!next) { if (b.expectedVersion !== undefined) return fail(409, "The table just changed."); continue; }
      try { await deps.broadcast(next.id, next.version); } catch { /* clients poll as a fallback */ }
      return ok(next);
    }
    return fail(409, "The table is busy. Please try again.");
  }
  const lobby = (s: PState) => (s.status !== "lobby" ? "The game has already started." : null);
  const act = (s: PState, seat: number, f: (d: any) => string | null) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (s.status !== "playing" || !s.data) return "The game is not in progress.";
    return f(s.data);
  };
  const sync = (s: PState) => { if ((s.kind === "satti" || isPoker(s.kind)) && (s.data as { phase: string }).phase === "gameOver") s.status = "finished"; };

  switch (b.action) {
    case "create": {
      const name = cleanName(b.name), kind = b.game as Kind;
      if (!name) return fail(400, "Name must be 1–18 characters.");
      if (kind !== "satti" && kind !== "325" && !isPoker(kind)) return fail(400, "Pick a game.");
      for (let i = 0; i < 5; i++) {
        const code = Array.from(randomBytes(6), x => ALPHA[x % ALPHA.length]).join("");
        const row = await deps.store.insert(code, { kind, hostId: pid, status: "lobby", seats: [{ id: pid, name, secretHash: sh }], data: null });
        if (row) return ok(row);
      }
      return fail(500, "Could not allocate a room code.");
    }
    case "join": {
      const code = typeof b.code === "string" ? b.code.trim().toUpperCase() : "";
      if (!/^[A-Z0-9]{4,8}$/.test(code)) return fail(400, "Enter a valid room code.");
      const row = await deps.store.getByCode(code);
      if (!row) return fail(404, "Room not found. Check the invite code.");
      if (row.state.seats.some(x => x.id === pid)) return authed(row) ? ok(row) : fail(403, "That seat belongs to someone else.");
      const name = cleanName(b.name);
      if (!name) return fail(400, "Name must be 1–18 characters.");
      return joinOpen(row.id, name);
    }
    case "view": {
      const row = typeof b.roomId === "string" && UUID.test(b.roomId) ? await deps.store.getById(b.roomId) : null;
      if (!row) return fail(404, "Room not found.");
      if (!authed(row)) return fail(403, "You are not seated at this table.");
      return b.since === row.version ? { status: 200, body: { unchanged: true } } : ok(row);
    }
    case "addBot":
      return mutate(b.roomId, s => lobby(s) ?? (s.seats.length >= MAX_SEATS[s.kind] ? `This game seats at most ${MAX_SEATS[s.kind]} players.`
        : (s.seats.push({ id: randomUUID(), secretHash: "", bot: DIFFS.includes(b.difficulty as Diff) ? (b.difficulty as Diff) : "medium",
          name: BOT_NAMES.find(n => !s.seats.some(x => x.name === n)) ?? `Bot ${s.seats.length}` }), null)), true);
    case "setBot":
      return mutate(b.roomId, s => { const x = s.seats.find(y => y.id === b.botId && y.bot); if (!x || !DIFFS.includes(b.difficulty as Diff)) return "Unknown bot."; x.bot = b.difficulty as Diff; return null; }, true);
    case "removeBot":
      return mutate(b.roomId, s => lobby(s) ?? (s.seats.some(y => y.id === b.botId && y.bot) ? (s.seats = s.seats.filter(y => y.id !== b.botId), null) : "Unknown bot."), true);
    case "start":
      return mutate(b.roomId, s => {
        const e = lobby(s); if (e) return e;
        if ((s.kind === "satti" || isPoker(s.kind)) && s.seats.length < 2) return "At least 2 players are required.";
        if (s.kind === "325" && s.seats.length !== 3) return "3-2-5 needs exactly 3 players (bots can fill the empty seats).";
        s.data = isPoker(s.kind) ? pokerNew(s.kind as Variant, s.seats.map(x => x.bot), s.cfg ?? DEFAULT_CFG, rng) : s.kind === "satti" ? sattiNew(s.seats.length, rng) : g325New(rng); s.status = "playing"; return null;
      }, true);
    case "play": {
      const c = card(b.card); if (!c) return fail(400, "Invalid card.");
      return mutate(b.roomId, (s, row, i) => act(s, i, d => s.kind === "satti" ? sattiPlay(d, s.seats, i, c, row.version + 1) : g325Play(d, i, c)) ?? (sync(s), null));
    }
    case "pass": return mutate(b.roomId, (s, _r, i) => act(s, i, d => (s.kind === "satti" ? sattiPass(d, i) : "Passing is not part of this game.")));
    case "next": return mutate(b.roomId, (s) => act(s, 0, d => (isPoker(s.kind) ? pokerNext(d, pctx(s, rng)) : s.kind === "satti" ? sattiNext(d, rng) : g325NextRound(d, rng))) ?? (sync(s), null), true);
    case "trump": return mutate(b.roomId, (s, _r, i) => act(s, i, d => (s.kind === "325" ? g325Trump(d, i, b.suit as Suit) : "Not available.")));
    case "give": {
      const c = card(b.card); if (!c) return fail(400, "Invalid card.");
      return mutate(b.roomId, (s, _r, i) => act(s, i, d => (s.kind === "325" ? g325Give(d, i, c, Number(b.index), rng) : "Not available.")));
    }
    case "pbet": return mutate(b.roomId, (s, _r, i) => act(s, i, d => (isPoker(s.kind) ? pokerAct(d, i, { t: String(b.t), to: Number(b.to) }, pctx(s, rng)) : "Not available.")) ?? (sync(s), null));
    case "ppair": return mutate(b.roomId, (s, _r, i) => act(s, i, d => (isPoker(s.kind) ? pokerPair(d, i, b.pairs, pctx(s, rng)) : "Not available.")) ?? (sync(s), null));
    case "pdiscard": return mutate(b.roomId, (s, _r, i) => act(s, i, d => (isPoker(s.kind) ? pokerDiscard(d, i, Number(b.index), pctx(s, rng)) : "Not available.")) ?? (sync(s), null));
    case "setPoker":
      return mutate(b.roomId, s => {
        const bl = BLINDS[Number(b.blinds)], st = Number(b.stack);
        if (lobby(s) || !isPoker(s.kind)) return lobby(s) ?? "Not a poker table.";
        if (!bl || !STACKS.includes(st)) return "Invalid table settings.";
        const cur = b.cur === undefined ? (s.cfg?.cur ?? "$") : String(b.cur);
        if (!CURRENCIES.includes(cur)) return "Invalid currency.";
        s.cfg = { sb: bl[0], bb: bl[1], stack: st, cur }; return null;
      }, true);
    case "bot": // host's browser paces the bots; the server decides the move
      return mutate(b.roomId, s => {
        const a = actorOf(s), seat = a === null ? undefined : s.seats[a];
        return a === null || !seat?.bot ? "It is not a bot's turn." : botMove(s, a, seat.bot, 0, rng);
      }, false, true); // any seated human may nudge a bot (the host normally does); the server checks it really is a bot's turn, and the compare-and-swap stops double moves
    case "setTimer":
      return mutate(b.roomId, s => lobby(s) ?? ([0, 10, 15, 20, 30, 45, 60, 90].includes(Number(b.timer)) ? (s.timer = Number(b.timer), null) : "Invalid timer."), true);
    case "timeout": // any seated player may report an expired clock; the server checks the deadline itself
      return mutate(b.roomId, (s, row) => {
        const a = actorOf(s);
        if (a === null || !s.deadline || Date.now() < s.deadline - 250) return "Time has not run out.";
        const e = isPoker(s.kind) ? pokerTimeout(s.data as PokerData, pctx(s, rng)) : botMove(s, a, s.seats[a].bot ?? "medium", row.version + 1, rng);
        sync(s);
        if (!e) s.notice = { id: `t${row.version}`, text: `${s.seats[a].name} ran out of time — auto-played` };
        return e;
      });
    default: return fail(400, "Unknown action.");
  }

  async function joinOpen(roomId: string, name: string): Promise<Reply> {
    for (let t = 0; t < 4; t++) {
      const row = await deps.store.getById(roomId);
      if (!row) return fail(404, "Room not found.");
      const s: PState = structuredClone(row.state);
      const e = lobby(s) ?? (s.seats.length >= MAX_SEATS[s.kind] ? "This table is full." : null);
      if (e) return fail(400, e);
      s.seats.push({ id: pid as string, name, secretHash: sh });
      const next = await deps.store.update(row.id, row.version, s);
      if (!next) continue;
      try { await deps.broadcast(next.id, next.version); } catch { /* polling fallback */ }
      return ok(next);
    }
    return fail(409, "The table is busy. Please try again.");
  }
}
