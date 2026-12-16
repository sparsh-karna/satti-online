"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Crown, ListOrdered } from "lucide-react";
import { cardKey, rankLabel, SUITS, type Card, type Player, type Suit } from "@/lib/game";
import type { PRoom, State325 } from "@/lib/platform";
import { Fan, Seat, SYMBOL, Toasts } from "@/components/Table";
import type { Announcement } from "@/lib/game";

const red = (s: Suit) => s === "H" || s === "D";
const sgn = (n: number) => (n > 0 ? `+${n}` : String(n));
const TC = ({ c, win }: { c: Card; win?: boolean }) => <span className={`t-card ${red(c.suit) ? "red" : ""} ${win ? "win" : ""}`}><b>{rankLabel(c.rank)}</b><i>{SYMBOL[c.suit]}</i></span>;

export function Scoreboard({ st, onClose }: { st: State325; onClose: () => void }) {
  return <div className="ht-overlay" onClick={onClose}><div className="ht-modal sb" onClick={e => e.stopPropagation()}>
    <button className="ht-close" onClick={onClose}>✕</button><div className="ht-step">SCOREBOARD</div><h2>Rounds &amp; results</h2>
    <table className="sb-table"><thead><tr><th>PLAYER</th><th>ROUNDS WON</th><th>NET</th></tr></thead>
      <tbody>{st.players.map(p => <tr key={p.id}><td>{p.name}</td><td>{p.roundsWon}</td><td className={p.net > 0 ? "pos" : p.net < 0 ? "neg" : ""}>{sgn(p.net)}</td></tr>)}</tbody></table>
    <div className="sb-sub">ROUND BY ROUND · tricks won / target</div>
    <table className="sb-table"><thead><tr><th>#</th>{st.players.map(p => <th key={p.id}>{p.name}</th>)}</tr></thead>
      <tbody>{st.history.length === 0 && <tr><td colSpan={4} className="muted">No rounds finished yet.</td></tr>}
        {[...st.history].reverse().map(h => <tr key={h.round}><td>{h.round}</td>{h.delta.map((d, i) => <td key={i}>{h.won[i]}/{h.targets[i]} <b className={d > 0 ? "pos" : d < 0 ? "neg" : ""}>{sgn(d)}</b></td>)}</tr>)}</tbody></table>
    <p className="sb-note">A round is won by whoever beats their target by the most tricks. Net = tricks won minus target, summed over every round.</p>
  </div></div>;
}

function ExchangePanel({ st, meIdx, selected, busy, onGive }: { st: State325; meIdx: number; selected: Card | null; busy: boolean; onGive: (c: Card, i: number) => void }) {
  const ex = st.exchange!, over = st.players[ex.over], under = st.players[ex.under], mine = ex.over === meIdx;
  const [pick, setPick] = useState<number | null>(null);
  return <motion.div key={ex.left} className="xp" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
    <div className="xp-title">CARD EXCHANGE · {ex.left} {ex.left === 1 ? "SWAP" : "SWAPS"} LEFT</div>
    <div className="xp-row">
      <div className="xp-side"><b>{over.name}{mine ? " (you)" : ""}</b>
        <div className="xp-slot">{mine && selected ? <TC c={selected} /> : <span className="xp-ph">?</span>}</div><small>{mine ? "tap a card in your hand to give" : "chooses a card to give"}</small></div>
      <motion.div className="xp-arrows" animate={{ x: [-4, 4, -4] }} transition={{ repeat: Infinity, duration: 1.6, ease: "easeInOut" }}>⇄</motion.div>
      <div className="xp-side"><b>{under.name}</b>
        <div className="xp-backs">{Array.from({ length: ex.underCount }, (_, k) => <motion.button key={k} className={`xp-back ${pick === k ? "on" : ""}`} disabled={!mine || busy}
          whileHover={mine ? { y: -6 } : undefined} onClick={() => setPick(k)} aria-label={`Face-down card ${k + 1}`} />)}</div>
        <small>{mine ? "blindly pick one face-down card" : "cards stay face-down"}</small></div>
    </div>
    {mine && <button className="primary-btn" disabled={busy || !selected || pick === null} onClick={() => selected && pick !== null && onGive(selected, pick)}>Swap cards <span>⇄</span></button>}
  </motion.div>;
}

