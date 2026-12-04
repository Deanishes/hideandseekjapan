import { useEffect, useRef } from 'react';
import { SEEKER_HAND_LIMIT, SEEKER_INFO } from '../engine/cards';
import { powerBlock, type GameState } from '../engine/game';
import Icon from './Icon';

/** a power reward: two cards drawn, the seeker keeps one for later or uses it straight away */
export default function PowerPick({ g, unlock, disabled, onPick }: { g: GameState; unlock?: boolean; disabled?: boolean; onPick: (which: number, use: boolean) => void }) {
  const set = g.powerPicks?.[0];
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { const t = setTimeout(() => first.current?.focus({ preventScroll: true }), 300); return () => clearTimeout(t); }, [set]);
  if (!set) return null;
  const full = g.seekerHand.length >= SEEKER_HAND_LIMIT;
  const more = (g.powerPicks?.length ?? 1) - 1;
  return (
    <div className="overlay pick-wrap" role="dialog" aria-modal="true" aria-labelledby="pick-title">
      <div className="modal pick">
        <div className="body">
          <div className="pick-head">
            <span className="kicker"><Icon name="cards" size={14} />{unlock ? 'Powers unlocked' : 'Great question'}{more > 0 ? ` · ${more} more to pick` : ''}</span>
            <h3 id="pick-title">Pick a power</h3>
            <p>Two cards drawn: keep one for later, or use it now. The other goes back in the deck.</p>
          </div>
          <div className="pick-cards">
            {set.cards.map((k, i) => {
              const info = SEEKER_INFO[k];
              const why = powerBlock(g, k);
              return (
                <div key={i} className={'pick-card' + (info.rare ? ' rare' : '')}>
                  <div className="pc-top">
                    <span className="pc-icon"><Icon name={info.icon} size={22} /></span>
                    {info.rare && <span className="pc-rare">Rare</span>}
                  </div>
                  <b className="pc-name">{info.name}</b>
                  <span className="pc-text">{info.text}</span>
                  <div className="pc-acts">
                    <button ref={i === 0 ? first : undefined} className="btn primary" disabled={disabled || !!why} title={why ?? undefined} onClick={() => onPick(i, true)}>
                      <Icon name="zap" size={16} />Use now
                    </button>
                    <button className="btn" disabled={disabled || full} title={full ? `Your hand is full (${SEEKER_HAND_LIMIT} max)` : undefined} onClick={() => onPick(i, false)}>Keep</button>
                  </div>
                  {why && <span className="pc-why">Can’t use now: {why}</span>}
                </div>
              );
            })}
          </div>
          {full && <p className="pc-why">Your hand is full ({SEEKER_HAND_LIMIT} max): use one now, or take neither.</p>}
          <button className="pc-skip" disabled={disabled} onClick={() => onPick(-1, false)}>Take neither</button>
        </div>
      </div>
    </div>
  );
}
