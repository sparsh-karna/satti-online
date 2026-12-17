"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Crown, Lightbulb, Sparkles } from "lucide-react";
import { cardKey, rankLabel, SUITS, type Announcement, type Card, type Player, type Suit } from "@/lib/game";

export const SYMBOL: Record<Suit, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
const red = (s: Suit) => s === "H" || s === "D";
const ease = [0.23, 1, 0.32, 1] as const;

/** Number that rolls to its new value and briefly glows. */
export function ClearCount({ value }: { value: number }) {
  const prev = useRef(value);
  const [hot, setHot] = useState(false);
  useEffect(() => {
    if (prev.current === value) return;
    prev.current = value; setHot(true);
    const t = window.setTimeout(() => setHot(false), 900);
    return () => window.clearTimeout(t);
  }, [value]);
  return <span className={`clear-number ${hot ? "changed" : ""}`} aria-label={`${value} cards clear`}>
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span aria-hidden key={value} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2, ease }}>{value}</motion.span>
    </AnimatePresence>
  </span>;
}

/** One seat on the rim of the oval. Position comes from CSS vars so media queries can reshape the ellipse. */
export function Seat({ p, i, n, me, active, host, showScore, tag, noClear, badge, extra }: { p: Player; i: number; n: number; me: boolean; active: boolean; host: boolean; showScore: boolean; tag?: string; noClear?: boolean; badge?: number; extra?: React.ReactNode }) {
  const a = Math.PI / 2 + (i * 2 * Math.PI) / n; // seat 0 (you) at the bottom, turn order runs clockwise
  const backs = me ? 0 : p.cardsLeft; // one face-down card per card actually held
  const spacing = Math.min(10, 84 / Math.max(backs, 1));
  const spread = Math.min(70, backs * 5);
  return <div data-seat={p.id} className={`pn-seat ${active ? "active" : ""} ${me ? "me" : ""}`} style={{ "--c": Math.cos(a), "--s": Math.sin(a) } as React.CSSProperties}>
    <div className="pn-backs" aria-hidden><AnimatePresence initial={false}>{Array.from({ length: backs }, (_, k) =>
      <motion.i key={k} initial={{ opacity: 0, y: 10 }} exit={{ opacity: 0, y: 24, scale: 0.6 }} transition={{ duration: 0.28, ease }}
        animate={{ opacity: 1, y: 0, x: (k - (backs - 1) / 2) * spacing, rotate: backs === 1 ? 0 : -spread / 2 + (k * spread) / (backs - 1) }} />)}</AnimatePresence></div>
    <div className="pn-avatar">{p.name.slice(0, 1).toUpperCase()}{badge !== undefined && <b className="pn-badge">{badge}</b>}{host && <Crown size={11} className="pn-crown" />}</div>
    <div className="pn-plate">
      <b>{p.name}{me ? " (you)" : ""}</b>
      {p.bot && <span className="pn-bot">BOT · {p.bot.toUpperCase()}</span>}
      <span>{p.cardsLeft} {p.cardsLeft === 1 ? "card" : "cards"}{showScore ? ` · ${p.score} pts` : ""}</span>
      {tag && <span className="pn-tag">{tag}</span>}
      {!noClear && p.cardsLeft > 0 && p.cardsLeft <= 3 && <span className="pn-clear low">CLEAR <ClearCount value={p.clear} /></span>}
    </div>
    {extra && <div className={`pn-extra ${Math.cos(a) > 0.2 ? "l" : "r"}`}>{extra}</div>}
  </div>;
}

/** Shared 4-suit board in the middle of the felt. */
export function Board({ board }: { board: Record<Suit, Card[]> }) {
  return <div className="pn-board">{SUITS.map(s => <div className="pn-lane" key={s}>
    <span className={`pn-suit ${red(s) ? "red" : ""}`}>{SYMBOL[s]}</span>
    <div className="pn-slots">{Array.from({ length: 13 }, (_, k) => k + 1).map(r => {
      const on = board[s]?.some(c => c.rank === r);
      return <div key={r} className={`pn-slot ${on ? "on" : ""} ${red(s) ? "red" : ""}`}>{on ? <><b>{rankLabel(r)}</b><i>{SYMBOL[s]}</i></> : <em>{r === 7 ? "7" : ""}</em>}</div>;
    })}</div></div>)}</div>;
}