export function Table325(p: {
  room: PRoom; st: State325; meId: string; busy: boolean; dealing: boolean; dealFx: React.ReactNode; players: Player[]; isHost: boolean; error: string; clock: React.ReactNode; toasts: Announcement[];
  selected: string | null; setSelected: (k: string | null) => void; onTrump: (s: Suit) => void; onPlay: (c: Card) => void; onGive: (c: Card, i: number) => void; onNext: () => void;
}) {
  const { st, meId, players } = p; const [board, setBoard] = useState(false);
  const meIdx = st.players.findIndex(x => x.id === meId);
  const ordered = [...players.slice(meIdx), ...players.slice(0, meIdx)];
  const actor = st.phase === "trump" ? st.chooser : st.phase === "exchange" ? st.exchange!.over : st.phase === "play" ? st.turn : -1;
  const myTurn = actor === meIdx, playable = new Set(st.playable.map(cardKey));
  const hand = p.dealing ? [] : [...st.hand].sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || a.rank - b.rank);
  const all = new Set(hand.map(cardKey));
  const plays = st.trick.length ? st.trick : st.lastTrick?.plays ?? [], resolved = !st.trick.length && !!st.lastTrick;
  const selCard = hand.find(c => cardKey(c) === p.selected) ?? null;
  const status = p.dealing ? "DEALING…" : st.phase === "roundEnd" ? "ROUND COMPLETE" : myTurn ? (st.phase === "trump" ? "CHOOSE TRUMP" : st.phase === "exchange" ? "YOUR EXCHANGE" : "YOUR TURN") : `WAITING FOR ${st.players[actor]?.name.toUpperCase()}`;
  const last = st.history[st.history.length - 1];
  return <div className="table-scene">
    <div className="table-topline"><span>{status}</span><span className="t-scorebtn" role="button" onClick={() => setBoard(true)}><ListOrdered size={13} /> SCOREBOARD</span><span>ROUND {st.round} · TRICK {Math.min(st.trickNo + 1, 10)}/10</span></div>
    {p.clock}
    <div className="t-strip">{st.players.map(x => <span key={x.id} className={x.id === meId ? "me" : ""}>{x.name} <b>{x.roundsWon}</b> {x.roundsWon === 1 ? "win" : "wins"} · <em className={x.net > 0 ? "pos" : x.net < 0 ? "neg" : ""}>{sgn(x.net)}</em></span>)}</div>
    <div className="pn-stage">
      <div className="pn-oval">
        <div className="t-center"><span className={`t-trump ${st.trump && red(st.trump) ? "red" : ""}`}>{st.trump ? <>TRUMP <b>{SYMBOL[st.trump]}</b></> : "TRUMP NOT CHOSEN"}</span></div>
        <AnimatePresence>{plays.map(pl => { const pos = (pl.seat - meIdx + 3) % 3, a = Math.PI / 2 + (pos * 2 * Math.PI) / 3;
          return <motion.div key={`${st.dealId}-${st.trickNo}-${pl.seat}-${resolved}`} className={`t-play ${resolved ? "done" : ""}`} style={{ left: `${50 + 13 * Math.cos(a)}%`, top: `${50 + 11 * Math.sin(a)}%` }}
            initial={{ opacity: 0, scale: 0.7, x: `${-60 * Math.cos(a)}px`, y: `${-70 * Math.sin(a)}px` }} animate={{ opacity: resolved ? 0.85 : 1, scale: 1, x: 0, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <TC c={pl.card} win={resolved && st.lastTrick?.winner === pl.seat} /></motion.div>; })}</AnimatePresence>
        {resolved && <div className="t-winner">{st.players[st.lastTrick!.winner].name.toUpperCase()} TAKES THE TRICK</div>}
      </div>
      {p.dealFx}<Toasts items={p.toasts} />
      {ordered.map((pl, i) => { const s = st.players.find(x => x.id === pl.id)!;
        return <Seat key={pl.id} p={pl} i={i} n={3} me={pl.id === meId} host={pl.id === p.room.host_id} showScore={false} noClear badge={s.target} tag={`WON ${s.won} OF ${s.target}`} active={!p.dealing && actor >= 0 && st.players[actor].id === pl.id} />; })}
    </div>
    <div className="move-slot">
      {!p.dealing && st.phase === "trump" && myTurn && <div className="t-trumpbar"><span>PICK TRUMP FROM YOUR FIRST 5 CARDS</span>{SUITS.map(s => <button key={s} className={red(s) ? "red" : ""} disabled={p.busy} onClick={() => p.onTrump(s)}>{SYMBOL[s]}</button>)}</div>}
      {!p.dealing && st.phase === "exchange" && <ExchangePanel st={st} meIdx={meIdx} selected={selCard} busy={p.busy} onGive={p.onGive} />}
      {!p.dealing && st.phase === "play" && myTurn && <div className="move-bar"><span className="mb-title">{st.trick.length ? `FOLLOW ${SYMBOL[st.trick[0].card.suit]} IF YOU CAN` : "YOU LEAD THE TRICK"}</span></div>}
    </div>
    <Fan hand={hand} playable={st.phase === "exchange" ? all : playable} myTurn={myTurn && !p.dealing} selected={p.selected} hover={null} busy={p.busy}
      onSelect={p.setSelected} onPlay={c => { if (st.phase === "play") p.onPlay(c); }} />
    {p.error && <p className="error">{p.error}</p>}
    {board && <Scoreboard st={st} onClose={() => setBoard(false)} />}
    {st.phase === "roundEnd" && last && !board && <div className="hand-complete-overlay"><div className="hand-complete-modal">
      <div className="modal-header"><Crown size={26} /> ROUND {last.round} COMPLETE</div>
      <div className="hand-scores">{st.players.map((x, i) => <div key={x.id} className={`score-row ${last.delta[i] > 0 ? "winner" : ""}`}>
        <span className="score-name">{x.name}{x.id === meId ? " (YOU)" : ""}</span><span className="score-value">{last.won[i]} / {last.targets[i]} <b className={last.delta[i] > 0 ? "pos" : last.delta[i] < 0 ? "neg" : ""}>{sgn(last.delta[i])}</b></span></div>)}</div>
      <p className="hands-remaining">{last.delta.some(d => d > 0) ? "Over-performers swap cards with under-performers next round." : "Everyone hit their target. No exchange."}</p>
      <button className="ghost-btn" onClick={() => setBoard(true)}>Full scoreboard</button>
      {p.isHost ? <button className="primary-btn" onClick={p.onNext} disabled={p.busy}>Deal next round <span>→</span></button> : <p className="waiting-note">Waiting for the host to deal…</p>}
    </div></div>}
  </div>;
}
