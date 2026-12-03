import { useState } from 'react';
import Icon from './Icon';

type Step = { icon: string; title: string; text: string };

const SEEKER: Step[] = [
  { icon: 'search', title: 'Find the hider', text: 'Someone is hiding at one station in Japan. Every question and every ride costs game time. Find them in as little game time as you can.' },
  { icon: 'ask', title: 'Ask questions', text: 'Open Ask and pick a question. The map shows which stations a Yes or a No would rule out. Black dots are still possible; grey ones are ruled out.' },
  { icon: 'ride', title: 'Ride the trains', text: 'Tap a station on the map, or search for one in Ride, to travel there. Asking from somewhere new opens up new questions. To win, ride to the hiding spot.' },
  { icon: 'cards', title: 'Earn powers', text: 'Once fewer than 800 stations are left, a question that rules out a big share of them earns a power: Express Pass, Compass, Shield and more. Use them from Powers.' },
  { icon: 'curse', title: 'The hider fights back', text: 'Each question draws the hider 1 to 3 cards, and the hider keeps one: curses that slow the seeker down, or a Veto. Every question also adds an Added Time Bonus of 5 min per card drawn to the final time.' },
  { icon: 'target', title: 'Final Approach', text: 'With 30 stations or fewer left, the Final tab opens. Rides now sweep the stations you pass from the train window, and Split cuts the list in two.' },
  { icon: 'note', title: 'Keep notes', text: 'Use Note on the right of the map to pin a sticky note anywhere. That’s it: good luck. Tap Tutorial, under Note, to see these cards again.' },
];

const HIDER: Step[] = [
  { icon: 'hide', title: 'You are hiding', text: 'The seekers are hunting for your station. Your score is the game time they take to find you, so make every question count against them.' },
  { icon: 'search', title: 'Watch them come', text: 'The map shows where they are, what they still suspect and every ride they take. Their questions and answers appear at the top of the screen.' },
  { icon: 'cards', title: 'Keep one card per question', text: 'Each question draws the hider 1 to 3 cards: keep one, or none. One more card comes every game hour. The hand holds 6 cards; greyed-out cards can’t be played yet.' },
  { icon: 'curse', title: 'Play curses', text: 'Tap a card in Cards to play it: Cancelled train, Signal failure, Amnesia on a category of your choice, or arm a Veto for their next question.' },
  { icon: 'bonus', title: 'Added Time Bonus', text: 'Every question the seekers ask adds 5 min per card drawn to the hider’s time. The running total sits at the right of the Cards tab.' },
];

const KEY = { seeker: 'hsj:tutorial:hidden', hider: 'hsj:tutorial:hider:hidden' };

function isHidden(kind: 'seeker' | 'hider') {
  try { return localStorage.getItem(KEY[kind]) === '1'; } catch { return false; }
}

/** a step-by-step guide that sits above the dock; "Hide tutorial" keeps it away in later games */
export function useTutorial(kind: 'seeker' | 'hider') {
  const [open, setOpen] = useState(() => !isHidden(kind));
  const [i, setI] = useState(0);
  const steps = kind === 'seeker' ? SEEKER : HIDER;
  const hide = () => {
    try { localStorage.setItem(KEY[kind], '1'); } catch { /* private mode: hidden for this game only */ }
    setOpen(false);
  };
  /** replay the cards from the start; a "Hide tutorial" choice still holds for later games */
  const show = () => {
    setI(0);
    setOpen(true);
  };
  const button = (
    <button className={'note-btn tut-btn glass' + (open ? ' on' : '')} aria-pressed={open} onClick={() => (open ? setOpen(false) : show())} title="Go through the how-to-play cards again">
      <Icon name="info" size={18} /><span className="lbl">Tutorial</span>
    </button>
  );
  const s = steps[i];
  const last = i === steps.length - 1;
  const ui = open ? (
    <aside className="tut glass" aria-label="How to play" aria-live="polite">
      <div className="tut-head">
        <span className="tut-ic" aria-hidden="true"><Icon name={s.icon} size={18} /></span>
        <span className="micro">How to play · {i + 1} of {steps.length}</span>
        <button className="x" onClick={() => setOpen(false)} aria-label="Close for now"><Icon name="close" size={16} /></button>
      </div>
      <h3>{s.title}</h3>
      <p>{s.text}</p>
      <div className="tut-dots" aria-hidden="true">{steps.map((_, k) => <i key={k} className={k === i ? 'on' : ''} />)}</div>
      <div className="tut-row">
        <button className="btn sm ghost" onClick={hide}>Hide tutorial</button>
        <span className="spacer" />
        {i > 0 && <button className="btn sm" onClick={() => setI(i - 1)}>Back</button>}
        <button className="btn sm primary" onClick={() => (last ? setOpen(false) : setI(i + 1))}>{last ? 'Done' : 'Next'}</button>
      </div>
    </aside>
  ) : null;
  return { ui, show, open, button };
}
