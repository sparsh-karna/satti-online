"use client";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Crown } from "lucide-react";
import { rankLabel, type Announcement, type Card } from "@/lib/game";
import type { PRoom, PokerState } from "@/lib/platform";
import { SYMBOL, Toasts } from "@/components/Table";

let CUR = "$"; // currency symbol for this table ("" = plain chips)
const $ = (n: number) => `${CUR}${n.toLocaleString("en-US")}`;
const red = (s: string) => s === "H" || s === "D";
const ck = (c: Card) => c.suit + c.rank;
type P = PokerState["players"][number];

function PCard({ c, sel, dim, onClick, small, win }: { c: Card; sel?: boolean; dim?: boolean; onClick?: () => void; small?: boolean; win?: boolean }) {
  const el = <span className={`pc ${red(c.suit) ? "red" : ""} ${sel ? "sel" : ""} ${dim ? "dim" : ""} ${small ? "sm" : ""} ${win ? "win" : ""}`}><b>{rankLabel(c.rank)}</b><i>{SYMBOL[c.suit]}</i><u>{SYMBOL[c.suit]}</u></span>;
  return onClick ? <button className="pc-btn" onClick={onClick}>{el}</button> : el;
}
const Back = ({ small }: { small?: boolean }) => <span className={`pc back ${small ? "sm" : ""}`} />;

/** Poker chips: up to three coloured stacks, sized by the amount. */
function Chips({ amount, bb }: { amount: number; bb: number }) {
  const n = Math.min(12, Math.max(1, Math.round(amount / bb))), stacks = n > 8 ? 3 : n > 3 ? 2 : 1, per = Math.ceil(n / stacks), tone = ["#c0392b", "#2c6fbb", "#1f8a5b"];
  return <span className="chips"><span className="chip-stacks">{Array.from({ length: stacks }, (_, s) => <i key={s} className="chip-col">{Array.from({ length: Math.min(per, 6) }, (_, k) => <b key={k} style={{ background: tone[s], bottom: k * 3 }} />)}</i>)}</span><em>{$(amount)}</em></span>;
}

function Seat({ p, i, n, me, st, shownCards, dealer, sb, bb, active, host }: { p: P; i: number; n: number; me: boolean; st: PokerState; shownCards: number; dealer: boolean; sb: boolean; bb: boolean; active: boolean; host: boolean }) {
  const a = Math.PI / 2 + (i * 2 * Math.PI) / n, backs = me || p.folded || p.out ? 0 : Math.min(p.cards, shownCards), win = st.phase !== "bet" && p.won > 0;
  return <div data-seat={p.id} className={`pk-seat ${active ? "active" : ""} ${me ? "me" : ""} ${p.folded ? "folded" : ""} ${p.out ? "out" : ""} ${win ? "winner" : ""}`} style={{ "--c": Math.cos(a), "--s": Math.sin(a) } as React.CSSProperties}>
    <div className="pk-cards">{p.shown ? p.shown.map(c => <PCard key={ck(c)} c={c} small win={win} />) : !me && Array.from({ length: Math.min(backs, 6) }, (_, k) => <Back key={k} small />)}
      {!p.shown && !me && p.pairsLeft > 0 && !p.folded && <small className="pk-pairs">{p.pairsLeft} {p.pairsLeft === 1 ? "pair" : "pairs"}</small>}</div>
    <div className="pk-avatar">{p.name.slice(0, 1).toUpperCase()}{host && <Crown size={11} className="pn-crown" />}{dealer && <b className="pk-dealer" title="Dealer">D</b>}</div>
    <div className="pk-plate"><b>{p.name}{me ? " (you)" : ""}</b>{p.bot && <span className="pn-bot">BOT · {p.bot.toUpperCase()}</span>}
      <strong>{p.out ? "BUSTED" : $(p.stack)}</strong>
      <span className="pk-tags">{sb && <u>SB</u>}{bb && <u>BB</u>}{p.allIn && <u className="all">ALL-IN</u>}{p.folded && <u className="fold">FOLD</u>}{p.pending && <u className="wait">PICKING…</u>}{p.act === "CHECK" && <u>CHECK</u>}</span>
      {p.hand && !p.folded && <em className="pk-hand">{p.hand}</em>}</div>
    {win && <motion.span className="pk-won" initial={{ opacity: 0, y: 8, scale: 0.7 }} animate={{ opacity: 1, y: 0, scale: 1 }}>+{$(p.won)}</motion.span>}
    {p.bet > 0 && <motion.div className={`pk-bet ${Math.cos(a) > 0.2 ? "l" : "r"}`} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }}><Chips amount={p.bet} bb={st.cfg.bb} /></motion.div>}
  </div>;
}

