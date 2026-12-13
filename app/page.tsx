"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { ArrowLeft, Copy, Crown, DoorOpen, Plus, Users, Volume2, VolumeX } from "lucide-react";
import { cardKey, SUITS, type Announcement, type Card, type Room } from "@/lib/game";
import { Board, Fan, MoveBar, Seat, Toasts } from "@/components/Table";

const sortHand = (hand: Card[]) => [...hand].sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || a.rank - b.rank);
const LAST_ROOM = "satti-last-room";

let supabase: SupabaseClient | null = null;
let authReady: Promise<void> | null = null;
function client() {
  if (!supabase) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error("Add your Supabase URL and anon key to .env.local first.");
    supabase = createClient(url, key);
  }
  return supabase;
}
/** Realtime only delivers rows the RLS policy allows, which needs a (guest) auth session. Failure just means polling is used. */
function ensureAuth() {
  if (!authReady) authReady = (async () => {
    const sb = client();
    const { data } = await sb.auth.getSession();
    if (!data.session) await sb.auth.signInAnonymously().catch(() => {});
  })();
  return authReady;
}
function getIdentity() {
  if (typeof window === "undefined") return { id: "", secret: "", name: "" };
  let id = localStorage.getItem("satti-player-id");
  let secret = localStorage.getItem("satti-player-secret");
  if (!id) { id = crypto.randomUUID(); localStorage.setItem("satti-player-id", id); }
  if (!secret) { secret = crypto.randomUUID(); localStorage.setItem("satti-player-secret", secret); }
  return { id, secret, name: localStorage.getItem("satti-player-name") || "" };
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
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sound, setSound] = useState(true);
  const [copied, setCopied] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Announcement[]>([]);
  const revisionRef = useRef(0);
  const requestGenRef = useRef(0);
  const live = useRef(false); // true while the Realtime channel is subscribed
  const seen = useRef<{ room: string; ids: Set<string> } | null>(null);

  useEffect(() => {
    const v = getIdentity(); setIdentity(v); setName(v.name);
    const code = new URLSearchParams(window.location.search).get("room");
    if (code) setRoomCode(code.toUpperCase());
  }, []);

  const acceptRoom = useCallback((incoming: Room, gen: number) => {
    setRoom(prev => {
      if (gen !== requestGenRef.current) return prev;
      if (prev?.id === incoming.id && prev.revision > incoming.revision) return prev; // never go backwards
      revisionRef.current = incoming.revision;
      return incoming;
    });
  }, []);

  const me = room?.state.players.find(p => p.id === identity.id);
  const myIndex = room ? room.state.players.findIndex(p => p.id === identity.id) : -1;
  const current = room?.state.players[room.state.turn];
  const playing = room?.state.status === "playing";
  const myTurn = !!room && playing && current?.id === identity.id;
  const moves = useMemo(() => sortHand(me?.playableCards ?? []), [me?.playableCards]);
  const playableKeys = useMemo(() => new Set(moves.map(cardKey)), [moves]);
  const hand = useMemo(() => sortHand(me?.hand ?? []), [me?.hand]);
  const canPass = myTurn && moves.length === 0;
  const isHost = room?.host_id === identity.id;
  const handsPlayed = room?.state.handsPlayed ?? 0, totalHands = room?.state.totalHands ?? 0;
  const handOver = room?.state.status === "finished" && handsPlayed < totalHands;
  const gameOver = room?.state.status === "finished" && handsPlayed >= totalHands;
  const winnerName = room?.state.players.find(p => p.id === room.state.winner)?.name;

  async function action(fn: string, args: Record<string, unknown>) {
    setError(""); setBusy(true);
    const gen = ++requestGenRef.current;
    try {
      await ensureAuth();
      const { data, error: rpcError } = await client().rpc(fn, args);
      if (rpcError) throw rpcError;
      if (data?.room) { acceptRoom(data.room as Room, gen); localStorage.setItem(LAST_ROOM, data.room.id); }
      return data;
    } catch (e) { setError(e instanceof Error ? e.message : (e as { message?: string })?.message || "Something went wrong."); return null; }
    finally { setBusy(false); }
  }

  const loadRoom = useCallback(async (id: string) => {
    if (!identity.id || !identity.secret) return;
    await ensureAuth();
    const gen = ++requestGenRef.current;
    const { data, error: rpcError } = await client().rpc("satti_get_room", { p_room_id: id, p_player_id: identity.id, p_player_secret: identity.secret });
    if (rpcError) throw rpcError;
    if (!data?.room) throw new Error("Room not found.");
    acceptRoom(data.room as Room, gen);
  }, [acceptRoom, identity.id, identity.secret]);

  // Rejoin the last table after a refresh.
  useEffect(() => {
    if (!identity.secret) return;
    const id = localStorage.getItem(LAST_ROOM);
    if (id) loadRoom(id).catch(() => localStorage.removeItem(LAST_ROOM));
  }, [identity.secret, loadRoom]);

  // Realtime pushes a nudge; the authoritative, sanitized room always comes from satti_get_room. Polling is the slow fallback.
  useEffect(() => {
    if (!room?.id || !identity.secret) return;
    const roomId = room.id; let channel: ReturnType<SupabaseClient["channel"]> | null = null; let stop = false;
    void ensureAuth().then(() => {
      if (stop) return;
      channel = client().channel(`satti-room-${roomId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "satti_room_public", filter: `id=eq.${roomId}` },
          payload => { if (Number((payload.new as { revision?: number }).revision) > revisionRef.current) void loadRoom(roomId).catch(() => {}); })
        .subscribe(status => { live.current = status === "SUBSCRIBED"; });
    });
    let tick = 0;
    const poll = window.setInterval(() => { if (!live.current || ++tick % 4 === 0) loadRoom(roomId).catch(() => {}); }, 2500);
    return () => { stop = true; live.current = false; window.clearInterval(poll); if (channel) void client().removeChannel(channel); };
  }, [identity.secret, loadRoom, room?.id]);

  // CLEAR announcements: every id is shown exactly once; history present on arrival is never replayed.
  useEffect(() => {
    if (!room) { seen.current = null; setToasts([]); return; }
    if (seen.current?.room !== room.id) { seen.current = { room: room.id, ids: new Set(room.state.activity.map(a => a.id)) }; return; }
    const fresh = room.state.activity.filter(a => !seen.current!.ids.has(a.id));
    if (!fresh.length) return;
    fresh.forEach(a => { seen.current!.ids.add(a.id); window.setTimeout(() => setToasts(t => t.filter(x => x.id !== a.id)), 5200); });
    setToasts(t => [...t, ...fresh].slice(-3));
    if (sound) chime();
  }, [room, sound]);

  useEffect(() => { if (!myTurn) { setSelected(null); setHover(null); } }, [myTurn, room?.revision]);

  const creds = { p_player_id: identity.id, p_player_secret: identity.secret };
  async function createRoom() {
    if (!name.trim()) return setError("Enter your name first.");
    localStorage.setItem("satti-player-name", name.trim());
    await action("satti_create_room", { p_name: name.trim(), ...creds });
  }
  async function joinRoom(code = roomCode) {
    if (!name.trim()) return setError("Enter your name first.");
    if (!code.trim()) return setError("Enter a room code.");
    localStorage.setItem("satti-player-name", name.trim());
    await action("satti_join_room", { p_code: code.trim().toUpperCase(), p_name: name.trim(), ...creds });
  }
  const play = async (card: Card) => { if (room && myTurn && playableKeys.has(cardKey(card))) { setSelected(null); await action("satti_play_card", { p_room_id: room.id, ...creds, p_card: card }); } };
  const pass = async () => { if (room && canPass) await action("satti_pass_turn", { p_room_id: room.id, ...creds }); };
  const start = async () => { if (room) await action("satti_start_game", { p_room_id: room.id, ...creds }); };
  const nextHand = async () => { if (room) await action("satti_next_hand", { p_room_id: room.id, ...creds }); };
  async function copyInvite() {
    if (!room) return;
    await navigator.clipboard.writeText(`${window.location.origin}/?room=${room.code}`);
    setCopied(true); window.setTimeout(() => setCopied(false), 1800);
  }
  function leaveRoom() { requestGenRef.current += 1; localStorage.removeItem(LAST_ROOM); setRoom(null); }

  const players = room?.state.players ?? [];
  const ordered = myIndex < 0 ? players : [...players.slice(myIndex), ...players.slice(0, myIndex)]; // you first => bottom seat
  const log = [...(room?.state.activity ?? [])].reverse().slice(0, 4);

  return (
    <MotionConfig reducedMotion="user">
      <main className="shell">
        <header className="topbar">
          <a className="brand" href="#"><span className="brand-mark">S</span><span>SATTI<small>THE CLASSIC, DEALT ONLINE</small></span></a>
          <div className="top-actions"><span className="live-dot" /> PRIVATE TABLES <button className="icon-btn" onClick={() => setSound(!sound)} aria-label="Toggle sound">{sound ? <Volume2 size={17} /> : <VolumeX size={17} />}</button></div>
        </header>
        {!room ? (
          <section className="landing">
            <div className="hero-copy">
              <div className="eyebrow"><span /> A LITTLE FRIENDLY COMPETITION</div>
              <h1>The table<br /><em>is yours.</em></h1>
              <p className="lead">Your people. Your cards. Your bragging rights.<br />Bring your crew together for a game of Satti.</p>
              <div className="name-field"><label>YOUR TABLE NAME</label><input value={name} onChange={(event) => setName(event.target.value)} placeholder="What should friends call you?" maxLength={18} /></div>
              <div className="entry-actions">
                <button className="primary-btn" onClick={createRoom} disabled={busy || !identity.id}><Plus size={17} /> Create a private table</button>
                <div className="join-box"><input value={roomCode} onChange={(event) => setRoomCode(event.target.value.toUpperCase())} placeholder="ROOM CODE" maxLength={6} /><button onClick={() => joinRoom()} disabled={busy}><DoorOpen size={17} /> Join</button></div>
              </div>
              <button className="rules-link" onClick={() => setShowRules(!showRules)}>How to play <span>↗</span></button>
              {showRules && <div className="rules-panel"><b>The basics</b><p>Build each suit outward from its 7, placing the next higher or lower rank. Play one legal card on your turn. If you have no legal move, pass. First player to empty their hand wins the hand. First move must be 7♥. Game plays N hands (N = players). Score = sum of remaining cards (A=1, J=11, Q=12, K=13). Lowest total after all hands wins. CLEAR shows how many cards can be played in optimal sequence.</p></div>}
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
            <div className="game-head"><button className="back-link" onClick={leaveRoom}><ArrowLeft size={16} /> Leave table</button><div className="room-meta"><span>PRIVATE TABLE</span><b>{room.code}</b><button onClick={copyInvite}><Copy size={14} />{copied ? "Copied" : "Invite friends"}</button></div><div className="players-count"><Users size={15} /> {players.length} PLAYERS</div></div>
            {room.status === "waiting" || room.state.status === "lobby" ? (
              <div className="lobby-card">
                <div className="eyebrow"><span /> TABLE OPEN</div><h2>Gather your people.</h2><p>Share the room code. The game begins when everyone is seated.</p>
                <div className="invite-code">{room.code}<button onClick={copyInvite}><Copy size={16} /></button></div>
                <div className="seated-list">{players.map(p => <div className="seated" key={p.id}><div className="avatar">{p.name.slice(0, 1).toUpperCase()}</div><span>{p.name}</span>{p.id === room.host_id && <Crown size={14} />}</div>)}</div>
                {isHost ? <button className="primary-btn start-btn" onClick={start} disabled={busy || players.length < 2}>Start game <span>→</span></button> : <p className="waiting-note">Waiting for the host to deal the cards…</p>}
                {players.length < 2 && <p className="hint">At least 2 players are needed.</p>}
                {error && <p className="error">{error}</p>}
              </div>
            ) : (
              <div className="table-scene">
                <div className="table-topline">
                  <span>{gameOver ? "GAME COMPLETE" : handOver ? "HAND COMPLETE" : myTurn ? "YOUR TURN" : `WAITING FOR ${(current?.name || "PLAYER").toUpperCase()}`}</span>
                  {myTurn && <span className="turn-compact"><span className="pulse" /> {moves.length} {moves.length === 1 ? "MOVE" : "MOVES"}</span>}
                  <span>HAND {Math.min(handsPlayed + (handOver || gameOver ? 0 : 1), totalHands)} / {totalHands}</span>
                </div>
                <div className="pn-stage">
                  <div className="pn-oval"><div className="pn-brand">SATTI <span>✦</span> CLUB</div><Board board={room.state.board} /></div>
                  <Toasts items={toasts} />
                  {ordered.map((p, i) => <Seat key={p.id} p={p} i={i} n={ordered.length} me={p.id === identity.id} host={p.id === room.host_id} showScore={totalHands > 1}
                    active={!!playing && current?.id === p.id} />)}
                </div>
                <div className="move-slot"><AnimatePresence mode="wait">
                  {myTurn && <MoveBar key={`m${room.revision}`} moves={moves} onPlay={play} onPass={pass} onHover={setHover} busy={busy} note={room.state.mustPlaySevenHearts ? "FIRST MOVE: 7♥" : undefined} />}
                </AnimatePresence></div>
                <Fan hand={hand} playable={playableKeys} myTurn={myTurn} selected={selected} hover={hover} busy={busy} onSelect={setSelected} onPlay={play} />
                {log.length > 0 && <div className="activity-log" aria-label="Game activity">{log.map(a => <span key={a.id}>✦ {a.text}</span>)}</div>}
                {error && <p className="error">{error}</p>}
              </div>
            )}
          </section>
        )}
        {(handOver || gameOver) && room && (
          <motion.div className="hand-complete-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
            <div className="hand-complete-modal">
              <div className="modal-header"><Crown size={28} /> {gameOver ? "GAME COMPLETE" : "HAND COMPLETE"}</div>
              <p className="winner-text">{gameOver ? `${winnerName} wins the game!` : `${winnerName} won the hand!`}</p>
              <div className="hand-scores">{[...players].sort((a, b) => a.score - b.score).map(p => (
                <div key={p.id} className={`score-row ${p.id === room.state.winner ? "winner" : ""}`}><span className="score-name">{p.name}{p.id === identity.id ? " (YOU)" : ""}</span><span className="score-value">{p.score} pts</span></div>))}</div>
              <p className="hands-remaining">{gameOver ? "Lowest total wins." : `Hand ${handsPlayed} of ${totalHands} complete.`}</p>
              {handOver && (isHost ? <button className="primary-btn" onClick={nextHand} disabled={busy}>Deal next hand <span>→</span></button> : <p className="waiting-note">Waiting for the host to deal…</p>)}
              {gameOver && <button className="primary-btn" onClick={leaveRoom}>Back to lobby</button>}
              {error && <p className="error">{error}</p>}
            </div>
          </motion.div>
        )}
        <footer className="site-foot"><span>© SATTI CLUB</span><span>PLAY NICE. PLAY SMART.</span><span>♠ ♥ ♦ ♣</span></footer>
      </main>
    </MotionConfig>
  );
}
