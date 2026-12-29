"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { ArrowLeft, Bot, Copy, Crown, DoorOpen, Plus, Users, Volume2, VolumeX, X } from "lucide-react";
import { cardKey, SUITS, type Announcement, type Card, type GameState, type Suit } from "@/lib/game";
import { GAMES, type Diff, type PRoom, type PokerState, type State325 } from "@/lib/platform";
import { isPoker, type Kind } from "@/lib/engine/core";
import { PokerDeal, TablePoker } from "@/components/TablePoker";
import { Board, DealFx, Fan, MoveBar, Seat, TimerBar, Toasts } from "@/components/Table";
import { Table325 } from "@/components/Table325";
import { HowToPlay } from "@/components/HowToPlay";

const sortHand = (hand: Card[]) => [...hand].sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || a.rank - b.rank);
const DIFFS: Diff[] = ["easy", "medium", "hard"];
const BLINDS = [[5, 10], [10, 20], [25, 50], [50, 100], [100, 200]], STACKS = [500, 1000, 2000, 5000, 10000]; // mirrors lib/engine/poker.ts

let supabase: SupabaseClient | null = null;
function realtime() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return (supabase ??= createClient(url, key));
}
function getIdentity() {
  if (typeof window === "undefined") return { id: "", secret: "", name: "" };
  let id = localStorage.getItem("satti-player-id"), secret = localStorage.getItem("satti-player-secret");
  if (!id) { id = crypto.randomUUID(); localStorage.setItem("satti-player-id", id); }
  if (!secret) { secret = crypto.randomUUID(); localStorage.setItem("satti-player-secret", secret); }
  return { id, secret, name: localStorage.getItem("satti-player-name") || "" };
}
async function api(action: string, payload: Record<string, unknown>) {
  const res = await fetch("/api/game", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...payload }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data as { room?: PRoom; unchanged?: boolean };
}
let actx: AudioContext | null = null;
function tick() { // soft card-snap sound for each dealt card
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    actx ??= new AC(); const o = actx.createOscillator(), g = actx.createGain(), t0 = actx.currentTime;
    o.type = "triangle"; o.frequency.setValueAtTime(1300, t0); o.frequency.exponentialRampToValueAtTime(500, t0 + 0.05);
    g.gain.setValueAtTime(0.05, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.06); o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + 0.07);
  } catch { /* sound is optional */ }
}
function chime() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.5); o.onended = () => void ctx.close();
  } catch { /* sound is optional */ }
}