function ActionBar({ st, stack, busy, onBet }: { st: PokerState; stack: number; busy: boolean; onBet: (t: string, to?: number) => void }) {
  const L = st.mine!.legal!, step = st.cfg.sb;
  const clamp = (v: number) => Math.min(L.maxTo, Math.max(L.minTo, Math.round(v / step) * step || L.minTo));
  const [amt, setAmt] = useState(L.minTo);
  useEffect(() => setAmt(L.minTo), [L.minTo, L.maxTo, st.street]);
  const frac = (f: number) => clamp(st.currentBet + f * (st.pot + L.toCall));
  const presets: [string, number][] = [["MIN", L.minTo], ["¼ POT", frac(0.25)], ["½ POT", frac(0.5)], ["¾ POT", frac(0.75)], ["POT", frac(1)], ["ALL-IN", L.maxTo]];
  const allIn = amt >= L.maxTo, verb = st.currentBet === 0 ? "BET" : "RAISE TO";
  const callAll = !L.canCheck && L.toCall >= stack;
  return <motion.div className="pk-actions" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
    <div className="pk-info"><span>POT <b>{$(st.pot)}</b></span><span>TO CALL <b>{$(L.toCall)}</b></span><span>BLINDS <b>{st.cfg.sb}/{st.cfg.bb}</b></span></div>
    {L.canRaise && <div className="pk-raise">
      <div className="pk-presets">{presets.map(([k, v]) => <button key={k} className={amt === v ? "on" : ""} onClick={() => setAmt(v)} disabled={busy}>{k}<small>{$(v)}</small></button>)}</div>
      <div className="pk-slider"><input type="range" min={L.minTo} max={L.maxTo} step={1} value={amt} onChange={e => setAmt(Number(e.target.value))} aria-label="Bet size" />
<div className="pk-step"><button type="button" onClick={() => setAmt(v => Math.max(L.minTo, v - st.cfg.bb))} disabled={busy || amt <= L.minTo} aria-label="Decrease bet">−</button>
          <input className="pk-num" type="number" min={L.minTo} max={L.maxTo} value={amt} onChange={e => setAmt(Math.min(L.maxTo, Math.max(0, Number(e.target.value) || 0)))} aria-label="Bet amount" />
          <button type="button" onClick={() => setAmt(v => Math.min(L.maxTo, v + st.cfg.bb))} disabled={busy || amt >= L.maxTo} aria-label="Increase bet">+</button></div></div>
    </div>}
    <div className="pk-btns">
      <button className="pk-fold" disabled={busy} onClick={() => onBet("fold")}>FOLD</button>
      {L.canCheck ? <button className="pk-call" disabled={busy} onClick={() => onBet("check")}>CHECK</button> : <button className="pk-call" disabled={busy} onClick={() => onBet("call")}>{callAll ? "CALL ALL-IN" : "CALL"} <small>{$(L.toCall)}</small></button>}
      {L.canRaise && <button className="pk-raise-btn" disabled={busy || amt < L.minTo} onClick={() => onBet("raise", Math.min(amt, L.maxTo))}>{allIn ? "ALL-IN" : verb} <small>{$(Math.min(amt, L.maxTo))}</small></button>}
    </div>
  </motion.div>;
}

function PairPicker({ cards, busy, onDone }: { cards: Card[]; busy: boolean; onDone: (pairs: number[][]) => void }) {
  const [order, setOrder] = useState<number[]>([]);
  const toggle = (k: number) => setOrder(o => (o.includes(k) ? o.filter(x => x !== k) : o.length < 6 ? [...o, k] : o));
  const slot = (k: number) => order.indexOf(k);
  return <div className="pk-pairing">
    <div className="pk-prompt">MAKE THREE PAIRS · tap two cards for each pair — pairs stay fixed all hand</div>
    <div className="pk-pairslots">{[0, 1, 2].map(g => <div key={g} className={`pk-slotpair ${order.length >= g * 2 + 2 ? "done" : ""}`}><small>PAIR {g + 1}</small>
      <div>{[0, 1].map(h => { const k = order[g * 2 + h]; return k === undefined ? <span key={h} className="pc ghost" /> : <PCard key={h} c={cards[k]} onClick={() => toggle(k)} />; })}</div></div>)}</div>
    <div className="pk-hand pk-unplaced">{cards.map((c, k) => slot(k) < 0 && <PCard key={ck(c)} c={c} onClick={() => toggle(k)} />)}</div>
    <div className="pk-btns"><button className="pk-fold" onClick={() => setOrder([])} disabled={!order.length}>RESET</button>
      <button className="pk-raise-btn" disabled={busy || order.length < 6} onClick={() => onDone([[order[0], order[1]], [order[2], order[3]], [order[4], order[5]]])}>LOCK IN PAIRS</button></div>
  </div>;
}

