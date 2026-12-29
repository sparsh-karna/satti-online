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

type Step = { title: string; text: ReactNode; art: ReactNode };
const Back = ({ on }: { on?: boolean }) => <span className={`ht-card back ${on ? "glow" : ""}`} />;
const SATTI: Step[] = [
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

const G325: Step[] = [
  { title: "30 cards, 3 players", text: <>The deck is <b>A K Q J 10 9 8</b> in all four suits plus the <b>7♠ and 7♥</b>. Aces are high, 7s are lowest. Each player gets 10 cards. The game goes on for as many rounds as you like.</>,
    art: <><Row label="EVERY SUIT">{[14,13,12,11,10,9,8].map(r=><Face key={r} s="S" r={r} />)}</Row><Row label="PLUS TWO 7s"><Face s="S" r={7} tone="glow" /><Face s="H" r={7} tone="glow" /></Row></> },
  { title: "Secret targets: 3, 2 and 5", text: <>Every round each player gets a target number of tricks: <b>3, 2 or 5</b>. The first round is random, then the targets move one seat clockwise each round.</>,
    art: <Row label="THIS ROUND"><span className="ht-pill">Ada · 3</span><span className="ht-pill">You · 2</span><span className="ht-pill">Bo · 5</span><Arrow t="→ next round →" /><span className="ht-pill">Ada · 5</span><span className="ht-pill">You · 3</span><span className="ht-pill">Bo · 2</span></Row> },
  { title: "Trump from five cards", text: <>The player with target <b>5</b> sees only their first <b>5 cards</b>, picks the trump suit, then the other 5 are revealed. That player also leads the first trick.</>,
    art: <><Row label="YOUR FIRST 5"><Face s="S" r={14} /><Face s="S" r={12} /><Face s="H" r={9} /><Face s="D" r={13} /><Face s="C" r={8} /><Back /><Back /><Back /><Back /><Back /></Row><Row label="PICK TRUMP"><span className="ht-pill">♠ Spades</span></Row></> },
  { title: "Playing a trick", text: <>Play goes clockwise, one card each. You <b>must follow the suit led</b> if you can. If you can't, play anything — even a trump. <b>Highest trump wins</b>; with no trump, the highest card of the led suit wins. The winner leads next.</>,
    art: <Row label="SPADES LED, ♦ IS TRUMP"><Face s="S" r={14} tag="led" /><Face s="S" r={9} tag="followed" /><Face s="D" r={8} tone="glow" tag="trump wins" /></Row> },
  { title: "Ten tricks, then count", text: <>After 10 tricks each player compares tricks won with their target. Beat it and you earn <b>+</b> points, miss it and you lose them. Hit it exactly and nothing happens.</>,
    art: <Row label="TARGET → WON"><span className="ht-pill">3 → 2 <b className="neg">-1</b></span><span className="ht-pill">2 → 2 <b>0</b></span><span className="ht-pill">5 → 6 <b className="pos">+1</b></span></Row> },
  { title: "The card exchange", text: <>Each trick over target means one swap with someone who fell short. The over-performer <b>chooses a card to give</b> and <b>blindly takes</b> one face-down card from the under-performer's hand. With several players, everyone swaps with the short player.</>,
    art: <div className="ht-swap"><div><span className="ht-label">OVER-PERFORMER</span><Face s="D" r={8} tone="glow" tag="you choose" /></div><span className="ht-arrow big">⇄</span><div><span className="ht-label">UNDER-PERFORMER</span><div className="ht-cards"><Back /><Back on /><Back /><Back /></div><u className="ht-cap">you pick blind</u></div></div> },
  { title: "Rotate and repeat", text: <>New deal, targets rotate, exchanges happen, then trump is chosen again. The scoreboard tracks <b>rounds won</b> (beating your target by the most) and a <b>round-by-round log</b>, e.g. +2 / −1 / −1.</>,
    art: <Row label="SCOREBOARD"><span className="ht-pill">Round 1: <b className="pos">+2</b> <b className="neg">-1</b> <b className="neg">-1</b></span></Row> },
];
const POKER: Step[] = [
  { title: "The goal", text: <>Win chips. Everyone starts with the same stack. Each hand you make the <b>best five-card hand</b> from your cards plus the five shared <b>board</b> cards — or make everyone else fold. The last player with chips wins the game.</>,
    art: <><Row label="YOUR CARDS"><Face s="S" r={1} tone="glow" /><Face s="H" r={13} tone="glow" /></Row><Row label="THE BOARD"><Face s="D" r={1} /><Face s="C" r={13} /><Face s="H" r={4} /><Face s="S" r={9} tone="dim" /><Face s="D" r={2} tone="dim" /></Row></> },
  { title: "Dealer, small & big blind", text: <>The <b>D</b> chip marks the dealer and moves one seat clockwise each hand. The next two players post forced bets: the <b>small blind</b> and the <b>big blind</b>. That creates a pot to fight for.</>,
    art: <Row label="POSTED"><span className="ht-pill">D dealer</span><span className="ht-pill">SB 10</span><span className="ht-pill">BB 20</span></Row> },
  { title: "Your options", text: <><b>Fold</b> to give up the hand. <b>Check</b> if nobody has bet. <b>Call</b> to match the bet. <b>Bet / Raise</b> to put in more — use the slider or the ¼, ½, ¾ and full-pot buttons. <b>All-in</b> puts in every chip you have.</>,
    art: <Row><span className="ht-pill">FOLD</span><span className="ht-pill">CHECK / CALL</span><span className="ht-pill">RAISE ▸ slider</span></Row> },
  { title: "Flop, turn, river", text: <>There are four betting rounds: <b>pre-flop</b>, then after the <b>flop</b> (3 cards), the <b>turn</b> (1 card) and the <b>river</b> (1 card). Whoever is left after the last round shows their cards at the <b>showdown</b>.</>,
    art: <Row><Face s="D" r={1} /><Face s="C" r={13} /><Face s="H" r={4} /><Arrow t="turn" /><Face s="S" r={9} /><Arrow t="river" /><Face s="D" r={2} /></Row> },
  { title: "Hand ranks", text: <>Highest to lowest: straight flush, four of a kind, full house, flush, straight, three of a kind, two pair, pair, high card. Equal hands split the pot. All-in players can only win the part of the pot they covered (side pots are handled for you).</>,
    art: <Row label="FULL HOUSE"><Face s="S" r={13} tone="glow" /><Face s="H" r={13} tone="glow" /><Face s="D" r={13} tone="glow" /><Face s="C" r={2} tone="glow" /><Face s="D" r={2} tone="glow" /></Row> },
  { title: "Pineapple", text: <>Same as Hold'em, but you are dealt <b>three</b> cards. Before the betting starts every player must <b>discard one</b>, then you play on with the two you kept.</>,
    art: <Row label="DISCARD ONE"><Face s="S" r={1} /><Face s="H" r={1} /><Face s="C" r={7} tone="dim" tag="discard" /><Arrow /><Face s="S" r={1} tone="glow" /><Face s="H" r={1} tone="glow" /></Row> },
  { title: "Fruit", text: <>You get <b>six</b> cards, split into <b>three fixed pairs</b> before betting. After the <b>flop</b> discard one pair, after the <b>turn</b> discard another. You play the last pair on the river. Pairs can never be swapped around.</>,
    art: <Row label="6 → 4 → 2 CARDS"><Face s="S" r={1} /><Face s="H" r={1} /><Face s="D" r={13} /><Face s="C" r={13} tone="dim" /><Face s="S" r={7} tone="dim" /><Face s="S" r={8} tone="dim" /></Row> },
];
const SETS = { satti: SATTI, "325": G325, poker: POKER } as const;
type Tab = keyof typeof SETS;
const tabOf = (k: string): Tab => (k === "satti" || k === "325" ? k : "poker");

export function HowToPlay({ open, onClose, game = "satti" }: { open: boolean; onClose: () => void; game?: string }) {
  const [i, setI] = useState(0);
  const [g, setG] = useState<Tab>(tabOf(game));
  const steps = SETS[g];
  useEffect(() => { if (open) { setI(0); setG(tabOf(game)); } }, [open, game]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); if (e.key === "ArrowRight") setI(v => Math.min(steps.length - 1, v + 1)); if (e.key === "ArrowLeft") setI(v => Math.max(0, v - 1)); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [open, onClose, steps]);
  const s = steps[Math.min(i, steps.length - 1)];
  return <AnimatePresence>{open && <motion.div className="ht-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
    <motion.div className="ht-modal" role="dialog" aria-label="How to play" onClick={e => e.stopPropagation()} initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 10, opacity: 0 }}>
      <button className="ht-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
      <div className="ht-tabs">{(["satti", "325", "poker"] as const).map(k => <button key={k} className={g === k ? "on" : ""} onClick={() => { setG(k); setI(0); }}>{k === "satti" ? "Satti" : k === "325" ? "3-2-5" : "Poker"}</button>)}</div>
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
