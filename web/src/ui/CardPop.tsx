import { useEffect, useRef, useState } from 'react';
import { CARD_INFO, SEEKER_INFO, type CardKind } from '../engine/cards';
import type { LogEntry } from '../engine/game';
import Icon from './Icon';
import { playCard } from './sound';

/** a card that was just played, shown big in the middle of the screen for every player */
export interface Pop { id: number; tone: 'curse' | 'power' | 'blocked' | 'veto'; kicker: string; name: string; icon: string; text: string; note?: string }

const CURSE_ICON: Record<CardKind, string> = {
  bonus15: 'bonus', bonus30: 'bonus', bonus60: 'bonus', bonus5: 'bonus', bonus10: 'bonus', bonus20: 'bonus',
  cancelled: 'cancelled', signal: 'signal', amnesia: 'amnesia', veto: 'veto',
  slow: 'train', missed: 'shuffle', toll: 'bridge', camera: 'camera', lost: 'ticket',
};

const CAT_NAME: Record<string, string> = { radar: 'Radar', matching: 'Matching', measuring: 'Measuring', transit: 'Transit' };

export function popFor(l: LogEntry, who: { seeker: string; hider: string }, note?: string): Omit<Pop, 'id'> | null {
  if (l.t === 'power') {
    const s = SEEKER_INFO[l.card];
    return { tone: 'power', kicker: `Power used · ${who.seeker}`, name: s.name, icon: s.icon, text: s.text, note };
  }
  if (l.t === 'curse') {
    const c = CARD_INFO[l.card];
    return {
      tone: 'curse', kicker: `Curse played · ${who.hider}`, name: c.name, icon: CURSE_ICON[l.card], text: c.text,
      note: l.card === 'amnesia' && l.detail ? `Locked: ${CAT_NAME[l.detail] ?? l.detail} questions.`
        : l.card === 'lost' ? 'The time is gone. Block the next curse with a Shield.'
          : 'Clear it with the Clear Signal power, or block the next one with a Shield.',
    };
  }
  if (l.t === 'blocked') {
    const c = CARD_INFO[l.card];
    return { tone: 'blocked', kicker: 'Curse blocked', name: c.name, icon: 'shield', text: c.text, note: 'The seeker’s Shield stopped it. It has no effect.' };
  }
  if (l.t === 'veto') {
    return { tone: 'veto', kicker: `Veto · ${who.hider}`, name: 'Veto', icon: 'veto', text: CARD_INFO.veto.text, note: `Refused: “${l.text}”` };
  }
  return null;
}

/** watches a game log and queues a pop-up card for each power, curse, block or veto that appears */
export function useCardPops(log: LogEntry[], key: string, who: { seeker: string; hider: string }, noteFor?: (l: LogEntry) => string | undefined,
  /** entries shown elsewhere (e.g. in the answer card), given the whole batch they arrived in */
  skip?: (l: LogEntry, batch: LogEntry[]) => boolean) {
  const [queue, setQueue] = useState<Pop[]>([]);
  const seen = useRef({ key, n: log.length });
  const nextId = useRef(1);
  useEffect(() => {
    const s = seen.current;
    // a new game (or the first render) only sets the baseline: old plays never pop up again
    if (s.key !== key || log.length < s.n) { seen.current = { key, n: log.length }; return; }
    if (log.length === s.n) return;
    const fresh = log.slice(s.n);
    seen.current = { key, n: log.length };
    const pops = fresh.filter((l) => !skip?.(l, fresh)).map((l) => popFor(l, who, noteFor?.(l))).filter((x): x is Omit<Pop, 'id'> => !!x).map((p) => ({ ...p, id: nextId.current++ }));
    if (pops.length) { setQueue((q) => [...q, ...pops]); playCard(); }
  }, [log.length, key]);  // eslint-disable-line react-hooks/exhaustive-deps
  const top = queue[0];
  const ui = top ? <CardPop key={top.id} pop={top} more={queue.length - 1} onOk={() => setQueue((q) => q.slice(1))} /> : null;
  return { ui, open: !!top };
}

export function CardPop({ pop, more, onOk }: { pop: Pop; more: number; onOk: () => void }) {
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const t = setTimeout(() => ok.current?.focus({ preventScroll: true }), 500);
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onOk(); };
    window.addEventListener('keydown', esc);
    return () => { clearTimeout(t); window.removeEventListener('keydown', esc); };
  }, [onOk]);
  return (
    <div className="pop-wrap" role="dialog" aria-modal="true" aria-labelledby="pop-name" aria-describedby="pop-text">
      <div className={'pop-card ' + pop.tone}>
        <div className="pop-face">
          <div className="pop-top">
            <span className="pop-kicker">{pop.kicker}</span>
            {more > 0 && <span className="pop-more">+{more} more</span>}
          </div>
          <div className="pop-art" aria-hidden="true">
            <span className="pop-ring" />
            <Icon name={pop.icon} size={56} />
          </div>
          <h3 id="pop-name">{pop.name}</h3>
          <p id="pop-text">{pop.text}</p>
          {pop.note && <p className="pop-note">{pop.note}</p>}
          <button ref={ok} className="btn primary block" onClick={onOk}>OK</button>
          <span className="pop-shine" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
