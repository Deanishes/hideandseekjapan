import { useEffect, useState } from 'react';
import Icon from './Icon';
import { Dot } from './Colors';
import { SoundToggle } from './sound';
import { setTheme, useTheme } from '../theme';

/** multiplayer: who is in the room, and (for the host) a way to remove someone who has gone quiet */
export interface PlayersPanel {
  list: { id: string; name: string; color?: string; role: string; you: boolean }[];
  /** only the host can remove players; never themselves */
  canKick: boolean;
  host: string;
  onKick: (id: string) => void;
}

function SettingsBody({ players }: { players?: PlayersPanel }) {
  const theme = useTheme();
  return (
    <>
      <section className="set-sec">
        <div className="micro">Appearance</div>
        <div className="seg" role="radiogroup" aria-label="Appearance">
          <button role="radio" aria-checked={theme === 'light'} className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}><Icon name="sun" size={16} />Light</button>
          <button role="radio" aria-checked={theme === 'dark'} className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}><Icon name="moon" size={16} />Dark</button>
        </div>
      </section>
      <section className="set-sec">
        <div className="micro">Sound</div>
        <SoundToggle />
        <p className="small muted set-note">One switch for every game sound: the train on rides, station chimes, the start countdown, answers, cards, the turn timer and the end of a hunt.</p>
      </section>
      {players && (
        <section className="set-sec">
          <div className="micro">Players</div>
          <ul className="set-players">
            {players.list.map((p) => (
              <li key={p.id}>
                <span className="grow"><Dot color={p.color} />{p.name}{p.you ? ' (you)' : ''}<span className="small muted"> · {p.role}</span></span>
                {players.canKick && !p.you && (
                  <button className="btn sm ghost" onClick={() => { if (confirm(`Remove ${p.name} from the room? Use this if they have gone quiet. They can’t rejoin this room.`)) players.onKick(p.id); }}>Remove</button>
                )}
              </li>
            ))}
          </ul>
          <p className="small muted">{players.canKick
            ? 'Removing the hider ends this round without a score and the next player hides. With one player left, the room goes back to the lobby.'
            : `Only the host (${players.host}) can remove players.`}</p>
        </section>
      )}
    </>
  );
}

/** the Settings button (on the map under Activity, or in the home header) and the pop-up it opens */
export function useSettings(players?: PlayersPanel, place: 'map' | 'header' = 'map') {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const button = place === 'map' ? (
    <button className={'note-btn set-btn glass' + (open ? ' on' : '')} aria-label="Settings" aria-pressed={open} aria-haspopup="dialog" onClick={() => setOpen(!open)} title="Light or dark mode, sound and players">
      <Icon name="settings" size={18} /><span className="lbl">Settings</span>
    </button>
  ) : (
    <button className="btn sm ghost" onClick={() => setOpen(true)} aria-label="Settings" aria-haspopup="dialog"><Icon name="settings" size={16} /><span className="hx-lbl">Settings</span></button>
  );
  const ui = open ? (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="set-title" onClick={() => setOpen(false)}>
      <div className="modal activity settings" onClick={(ev) => ev.stopPropagation()}>
        <div className="act-head">
          <div className="grow"><h3 id="set-title">Settings</h3></div>
          <button className="x" onClick={() => setOpen(false)} aria-label="Close" autoFocus><Icon name="close" size={18} /></button>
        </div>
        <div className="act-body"><SettingsBody players={players} /></div>
      </div>
    </div>
  ) : null;
  return { button, ui, open, close: () => setOpen(false) };
}