/** The hand, held like a fan. Tap a glowing card to raise it, tap again (or double-click) to play. */
export function Fan({ hand, playable, myTurn, selected, hover, busy, onSelect, onPlay }: {
  hand: Card[]; playable: Set<string>; myTurn: boolean; selected: string | null; hover: string | null; busy: boolean;
  onSelect: (k: string | null) => void; onPlay: (c: Card) => void;
}) {
  const n = hand.length;
  const spread = Math.min(96, Math.max(10, n * 4.2)); // total fan angle in degrees
  return <div className="fan" style={{ "--half": spread / 2 } as React.CSSProperties}>
    <AnimatePresence>{hand.map((c, i) => {
      const k = cardKey(c), ok = myTurn && playable.has(k), up = selected === k || hover === k;
      const ang = n === 1 ? 0 : -spread / 2 + (i * spread) / (n - 1);
      return <motion.button key={k} className={`fan-card ${red(c.suit) ? "red" : ""} ${ok ? "ok" : ""} ${up ? "up" : ""}`}
        style={{ zIndex: up ? 99 : i }} disabled={busy || !ok}
        initial={{ opacity: 0, y: 60, rotate: 0 }} animate={{ opacity: 1, rotate: ang, y: up ? -34 : ok ? -12 : 0 }} exit={{ opacity: 0, y: -90, scale: 0.9 }} whileHover={ok && !up ? { y: -22 } : undefined}
        transition={{ duration: 0.28, ease }}
        onClick={() => (selected === k ? onPlay(c) : onSelect(k))} onDoubleClick={() => ok && onPlay(c)}
        aria-label={`${rankLabel(c.rank)} of ${c.suit}${ok ? ", playable" : ""}`}>
        <span className="fc-corner">{rankLabel(c.rank)}<br />{SYMBOL[c.suit]}</span>
        <span className="fc-mid">{SYMBOL[c.suit]}</span>
      </motion.button>;
    })}</AnimatePresence>
  </div>;
}

/** Suggestion bar between table and fan. Never overlaps the board or any card. */
export function MoveBar({ moves, onPlay, onPass, onHover, busy, note }: {
  moves: Card[]; onPlay: (c: Card) => void; onPass: () => void; onHover: (k: string | null) => void; busy: boolean; note?: string;
}) {
  return <motion.div className={`move-bar ${moves.length ? "" : "must-pass"}`} role="status" aria-live="polite"
    initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25, ease }}>
    <span className="mb-title"><Lightbulb size={14} />{moves.length ? `${moves.length} PLAYABLE` : "NO PLAYABLE CARD"}{note && <small>{note}</small>}</span>
    {moves.length ? <span className="mb-chips">{moves.map(c => <button key={cardKey(c)} className={`mb-chip ${red(c.suit) ? "red" : ""}`} disabled={busy}
      onClick={() => onPlay(c)} onMouseEnter={() => onHover(cardKey(c))} onMouseLeave={() => onHover(null)} onFocus={() => onHover(cardKey(c))} onBlur={() => onHover(null)}>
      <b>{rankLabel(c.rank)}</b>{SYMBOL[c.suit]}</button>)}</span>
      : <span className="mb-pass">You must pass <button className="pass-btn" onClick={onPass} disabled={busy}>Pass</button></span>}
  </motion.div>;
}

/** Elegant 5-second banners for CLEAR announcements, visible to every player. Each id is shown once, ever. */
export function Toasts({ items }: { items: Announcement[] }) {
  return <div className="pn-toasts" aria-live="assertive"><AnimatePresence>{items.map(a =>
    <motion.div key={a.id} className="clear-announcement" layout initial={{ opacity: 0, y: -12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3, ease }}>
      <Sparkles size={14} /> {a.text}</motion.div>)}</AnimatePresence></div>;
}

/** Cards are dealt one at a time from the middle of the table to each seat in turn. */
export function DealFx({ k, n, me }: { k: number; n: number; me: number }) {
  if (k < 1) return null;
  const seat = (k - 1) % n, pos = (seat - me + n) % n, a = Math.PI / 2 + (pos * 2 * Math.PI) / n;
  return <>
    <div className="deal-deck" aria-hidden />
    <motion.i key={k} className="deal-card" aria-hidden initial={{ left: "50%", top: "50%", opacity: 1, scale: 1, rotate: 0 }}
      animate={{ left: `${50 + 41 * Math.cos(a)}%`, top: `${50 + 40 * Math.sin(a)}%`, opacity: 0.15, scale: 0.7, rotate: 200 }} transition={{ duration: 0.3, ease: "easeIn" }} />
  </>;
}

export function TimerBar({ left, total }: { left: number; total: number }) {
  return <div className={`timer ${left <= 5 ? "low" : ""}`} role="timer" aria-label={`${left} seconds left`}><i style={{ width: `${Math.min(100, (100 * left) / Math.max(total, 1))}%` }} /><span>⏱ {left}s</span></div>;
}
