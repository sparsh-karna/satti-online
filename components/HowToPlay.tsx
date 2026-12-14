"use client";
import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { rankLabel, type Suit } from "@/lib/game";
import { SYMBOL } from "@/components/Table";

type Tone = "plain" | "glow" | "dim" | "ghost";
/** A small, real-looking card face used in every illustration. */
function Face({ s, r, tone = "plain", tag }: { s: Suit; r: number; tone?: Tone; tag?: string }) {
  const red = s === "H" || s === "D";
  return <span className={`ht-card ${red ? "red" : ""} ${tone}`}>
    {tone === "ghost" ? <em>{rankLabel(r)}{SYMBOL[s]}</em> : <><b>{rankLabel(r)}</b><i>{SYMBOL[s]}</i></>}
    {tag && <u>{tag}</u>}
  </span>;
}
const Row = ({ children, label }: { children: ReactNode; label?: string }) => <div className="ht-row">{label && <span className="ht-label">{label}</span>}<div className="ht-cards">{children}</div></div>;
const Arrow = ({ t }: { t?: string }) => <span className="ht-arrow">{t ?? "→"}</span>;

const steps: { title: string; text: ReactNode; art: ReactNode }[] = [
  { title: "The goal", text: <>All 52 cards are dealt out. <b>Be the first to empty your hand.</b> The game is played in rounds, one hand per player, and the player with the <b>lowest total score</b> at the end wins.</>,
    art: <Row label="YOUR HAND">{[[ "S",3],["H",9],["D",12],["C",7],["H",1]].map(([s,r],i)=><Face key={i} s={s as Suit} r={r as number} />)}<Arrow t="→" /><span className="ht-pill">0 cards = you win the hand</span></Row> },
  { title: "Who opens", text: <>The player holding the <b>7 of Hearts</b> goes first, and that 7♥ must be their first card. Turns then pass clockwise around the table.</>,
    art: <Row label="FIRST MOVE"><Face s="H" r={7} tone="glow" tag="must open" /><Arrow /><span className="ht-pill">Table starts with 7♥</span></Row> },
  { title: "Start a suit with its 7", text: <>A suit can only be started with its <b>7</b>. Until the 7♠ is on the table, no other spade can be played. The same goes for ♥ ♦ ♣.</>,
    art: <><Row label="SPADES NOT STARTED"><Face s="S" r={7} tone="glow" tag="play" /><Face s="S" r={8} tone="dim" tag="wait" /><Face s="S" r={5} tone="dim" tag="wait" /></Row></> },
  { title: "Build outward", text: <>Once a suit is started, add the <b>next lower</b> card on the left end or the <b>next higher</b> card on the right end. Ace is lowest, King is highest.</>,
    art: <Row label="SPADES ON TABLE"><Face s="S" r={5} tone="ghost" /><Face s="S" r={6} /><Face s="S" r={7} /><Face s="S" r={8} /><Face s="S" r={9} tone="ghost" /></Row> },
  { title: "You must play if you can", text: <>If you hold any legal card you have to play one. If you have <b>none</b>, you pass. Glowing cards in your fan are your legal moves.</>,
    art: <><Row label="HAS A MOVE"><Face s="D" r={9} tone="glow" tag="play it" /><Face s="C" r={2} tone="dim" /><Face s="H" r={13} tone="dim" /></Row><Row label="NO MOVE"><Face s="C" r={2} tone="dim" /><Face s="H" r={13} tone="dim" /><Arrow /><span className="ht-pill warn">Pass</span></Row></> },
  { title: "CLEAR: your cards that can go down", text: <><b>CLEAR</b> is how many of your cards you could place back-to-back. A card counts even if it is not playable yet, as long as another card of yours unlocks it. Here the table has 7♠, so 8♠ then 9♠ are clear but K♦ is not.</>,
    art: <Row label="TABLE: 7♠"><Face s="S" r={8} tone="glow" tag="1st" /><Arrow /><Face s="S" r={9} tone="glow" tag="2nd" /><Face s="D" r={13} tone="dim" /><Arrow t="=" /><span className="ht-pill">CLEAR 2</span></Row> },
  { title: "Three cards left", text: <>CLEAR is hidden until a player is down to <b>3 cards or fewer</b>. From then on everybody sees it, and the table announces it every time that count changes. Watch these counts to know who is about to win.</>,
    art: <><div className="ht-banner">✦ PLAYER 2 HAS 3 CARDS CLEAR!</div><Row label="SEAT"><span className="ht-seat"><b>Player 2</b><small>3 cards</small><small className="gold">CLEAR 3</small></span></Row></> },
  { title: "Win the hand, count the points", text: <>The first player with no cards wins the hand and scores 0. Everyone else scores the ranks left in their hand (A = 1, J = 11, Q = 12, K = 13). <b>Lowest total after every hand wins the game.</b></>,
    art: <Row label="LEFT IN HAND"><Face s="H" r={4} /><Face s="S" r={11} /><Arrow t="= 4 + 11" /><span className="ht-pill">15 points</span></Row> },
];

export function HowToPlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [i, setI] = useState(0);
  useEffect(() => { if (open) setI(0); }, [open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); if (e.key === "ArrowRight") setI(v => Math.min(steps.length - 1, v + 1)); if (e.key === "ArrowLeft") setI(v => Math.max(0, v - 1)); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  const s = steps[i];
  return <AnimatePresence>{open && <motion.div className="ht-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
    <motion.div className="ht-modal" role="dialog" aria-label="How to play" onClick={e => e.stopPropagation()} initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 10, opacity: 0 }}>
      <button className="ht-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
      <div className="ht-step">STEP {i + 1} OF {steps.length}</div>
      <h2>{s.title}</h2>
      <AnimatePresence mode="wait"><motion.div key={i} initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -14 }} transition={{ duration: 0.2 }}>
        <div className="ht-art">{s.art}</div><p>{s.text}</p></motion.div></AnimatePresence>
      <div className="ht-nav">
        <button onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}><ChevronLeft size={16} /> Back</button>
        <div className="ht-dots">{steps.map((_, k) => <button key={k} className={k === i ? "on" : ""} onClick={() => setI(k)} aria-label={`Step ${k + 1}`} />)}</div>
        {i < steps.length - 1 ? <button className="next" onClick={() => setI(i + 1)}>Next <ChevronRight size={16} /></button> : <button className="next" onClick={onClose}>Got it</button>}
      </div>
    </motion.div></motion.div>}</AnimatePresence>;
}