export default function Home() {
  const [identity, setIdentity] = useState({ id: "", secret: "", name: "" });
  const [name, setName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [pick, setPick] = useState<Kind>("satti");
  const [botLevel, setBotLevel] = useState<Diff>("medium");
  const [room, setRoom] = useState<PRoom | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sound, setSound] = useState(true);
  const [copied, setCopied] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Announcement[]>([]);
  const [dealK, setDealK] = useState<number | null>(null);
  const [popup, setPopup] = useState<{ name: string; count: number; what: string } | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const noticeSeen = useRef<{ room: string; id: string | null } | null>(null);
  const revisionRef = useRef(0);
  const live = useRef(false);
  const seen = useRef<{ room: string; ids: Set<string> } | null>(null);
  const dealSeen = useRef<{ room: string; id: number | undefined } | null>(null);

  useEffect(() => {
    const v = getIdentity(); setIdentity(v); setName(v.name);
    const code = new URLSearchParams(window.location.search).get("room");
    if (code) setRoomCode(code.toUpperCase());
  }, []);

  const skew = useRef(0); // server clock minus my clock, so every player sees the same countdown
  const soundRef = useRef(true); soundRef.current = sound;
  const accept = useCallback((r: PRoom) => { skew.current = r.serverNow - Date.now(); setRoom(prev => {
    if (prev?.id === r.id && prev.revision > r.revision) return prev; // never go backwards
    revisionRef.current = r.revision; return r;
  }); }, []);
  const creds = useMemo(() => ({ playerId: identity.id, secret: identity.secret }), [identity.id, identity.secret]);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setError(""); setBusy(true);
    try { const d = await api(action, { ...creds, roomId: room?.id, ...extra }); if (d.room) accept(d.room); return d.room ?? null; }
    catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); return null; }
    finally { setBusy(false); }
  }
  const refresh = useCallback(async (id: string) => {
    try { const d = await api("view", { ...creds, roomId: id, since: revisionRef.current }); if (d.room) accept(d.room); } catch { /* retry on next tick */ }
  }, [accept, creds]);

  // Realtime: the server broadcasts a version nudge; each client then fetches its own private view. Polling is the slow fallback.
  useEffect(() => {
    if (!room?.id || !creds.secret) return;
    const id = room.id, sb = realtime();
    const ch = sb?.channel(`room-${id}`).on("broadcast", { event: "v" }, ({ payload }) => { if (Number(payload?.version) > revisionRef.current) void refresh(id); })
      .subscribe(s => { live.current = s === "SUBSCRIBED"; });
    let tick = 0;
    const poll = window.setInterval(() => { if (!live.current || ++tick % 4 === 0) void refresh(id); }, 2500);
    return () => { live.current = false; window.clearInterval(poll); if (ch && sb) void sb.removeChannel(ch); };
  }, [creds.secret, refresh, room?.id]);

  const isSatti = room?.game === "satti";
  const sr = room && isSatti && room.state ? (room.state as GameState) : null;
  const t = room && room.game === "325" && room.state ? (room.state as State325) : null;
  const pk = room && isPoker(room.game) && room.state ? (room.state as PokerState) : null;
  const isHost = room?.host_id === identity.id;
  const inLobby = !!room && room.status === "waiting";
  const dealing = dealK !== null;

  // Deal animation: when a new deal arrives, cards are dealt one at a time. Never replayed for a table you just rejoined.
  const dealId = (room?.state as { dealId?: number } | null)?.dealId;
  useEffect(() => {
    if (!room) { dealSeen.current = null; setDealK(null); return; }
    if (!dealSeen.current || dealSeen.current.room !== room.id) { dealSeen.current = { room: room.id, id: dealId }; return; }
    if (dealId === undefined || dealSeen.current.id === dealId) return;
    const prevDeal = dealSeen.current.id; dealSeen.current.id = dealId; let done = false;
    const pokerGame = isPoker(room.game), total = pokerGame ? ((room.state as PokerState | null)?.dealOrder.length ?? 0) * ((room.state as PokerState | null)?.per ?? 2) : room.game === "satti" ? 52 : 30;
    const step = pokerGame ? 45 : room.game === "satti" ? 60 : 90, what = room.game === "satti" ? "kings" : "aces";
    const voided = (room.state as { voided?: { seat: number; count: number; post: boolean }[] }).voided ?? [], names = room.seats.map(x => x.name);
    let dead = false; const sleep = (ms: number) => new Promise<void>(r => window.setTimeout(r, ms));
    const pass = async () => { for (let k = 0; k <= total && !dead; k++) { setDealK(k); if (k && soundRef.current) tick(); await sleep(step); } await sleep(400); };
    (async () => { // dealt one card at a time; a voided deal (3+ kings / aces) is dealt, called out in a popup, then dealt again
      for (const v of voided) {
        if (v.post) setDealK(total); else await pass();
        if (dead) return;
        setPopup({ name: names[v.seat] ?? "A player", count: v.count, what }); await sleep(3300); setPopup(null);
        if (dead) return;
      }
      await pass(); if (!dead) { done = true; setDealK(null); }
    })();
    return () => { dead = true; setPopup(null); if (!done && dealSeen.current) dealSeen.current.id = prevDeal; }; // an interrupted animation (e.g. React dev double-effect) restarts instead of leaving the table stuck "dealing"
  }, [dealId, room?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The host's browser paces the bots (about one move a second); the server decides every move.
  useEffect(() => {
    if (!room || !room.botTurn || dealing) return;
    const id = window.setTimeout(() => { void api("bot", { ...creds, roomId: room.id, expectedVersion: room.revision }).then(d => d.room && accept(d.room)).catch(() => {}); }, (room.game === "325" ? 1100 : isPoker(room.game) ? 1000 : 900) + (isHost ? 0 : 1500 + Math.random() * 1000)); // the host paces bots; anyone else steps in if the host's tab is asleep
    return () => window.clearTimeout(id);
  }, [room?.revision, room?.botTurn, room?.id, isHost, dealing, creds, accept]); // eslint-disable-line react-hooks/exhaustive-deps

  // Turn timer. The server owns the deadline; any seated player reports an expired clock and the server auto-plays.
  useEffect(() => {
    const dl = room?.deadline, id = room?.id;
    if (!dl || !id) { setLeft(null); return; }
    let fired = false;
    const run = () => {
      const l = Math.ceil((dl - (Date.now() + skew.current)) / 1000); setLeft(Math.max(0, l));
      if (l <= 0 && !fired) { fired = true; window.setTimeout(() => { void api("timeout", { ...creds, roomId: id }).then(d => d.room && accept(d.room)).catch(() => {}); }, 150 + Math.random() * 700); }
    };
    run(); const iv = window.setInterval(run, 250); return () => window.clearInterval(iv);
  }, [room?.deadline, room?.id, creds, accept]);
  useEffect(() => { // "X ran out of time" notice, shown once to everyone
    if (!room) { noticeSeen.current = null; return; }
    if (noticeSeen.current?.room !== room.id) { noticeSeen.current = { room: room.id, id: room.notice?.id ?? null }; return; }
    const n = room.notice; if (!n || noticeSeen.current.id === n.id) return;
    noticeSeen.current.id = n.id; const a = { id: n.id, playerId: "", clear: 0, text: n.text.toUpperCase(), revision: room.revision };
    setToasts(x => [...x, a].slice(-3)); window.setTimeout(() => setToasts(x => x.filter(y => y.id !== a.id)), 4200);
  }, [room]);

  // CLEAR announcements: shown once each, never replayed.
  useEffect(() => {
    if (!room || !sr) { seen.current = null; return; }
    if (seen.current?.room !== room.id) { seen.current = { room: room.id, ids: new Set(sr.activity.map(a => a.id)) }; return; }
    const fresh = sr.activity.filter(a => !seen.current!.ids.has(a.id));
    if (!fresh.length) return;
    fresh.forEach(a => { seen.current!.ids.add(a.id); window.setTimeout(() => setToasts(x => x.filter(y => y.id !== a.id)), 5200); });
    setToasts(x => [...x, ...fresh].slice(-3)); if (sound) chime();
  }, [room, sr, sound]);
  useEffect(() => { setSelected(null); setHover(null); }, [room?.revision]);

  // Satti view model
  const me = sr?.players.find(p => p.id === identity.id);
  const myIndex = sr ? sr.players.findIndex(p => p.id === identity.id) : -1;
  const current = sr?.players[sr.turn];
  const playing = sr?.status === "playing";
  const myTurn = !!sr && playing && current?.id === identity.id;
  const moves = useMemo(() => sortHand(me?.playableCards ?? []), [me?.playableCards]);
  const playableKeys = useMemo(() => new Set(moves.map(cardKey)), [moves]);
  const hand = useMemo(() => (dealing ? [] : sortHand(me?.hand ?? [])), [me?.hand, dealing]);
  const handsPlayed = sr?.handsPlayed ?? 0, totalHands = sr?.totalHands ?? 0;
  const handOver = sr?.status === "finished" && handsPlayed < totalHands;
  const gameOver = sr?.status === "finished" && handsPlayed >= totalHands;
  const winnerName = sr?.players.find(p => p.id === sr.winner)?.name;

  const players = useMemo(() => {
    const base = (sr?.players ?? t?.players.map(p => ({ ...p, clear: 0, score: 0 })) ?? []) as GameState["players"];
    const n = base.length;
    return dealK === null || n === 0 ? base : base.map((p, i) => ({ ...p, cardsLeft: Math.min(p.cardsLeft, Math.floor((dealK + n - 1 - i) / n)) }));
  }, [sr, t, dealK]);
  const ordered = myIndex < 0 ? players : [...players.slice(myIndex), ...players.slice(0, myIndex)];
  const log = [...(sr?.activity ?? [])].reverse().slice(0, 4);
  const meIdx325 = t ? t.players.findIndex(p => p.id === identity.id) : -1;
  const meIdxPk = pk ? pk.players.findIndex(p => p.id === identity.id) : -1;
  const dealFx = dealK !== null && room ? <>
    {pk ? <PokerDeal k={dealK} st={pk} me={Math.max(0, meIdxPk)} /> : <DealFx k={dealK} n={room.seats.length} me={isSatti ? myIndex : meIdx325} />}
    <AnimatePresence>{popup && <motion.div key="rd" className="redeal-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="redeal-modal" initial={{ scale: 0.85, y: 12 }} animate={{ scale: 1, y: 0 }}>
        <div className="rd-cards">{Array.from({ length: popup.count }, (_, k) => <motion.span key={k} className="rd-card" initial={{ rotate: -20, y: -20, opacity: 0 }} animate={{ rotate: (k - (popup.count - 1) / 2) * 8, y: 0, opacity: 1 }} transition={{ delay: 0.15 * k }}>{popup.what === "kings" ? "K" : "A"}</motion.span>)}</div>
        <h3>{popup.name} has {popup.count} {popup.what}</h3><p>THE CARDS WILL BE RE-DEALT</p>
      </motion.div></motion.div>}</AnimatePresence></> : null;

  async function createRoom() {
    if (!name.trim()) return setError("Enter your name first.");
    localStorage.setItem("satti-player-name", name.trim());
    await act("create", { game: pick, name: name.trim() });
  }
  async function joinRoom() {
    if (!name.trim()) return setError("Enter your name first.");
    if (!roomCode.trim()) return setError("Enter a room code.");
    localStorage.setItem("satti-player-name", name.trim());
    await act("join", { code: roomCode.trim(), name: name.trim() });
  }
  const play = (card: Card) => { if (room && myTurn && playableKeys.has(cardKey(card))) void act("play", { card }); };
  const copyInvite = async () => { if (!room) return; await navigator.clipboard.writeText(`${window.location.origin}/?room=${room.code}`); setCopied(true); window.setTimeout(() => setCopied(false), 1800); };
  const leave = () => { setRoom(null); setToasts([]); revisionRef.current = 0; };
  const clock = !dealing && left !== null && room?.timer ? <TimerBar left={left} total={room.timer} /> : null;
  const maxSeats = room ? (room.game === "satti" ? 6 : room.game === "325" ? 3 : room.game === "fruit" ? 7 : 8) : 0;
  const canStart = !!room && (room.game === "325" ? room.seats.length === 3 : room.seats.length >= 2);

  return (
    <MotionConfig reducedMotion="user">
      <main className={`shell ${room ? "in-game" : ""} theme-${room?.game ?? pick}`}>
        <header className="topbar">
          <a className="brand" href="#"><span className="brand-mark">C</span><span>CARDROOM<small>CLASSIC CARD GAMES, DEALT ONLINE</small></span></a>
          <div className="top-actions"><span className="live-dot" /> PRIVATE TABLES <button className="icon-btn" onClick={() => setSound(!sound)} aria-label="Toggle sound">{sound ? <Volume2 size={17} /> : <VolumeX size={17} />}</button></div>
        </header>
        {!room ? (
          <section className="landing">
            <div className="hero-copy">
              <div className="eyebrow"><span /> A LITTLE FRIENDLY COMPETITION</div>
              <h1>The table<br /><em>is yours.</em></h1>
              <p className="lead">Pick a game, bring your crew — or fill the empty seats with bots.</p>
              <div className="game-picks">{(Object.keys(GAMES) as Kind[]).map(k => <button key={k} className={`game-pick ${pick === k ? "on" : ""}`} onClick={() => setPick(k)}>
                <b>{GAMES[k].name}</b><span>{GAMES[k].blurb}</span><small>{GAMES[k].players}</small></button>)}</div>
              <div className="name-field"><label>YOUR TABLE NAME</label><input value={name} onChange={e => setName(e.target.value)} placeholder="What should friends call you?" maxLength={18} /></div>
              <div className="entry-actions">
                <button className="primary-btn" onClick={createRoom} disabled={busy || !identity.id}><Plus size={17} /> Create a {GAMES[pick].name} table</button>
                <div className="join-box"><input value={roomCode} onChange={e => setRoomCode(e.target.value.toUpperCase())} placeholder="ROOM CODE" maxLength={8} /><button onClick={joinRoom} disabled={busy}><DoorOpen size={17} /> Join</button></div>
              </div>
              <button className="rules-link" onClick={() => setShowRules(true)}>How to play <span>↗</span></button>
              {error && <p className="error">{error}</p>}
            </div>
            <div className="hero-art"><div className="table-glow" /><div className="orbit orbit-one" /><div className="orbit orbit-two" />
              <div className="hero-card hero-card-a"><span>Q</span><b>♥</b><small>Q</small></div><div className="hero-card hero-card-b"><span>7</span><b>♠</b><small>7</small></div><div className="hero-card hero-card-c"><span>A</span><b>♦</b><small>A</small></div>
              <div className="hero-caption"><span>✦</span> THE NEXT HAND IS YOURS</div>
            </div>
            <footer className="landing-foot"><span>♠ &nbsp; ♥ &nbsp; ♦ &nbsp; ♣</span><span>MADE FOR THE FRIENDS WHO MAKE THE GAME</span><span>EST. ANYTIME</span></footer>
          </section>
        ) : (
          <section className="game-wrap">
            <div className="game-head"><button className="back-link" onClick={leave}><ArrowLeft size={16} /> Leave table</button><div className="room-meta"><span>{GAMES[room.game].name.toUpperCase()}</span><b>{room.code}</b><button onClick={copyInvite}><Copy size={14} />{copied ? "Copied" : "Invite friends"}</button></div><button className="rules-link" onClick={() => setShowRules(true)}>How to play <span>?</span></button><div className="players-count"><Users size={15} /> {room.seats.length} PLAYERS</div></div>
            {inLobby ? (
              <div className="lobby-card">
                <div className="eyebrow"><span /> {GAMES[room.game].name.toUpperCase()} · TABLE OPEN</div><h2>Gather your people.</h2><p>Share the room code. {room.game === "325" ? "3-2-5 needs exactly three players." : room.game === "satti" ? "Satti seats 2 to 6 players." : `${GAMES[room.game].name} seats 2 to ${maxSeats} players.`}</p>
                <div className="invite-code">{room.code}<button onClick={copyInvite}><Copy size={16} /></button></div>
                <div className="seated-list">{room.seats.map(s => <div className="seated" key={s.id}><div className="avatar">{s.bot ? <Bot size={15} /> : s.name.slice(0, 1).toUpperCase()}</div><span>{s.name}</span>
                  {s.id === room.host_id && <Crown size={14} />}
                  {s.bot && <span className="bot-ctl">{isHost ? <select value={s.bot} onChange={e => void act("setBot", { botId: s.id, difficulty: e.target.value })}>{DIFFS.map(d => <option key={d} value={d}>{d}</option>)}</select> : <em>{s.bot}</em>}
                    {isHost && <button onClick={() => void act("removeBot", { botId: s.id })} aria-label="Remove bot"><X size={14} /></button>}</span>}</div>)}</div>
                {isHost && room.seats.length < maxSeats && <div className="bot-add"><Bot size={16} /> Add a bot <select value={botLevel} onChange={e => setBotLevel(e.target.value as Diff)}>{DIFFS.map(d => <option key={d} value={d}>{d}</option>)}</select>
                  <button className="ghost-btn" disabled={busy} onClick={() => void act("addBot", { difficulty: botLevel })}>+ Add</button></div>}
                {isPoker(room.game) && <div className="bot-add pk-cfg">♠ Blinds {isHost ? <select value={BLINDS.findIndex(b => b[0] === room.cfg.sb)} onChange={e => void act("setPoker", { blinds: Number(e.target.value), stack: room.cfg.stack, cur: room.cfg.cur ?? "$" })}>{BLINDS.map((b, k) => <option key={k} value={k}>{b[0]} / {b[1]}</option>)}</select> : <em className="timer-val">{room.cfg.sb} / {room.cfg.bb}</em>}
                  &nbsp; Buy-in {isHost ? <select value={room.cfg.stack} onChange={e => void act("setPoker", { blinds: BLINDS.findIndex(b => b[0] === room.cfg.sb), stack: Number(e.target.value), cur: room.cfg.cur ?? "$" })}>{STACKS.map(v => <option key={v} value={v}>{room.cfg.cur ?? "$"}{v.toLocaleString("en-US")} ({Math.round(v / room.cfg.bb)} BB)</option>)}</select> : <em className="timer-val">{room.cfg.cur ?? "$"}{room.cfg.stack.toLocaleString("en-US")}</em>}
                  &nbsp; Currency {isHost ? <select value={room.cfg.cur ?? "$"} onChange={e => void act("setPoker", { blinds: BLINDS.findIndex(b => b[0] === room.cfg.sb), stack: room.cfg.stack, cur: e.target.value })}>{["$", "₹", "€", "£", ""].map(c => <option key={c} value={c}>{c || "None (plain chips)"}</option>)}</select> : <em className="timer-val">{room.cfg.cur || "None"}</em>}</div>}
                <div className="bot-add">⏱ Turn timer {isHost ? <select value={room.timer} onChange={e => void act("setTimer", { timer: Number(e.target.value) })}>{[0, 10, 15, 20, 30, 45, 60, 90].map(v => <option key={v} value={v}>{v ? `${v}s per move` : "Off"}</option>)}</select> : <em className="timer-val">{room.timer ? `${room.timer}s per move` : "Off"}</em>}</div>
                {isHost ? <button className="primary-btn start-btn" onClick={() => act("start")} disabled={busy || !canStart}>Start game <span>→</span></button> : <p className="waiting-note">Waiting for the host to deal the cards…</p>}
                {!canStart && <p className="hint">{room.game === "325" ? "Exactly 3 players are needed (add bots to fill seats)." : "At least 2 players are needed."}</p>}
                {error && <p className="error">{error}</p>}
              </div>
            ) : pk ? (
              <TablePoker room={room} st={pk} meId={identity.id} busy={busy} dealing={dealing} dealK={dealK} dealFx={dealFx} clock={clock} toasts={toasts} isHost={isHost} error={error}
                onAct={(a, x) => void act(a, x ?? {})} onLeave={leave} />
            ) : t ? (
              <Table325 room={room} st={t} meId={identity.id} busy={busy} dealing={dealing} dealFx={dealFx} players={players} isHost={isHost} error={error} clock={clock} toasts={toasts}
                selected={selected} setSelected={setSelected} onTrump={(s: Suit) => void act("trump", { suit: s })} onPlay={c => void act("play", { card: c })}
                onGive={(c, i) => void act("give", { card: c, index: i })} onNext={() => void act("next")} />
            ) : sr && (
              <div className="table-scene">
                <div className="table-topline">
                  <span>{dealing ? "DEALING…" : gameOver ? "GAME COMPLETE" : handOver ? "HAND COMPLETE" : myTurn ? "YOUR TURN" : `WAITING FOR ${(current?.name || "PLAYER").toUpperCase()}`}</span>
                  {myTurn && !dealing && <span className="turn-compact"><span className="pulse" /> {moves.length} {moves.length === 1 ? "MOVE" : "MOVES"}</span>}
                  <span>HAND {Math.min(handsPlayed + (handOver || gameOver ? 0 : 1), totalHands)} / {totalHands}</span>
                </div>
                {clock}
                <div className="pn-stage">
                  <div className="pn-oval"><div className="pn-brand">SATTI <span>✦</span> TABLE</div><Board board={sr.board} /></div>
                  <Toasts items={toasts} />{dealFx}
                  {ordered.map((p, i) => <Seat key={p.id} p={p} i={i} n={ordered.length} me={p.id === identity.id} host={p.id === room.host_id} showScore={totalHands > 1} active={!dealing && !!playing && current?.id === p.id} />)}
                </div>
                <div className="move-slot"><AnimatePresence mode="wait">
                  {myTurn && !dealing && <MoveBar key={`m${room.revision}`} moves={moves} onPlay={play} onPass={() => void act("pass")} onHover={setHover} busy={busy} note={sr.mustPlaySevenHearts ? "FIRST MOVE: 7♥" : undefined} />}
                </AnimatePresence></div>
                <Fan hand={hand} playable={playableKeys} myTurn={myTurn && !dealing} selected={selected} hover={hover} busy={busy} onSelect={setSelected} onPlay={play} />
                {log.length > 0 && <div className="activity-log" aria-label="Game activity">{log.map(a => <span key={a.id}>✦ {a.text}</span>)}</div>}
                {error && <p className="error">{error}</p>}
              </div>
            )}
          </section>
        )}
        {sr && (handOver || gameOver) && room && (
          <motion.div className="hand-complete-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
            <div className="hand-complete-modal">
              <div className="modal-header"><Crown size={28} /> {gameOver ? "GAME COMPLETE" : "HAND COMPLETE"}</div>
              <p className="winner-text">{gameOver ? `${winnerName} wins the game!` : `${winnerName} won the hand!`}</p>
              <div className="hand-scores">{[...sr.players].sort((a, b) => a.score - b.score).map(p => (
                <div key={p.id} className={`score-row ${p.id === sr.winner ? "winner" : ""}`}><span className="score-name">{p.name}{p.id === identity.id ? " (YOU)" : ""}</span><span className="score-value">{p.score} pts</span></div>))}</div>
              <p className="hands-remaining">{gameOver ? "Lowest total wins." : `Hand ${handsPlayed} of ${totalHands} complete.`}</p>
              {handOver && (isHost ? <button className="primary-btn" onClick={() => void act("next")} disabled={busy}>Deal next hand <span>→</span></button> : <p className="waiting-note">Waiting for the host to deal…</p>)}
              {gameOver && <button className="primary-btn" onClick={leave}>Back to lobby</button>}
              {error && <p className="error">{error}</p>}
            </div>
          </motion.div>
        )}
        <HowToPlay open={showRules} onClose={() => setShowRules(false)} game={room?.game ?? pick} />
        <footer className="site-foot"><span>© CARDROOM</span><span>PLAY NICE. PLAY SMART.</span><span>♠ ♥ ♦ ♣</span></footer>
      </main>
    </MotionConfig>
  );
}