export function TablePoker(p: { room: PRoom; st: PokerState; meId: string; busy: boolean; dealing: boolean; dealK: number | null; dealFx: React.ReactNode; clock: React.ReactNode; toasts: Announcement[];
  isHost: boolean; error: string; onAct: (action: string, extra?: Record<string, unknown>) => void; onLeave: () => void; }) {
  const { st, meId } = p; CUR = st.cfg.cur ?? "$"; const n = st.players.length, meIdx = st.players.findIndex(x => x.id === meId), mine = st.mine;
  const order = useMemo(() => (meIdx < 0 ? st.players.map((_, i) => i) : [...st.players.keys()].map(i => (i + meIdx) % n)), [st.players, meIdx, n]);
  const [sel, setSel] = useState<number | null>(null);
  useEffect(() => setSel(null), [st.phase, st.street, st.handNo]);
  useEffect(() => { // the host's browser deals the next hand a few seconds after the showdown
    if (!p.isHost || st.phase !== "handOver") return;
    const t = window.setTimeout(() => p.onAct("next"), st.result?.uncontested ? 4500 : 8000); return () => window.clearTimeout(t);
  }, [st.phase, st.handNo, p.isHost]); // eslint-disable-line react-hooks/exhaustive-deps
  const myTurn = st.turn === meIdx && st.phase === "bet" && !p.dealing, L = st.dealOrder.length || 1;
  const cardsSeen = (i: number) => { if (p.dealK === null) return 99; const pos = st.dealOrder.indexOf(i); return pos < 0 ? 0 : Math.max(0, Math.floor((p.dealK - pos + L - 1) / L)); };
  const winners = st.result ? st.players.filter(x => x.won > 0) : [];
  const overall = st.phase === "gameOver" ? st.players[st.winner ?? -1]?.name : null;
  const needs = mine?.pending && !p.dealing;
  const me = st.players[meIdx];
  const status = p.dealing ? "DEALING…" : st.phase === "gameOver" ? "GAME OVER" : st.phase === "handOver" ? "SHOWDOWN" : needs ? (st.phase === "pair" ? "MAKE YOUR PAIRS" : st.variant === "fruit" ? "DISCARD A PAIR" : "DISCARD A CARD")
    : st.phase === "pair" || st.phase === "discard" ? `WAITING FOR ${st.players.filter(x => x.pending).map(x => x.name.toUpperCase()).join(", ")}` : myTurn ? "YOUR TURN" : `WAITING FOR ${st.players[st.turn]?.name.toUpperCase()}`;
  const hole = mine?.hole ?? [], showHole = !p.dealing && hole.length > 0 && !me?.folded;
  const discardIdx = sel;
  return <div className="table-scene">
    <div className="table-topline"><span>{status}</span><span>{st.streetName} · HAND {st.handNo}</span><span>BLINDS {st.cfg.sb}/{st.cfg.bb}</span></div>
    {p.clock}
    <div className="pk-stage">
      <div className="pk-felt"><div className="pk-rail" />
        <div className="pk-center">
          <div className="pk-pot">{st.pot > 0 ? <Chips amount={st.pot} bb={st.cfg.bb} /> : null}<span>POT <b>{$(st.pot)}</b></span></div>
          <div className="pk-board">{Array.from({ length: 5 }, (_, k) => <div key={k} className="pk-bslot">
            <AnimatePresence>{st.board[k] && <motion.div key={ck(st.board[k])} initial={{ rotateY: 90, y: -24, opacity: 0 }} animate={{ rotateY: 0, y: 0, opacity: 1 }} transition={{ duration: 0.45, delay: (k > 2 ? 0 : k) * 0.12 }}><PCard c={st.board[k]} /></motion.div>}</AnimatePresence></div>)}</div>
          <div className="pk-brand">{st.variant === "holdem" ? "TEXAS HOLD'EM" : st.variant === "pineapple" ? "PINEAPPLE" : "FRUIT"}</div>
        </div>
      </div>
      <Toasts items={p.toasts} />{p.dealFx}
      {order.map((idx, pos) => { const x = st.players[idx]; return <Seat key={x.id} p={x} i={pos} n={n} me={idx === meIdx} st={st} shownCards={cardsSeen(idx)} dealer={idx === st.dealer && x.inHand} sb={idx === st.sbSeat && x.inHand && st.phase !== "gameOver"} bb={idx === st.bbSeat && x.inHand && st.phase !== "gameOver"} active={!p.dealing && (st.turn === idx || (!!x.pending && st.phase !== "bet"))} host={x.id === p.room.host_id} />; })}
    </div>
    <div className="move-slot pk-slot"><AnimatePresence mode="wait">
      {myTurn && mine?.legal && <ActionBar key={`a${p.room.revision}`} st={st} stack={me?.stack ?? 0} busy={p.busy} onBet={(t, to) => p.onAct("pbet", { t, to })} />}
      {needs && st.phase === "pair" && <PairPicker key="pair" cards={hole} busy={p.busy} onDone={pairs => p.onAct("ppair", { pairs })} />}
      {needs && st.phase === "discard" && <motion.div key="disc" className="pk-pairing" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        <div className="pk-prompt">{st.variant === "fruit" ? `DISCARD ONE PAIR (${st.street === 1 ? "after the flop" : "after the turn"}) — tap a pair` : "DISCARD ONE CARD before the betting starts — tap a card"}</div>
        <button className="pk-raise-btn" disabled={p.busy || discardIdx === null} onClick={() => p.onAct("pdiscard", { index: discardIdx })}>{discardIdx === null ? "CHOOSE ONE" : "DISCARD"}</button></motion.div>}
      {!myTurn && !needs && (st.phase === "handOver" || st.phase === "gameOver") && st.result && <motion.div key="res" className="pk-result" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        {overall ? <h3><Crown size={18} /> {overall} wins the game!</h3> : winners.length ? <h3>{winners.map(w => `${w.name} wins ${$(w.won)}`).join(" · ")}</h3> : null}
        <p>{st.result.uncontested ? "Everyone else folded." : st.result.text}</p>
        {st.phase === "handOver" && (p.isHost ? <button className="pk-raise-btn" onClick={() => p.onAct("next")} disabled={p.busy}>DEAL NEXT HAND</button> : <small>NEXT HAND COMING UP…</small>)}
        {st.phase === "gameOver" && <button className="pk-raise-btn" onClick={p.onLeave}>BACK TO LOBBY</button>}
      </motion.div>}
    </AnimatePresence></div>
    {showHole && <div className={`pk-hand ${st.variant}`}>
      {st.variant === "fruit" && mine!.pairs.length > 0 ? mine!.pairs.map((pr, g) => <div key={g} className={`pk-pairgrp ${discardIdx === g ? "sel" : ""} ${needs ? "pick" : ""}`} onClick={() => needs && st.phase === "discard" && setSel(g)}>
        {pr.map(c => <PCard key={ck(c)} c={c} sel={discardIdx === g} />)}</div>)
        : st.phase === "pair" ? null : hole.map((c, k) => <PCard key={ck(c)} c={c} sel={needs && st.phase === "discard" && discardIdx === k} onClick={needs && st.phase === "discard" ? () => setSel(k) : undefined} />)}
    </div>}
    {me?.folded && <p className="pk-note">You folded this hand.</p>}
    {me?.out && <p className="pk-note">You are out of chips — watching the rest of the game.</p>}
    {p.error && <p className="error">{p.error}</p>}
  </div>;
}

/** Cards fly from the deck to each live seat, in dealing order. */
export function PokerDeal({ k, st, me }: { k: number; st: PokerState; me: number }) {
  if (k < 1 || !st.dealOrder.length) return null;
  const n = st.players.length, seat = st.dealOrder[(k - 1) % st.dealOrder.length], pos = (seat - me + n) % n, a = Math.PI / 2 + (pos * 2 * Math.PI) / n;
  return <><div className="deal-deck" aria-hidden />
    <motion.i key={k} className="deal-card" aria-hidden initial={{ left: "50%", top: "50%", opacity: 1, scale: 1, rotate: 0 }}
      animate={{ left: `${50 + 41 * Math.cos(a)}%`, top: `${50 + 40 * Math.sin(a)}%`, opacity: 0.15, scale: 0.7, rotate: 200 }} transition={{ duration: 0.22, ease: "easeIn" }} /></>;
}
