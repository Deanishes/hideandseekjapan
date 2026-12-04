// Home: the daily hunt as a train ticket from the day's start city to a secret destination.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { fmtTime } from '../engine/data';
import { START_CITIES, archiveDates, dailyNumber, dailyStart, dailyStartCity, newGame, perfectTime, type Medal, type Difficulty, type Engine } from '../engine/game';
import { dailyResults, loadGame, streak } from '../storage';
import Icon from './Icon';
import { MedalBadge } from './Game';
import TodaysBoard from './Board';
import { track } from '../analytics';
import { useSettings } from './Settings';
import { PERSONAS, PERSONA_EPOCH, dailyPersona } from '../engine/persona';
import '../home.css';

interface HomeProps {
  engine: Engine;
  today: string;
  onDaily: (dateKey: string) => void;
  onPractice: (d: Difficulty) => void;
  onVersus: () => void;
}

// ------------------------------------------------------------------ shared content
const HOW: [string, string, string][] = [
  ['ask', 'Ask', 'Radar (each distance once), thermometer (3 uses), “same as mine?”, “closer than me?”, transit and kanji questions. Hover or tap a question to see what it targets before you spend time on it.'],
  ['ride', 'Ride', 'Tap any station and ride there. Times come from a model of the network: Shinkansen, JR, private railways, subways and trams, with waits and changes.'],
  ['camera', 'Take a picture', 'Ask the hider for a photo: the view from their station, somewhere within 20 km, or the closest statue, mountain, shrine, castle or bridge and how far it is.'],
  ['city', 'City', 'Inside Tokyo’s 23 wards or one of the 20 big designated cities, ask whether the hider’s nearest hospital, library, museum, park, university or police station is the same as yours, or ride a line through the city and back, watching every platform from the window (2 per game).'],
  ['cards', 'Earn powers', 'Below 800 stations left you get a free power, and every question that rules out 25% or more of the rest earns another.'],
  ['curse', 'The hider fights back', 'Every question adds a small time bonus to the final time, and the hider picks one of 2 or 3 cards: curses like Cancelled train and Amnesia, or a Veto.'],
  ['target', 'Final Approach', 'At 30 stations left, rides rule out every station you pass, first-letter questions unlock and you get one free Split. Powers are locked from then on.'],
  ['clock', 'Turn timer', 'Alone, each move has 3 minutes of real time. Let it run out and 1 hour goes on your time, then a new turn starts. It waits while a card or menu is open.'],
  ['flag', 'Find them', 'Arrive at the hiding station to win. Your score is the game time used: lower is better.'],
];

function fmtDate(d: string, long = false) {
  return new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: long ? 'long' : 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

type DayStatus = { kind: 'done' | 'play' | 'new'; text: string; short: string; medal?: Medal };

function useHome(p: HomeProps) {
  const results = dailyResults();
  const days = archiveDates(p.today);
  const status = (d: string): DayStatus => {
    const r = results[d];
    if (r) return { kind: 'done', text: r.found ? `Found in ${fmtTime(r.final)}` : 'Hider got away', short: r.found ? fmtTime(r.final) : 'Got away', medal: r.medal };
    const s = loadGame(`daily:${d}`);
    if (s && s.status === 'playing') return { kind: 'play', text: `In progress · ${fmtTime(s.time)}`, short: fmtTime(s.time) };
    return { kind: 'new', text: 'Not played', short: 'Not played' };
  };
  return {
    n: String(p.engine.data.playable.length),
    no: dailyNumber(p.today),
    st: streak(p.today),
    days,
    past: days.filter((d) => d !== p.today),
    status,
    todayStatus: status(p.today),
    city: START_CITIES[dailyStartCity(p.today)],
    from: p.engine.data.stations[dailyStart(p.engine.data, p.today)],
  };
}

function HowTo() {
  return (
    <details className="hx-how">
      <summary>How to play <span className="chev"><Icon name="chevron" size={18} /></span></summary>
      <dl>
        {HOW.map(([ic, t, d]) => (
          <div key={t}><dt><Icon name={ic} size={18} />{t}</dt><dd>{d}</dd></div>
        ))}
      </dl>
    </details>
  );
}

function Footer() {
  return (
    <footer className="footer hx-foot">
      <p>Inspired by the Hide and Seek JetLag the Game format. Travel times are modelled for game enjoyment on best-available Japan trains, not timetabled to avoid outside peak times.</p>
    </footer>
  );
}

const SOURCES: [string, string, string][] = [
  ['国土数値情報 (MLIT National Land Numerical Information)', 'Rail lines, stations, passenger counts, municipal boundaries and airports. CC BY 4.0, processed.', 'https://nlftp.mlit.go.jp/ksj/'],
  ['国土地理院 (GSI) elevation tiles', 'Station elevations for the altitude questions.', 'https://maps.gsi.go.jp/development/ichiran.html'],
  ['OpenFreeMap', 'The base map style and tiles.', 'https://openfreemap.org/'],
  ['OpenMapTiles', 'The vector tile schema behind the base map.', 'https://openmaptiles.org/'],
  ['OpenStreetMap contributors', 'Map data under the base map.', 'https://www.openstreetmap.org/copyright'],
  ['Wikimedia Commons', 'Photos for the “Take a picture” questions. Each photo is credited after the game.', 'https://commons.wikimedia.org/'],
  ['Wikidata', 'Finding the closest statue, mountain, shrine, castle or bridge, and the hospitals, libraries, museums, parks, universities and police stations for the City questions (CC0).', 'https://www.wikidata.org/'],
  ['Cutlet', 'Automatic romanisation of station names.', 'https://github.com/polm/cutlet'],
  ['MapLibre GL JS', 'Map rendering in the browser.', 'https://maplibre.org/'],
  ['EMQX public broker', 'Relays multiplayer rooms and Today’s board.', 'https://www.emqx.com/en/mqtt/public-mqtt5-broker'],
  ['HiveMQ public broker', 'Relays multiplayer rooms and Today’s board.', 'https://www.hivemq.com/mqtt/public-mqtt-broker/'],
  ['Eclipse Mosquitto test server', 'Relays multiplayer rooms and Today’s board.', 'https://test.mosquitto.org/'],
  ['shiftr.io', 'Relays multiplayer rooms and Today’s board.', 'https://www.shiftr.io/'],
  ['Umami', 'Anonymous visit counts and game events (such as a daily hunt finished), with no cookies and nothing personal.', 'https://umami.is/'],
];

function Ext({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function Info({ open, onClose, n }: { open: boolean; onClose: () => void; n: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="hx-info" aria-labelledby="hx-info-title" onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="in">
        <header>
          <h2 id="hx-info-title">About Daily Ticket</h2>
          <button className="btn sm ghost icon-only" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </header>
        <section>
          <p className="lead">A hide-and-seek game across the Japanese rail network. It&rsquo;s simple: someone hides at one of near 9000 stations. You ask questions, ask for pictures, and ride trains to narrow it down, and win by reaching their station in as little game time as you can.</p>
          <p>This web game was inspired from over a decade of travelling around Japan and the game format within <Ext href="https://www.youtube.com/@jetlagthegame">Jet Lag: The Game</Ext>, adapted for one player against the clock, or up to eight friends online.</p>
          <p>Built by hand (Loljks). It&rsquo;s with <Ext href="https://claude.com/claude-code">Claude Code</Ext>, JTG Rule Inspiration, and personal graphic design.</p>
          <div className="social">
            <a className="btn sm ghost" href="https://www.instagram.com/deancookcreative/" target="_blank" rel="noopener noreferrer"><Icon name="instagram" size={16} />Instagram · deancookcreative</a>
            <a className="btn sm ghost" href="https://x.com/Deanishes" target="_blank" rel="noopener noreferrer"><Icon name="external" size={16} />Twitter · @Deanishes</a>
          </div>
        </section>
        <section>
          <h3>Sources</h3>
          <ol className="sources">
            {SOURCES.map(([t, d, u]) => (
              <li key={u}><a href={u} target="_blank" rel="noopener noreferrer">{t}</a>. {d}</li>
            ))}
          </ol>
          <p className="cite-note">Station names are romanised automatically and may contain mistakes. Travel times are modelled for game enjoyment on best-available Japan trains, not taken from timetables.</p>
        </section>
      </div>
    </dialog>
  );
}

function Feedback({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="hx-info hx-fb" aria-labelledby="hx-fb-title" onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="in">
        <header>
          <h2 id="hx-fb-title">Have feedback?</h2>
          <button className="btn sm ghost icon-only" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </header>
        <section>
          <p className="lead">Email <a href="mailto:Dean@obsidea.com">Dean@obsidea.com</a> or report it through the <Ext href="https://github.com/Deanishes/hideandseekjapan/issues">GitHub Issues page</Ext>.</p>
          <div className="social">
            <a className="btn sm primary" href="mailto:Dean@obsidea.com?subject=Daily%20Ticket%20feedback"><Icon name="mail" size={16} />Email Dean</a>
            <a className="btn sm ghost" href="https://github.com/Deanishes/hideandseekjapan/issues" target="_blank" rel="noopener noreferrer"><Icon name="external" size={16} />GitHub Issues</a>
          </div>
        </section>
      </div>
    </dialog>
  );
}

function Top({ st, onInfo, onFeedback }: { st: number; onInfo: () => void; onFeedback: () => void }) {
  const settings = useSettings(undefined, 'header');
  return (
    <header className="hx-top">
      <div className="brand brand-logo"><img src={import.meta.env.BASE_URL + 'logo-daily-ticket-black.png'} alt="Daily Ticket" width="80" height="40" /><span>Hide and Seek in Japan</span></div>
      <div className="row">
        {st > 0 && <span className="hx-streak">{st}-day streak</span>}
        <button className="btn sm ghost" onClick={onFeedback} aria-label="Feedback" aria-haspopup="dialog"><Icon name="mail" size={16} /><span className="hx-lbl">Feedback</span></button>
        <button className="btn sm ghost" onClick={onInfo} aria-label="Info" aria-haspopup="dialog"><Icon name="info" size={16} /><span className="hx-lbl">Info</span></button>
        {settings.button}
      </div>
      {settings.ui}
    </header>
  );
}


/** today's hider personality on the ticket (a clue, not the rule) */
function PersonaLine({ today }: { today: string }) {
  const id = dailyPersona(today);
  if (!id) return <p className="t-persona muted">From {fmtDate(PERSONA_EPOCH)}, each day’s hider has a personality.</p>;
  const P = PERSONAS[id];
  return (
    <p className="t-persona" title={P.clue}>
      <Icon name={P.icon} size={16} /><span><span className="muted">Today’s hider: </span>{P.name}<span className="muted t-clue"><span className="t-dot"> · </span>{P.clue}</span></span>
    </p>
  );
}

const ARCHIVE_SHOWN = 5;

/** the start city in the headline: rolls through the cities like a departure board, then settles on today's,
 * and rolls again now and then so you can see the hunts start all over Japan. Still with reduced motion. */
function CityRoll({ city }: { city: string }) {
  const names = START_CITIES.map((c) => c.en);
  const [shown, setShown] = useState(city);
  const [rolling, setRolling] = useState(false);
  useEffect(() => {
    if (reducedMotion()) { setShown(city); return; }
    let timers: ReturnType<typeof setTimeout>[] = [];
    const roll = () => {
      setRolling(true);
      // a run of other cities, slowing down, ending on today's
      const start = Math.floor(Math.random() * names.length);
      const steps = 12;
      let at = 0;
      for (let i = 0; i < steps; i++) {
        at += 70 + i * i * 4;
        const name = i === steps - 1 ? city : names[(start + i) % names.length] === city ? names[(start + i + 1) % names.length] : names[(start + i) % names.length];
        timers.push(setTimeout(() => setShown(name), at));
      }
      timers.push(setTimeout(() => setRolling(false), at + 50));
    };
    roll();
    const again = setInterval(() => { timers.forEach(clearTimeout); timers = []; roll(); }, 9000);
    return () => { clearInterval(again); timers.forEach(clearTimeout); };
  }, [city]);
  return (
    <span className={'city-roll' + (rolling ? ' rolling' : '')}>
      <span className="cr-label">{city}</span>
      {/* every name stacked invisibly: the space is as wide as the longest, so the headline never jumps */}
      {names.map((n) => <span key={n} className="cr-ghost" aria-hidden="true">{n}</span>)}
      <span className="cr-name" key={shown} aria-hidden="true">{shown}</span>
    </span>
  );
}

/** what the secret destination might look like: cycles while you decide */
const MOTIFS = ['torii', 'fuji', 'sakura', 'shrine', 'castle', 'pagoda', 'onsen', 'shinkansen', 'lantern', 'bridge'];

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function Mystery() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % MOTIFS.length), reducedMotion() ? 3200 : 1600);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="unknown" role="img" aria-label="Unknown destination">
      {MOTIFS.map((m, k) => <Icon key={m} name={m} size={40} className={k === i ? 'on' : k === (i + MOTIFS.length - 1) % MOTIFS.length ? 'off' : ''} />)}
    </span>
  );
}

/** the ticket leans towards the pointer wherever it is on the page */
function useTilt<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion() || typeof matchMedia !== 'function' || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const cur = { x: 0, y: 0 };
    const tgt = { x: 0, y: 0 };
    let raf = 0;
    const draw = () => {
      cur.x += (tgt.x - cur.x) * 0.08;
      cur.y += (tgt.y - cur.y) * 0.08;
      el.style.setProperty('--tx', cur.x.toFixed(4));
      el.style.setProperty('--ty', cur.y.toFixed(4));
      raf = Math.abs(tgt.x - cur.x) + Math.abs(tgt.y - cur.y) > 0.0005 ? requestAnimationFrame(draw) : 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      // -1..1 across the whole viewport, measured from the ticket's centre
      tgt.x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (innerWidth / 2)));
      tgt.y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (innerHeight / 2)));
      kick();
    };
    const leave = () => { tgt.x = 0; tgt.y = 0; kick(); };
    el.classList.add('tilt');
    addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      el.classList.remove('tilt');
    };
  }, []);
  return ref;
}

/** today's board from the home page: only once today's game is over, so it can't give anything away */
function HomeBoard({ engine, today, onClose }: { engine: Engine; today: string; onClose: () => void }) {
  const r = dailyResults()[today];
  useEffect(() => {
    const k = (ev: KeyboardEvent) => ev.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  const perfect = r?.perfect ?? (r ? perfectTime(engine, newGame(engine.data, 'daily', 'medium', 'daily:' + today)) : 0);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="hb-title" onClick={onClose}>
      <div className="modal home-board" onClick={(ev) => ev.stopPropagation()}>
        <div className="body">
          <div className="hb-head">
            <h3 id="hb-title">{r ? 'Today’s leaderboard' : 'Not yet'}</h3>
            <button className="btn ghost sm" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
          </div>
          {r
            ? <TodaysBoard date={today} perfect={perfect} isToday startOpen mine={r.found ? { final: r.final, asks: r.asks, rides: r.rides } : null} />
            : <><p className="hb-locked">Complete today’s game to see today’s leaderboard.</p><button className="btn primary block" onClick={onClose}>OK</button></>}
        </div>
      </div>
    </div>
  );
}

export default function Home(p: HomeProps) {
  const h = useHome(p);
  const [all, setAll] = useState(false);
  const [info, setInfo] = useState(false);
  const [fb, setFb] = useState(false);
  const [lb, setLb] = useState(false);
  const openBoard = () => { track('home-leaderboard', { unlocked: !!dailyResults()[p.today] }); setLb(true); };
  const tilt = useTilt<HTMLElement>();
  const ts = h.todayStatus;
  const past = all ? h.past : h.past.slice(0, ARCHIVE_SHOWN);
  return (
    <div className="home hx hx-c">
      <div className="wrap">
        <Top st={h.st} onInfo={() => setInfo(true)} onFeedback={() => setFb(true)} />
        <Feedback open={fb} onClose={() => setFb(false)} />
        <Info open={info} onClose={() => setInfo(false)} n={h.n} />
        {lb && <HomeBoard engine={p.engine} today={p.today} onClose={() => setLb(false)} />}
        <section className="hx-c-hero" aria-labelledby="hx-c-title">
          <div className="hx-c-copy">
            <h1 id="hx-c-title">It&rsquo;s time to seek, your ticket starts in <CityRoll city={h.city.en} /></h1>
            <p>Someone is hiding at one of {h.n} stations across Japan. Ask questions, ride the network and find them in as little game time as you can.</p>
          </div>
          <article ref={tilt} className="ticket main" aria-label={`Daily hunt ${h.no}: ${h.from.en} to an unknown station`}>
            <div className="t-body">
              <div className="t-head"><span>Daily hunt #{h.no}</span><span className="jp">乗車券</span></div>
              <div className="t-route">
                <div className="stop">
                  <span className="lbl">From</span>
                  <span className="ja jp">{h.from.ja}</span>
                  <span className="en">{h.from.en}</span>
                </div>
                <div className="line" aria-hidden="true"><Icon name="ride" size={22} /></div>
                <div className="stop to">
                  <span className="lbl">To</span>
                  <Mystery />
                  <span className="en">Unknown</span>
                </div>
              </div>
              <dl className="t-meta">
                <div><dt>Date</dt><dd>{fmtDate(p.today)}</dd></div>
                <div><dt>Departs</dt><dd>00:00</dd></div>
                <div><dt>Valid</dt><dd>1 attempt</dd></div>
              </dl>
              <PersonaLine today={p.today} />
            </div>
            <div className="t-stub">
              {ts.kind === 'done'
                ? <><span className="punch" aria-hidden="true" />{ts.medal && <MedalBadge medal={ts.medal} small />}<span className="t-used">{ts.short}</span><button className="btn" onClick={() => p.onDaily(p.today)}>See map</button><button className="btn" onClick={openBoard}><Icon name="users" size={18} />Leaderboard</button></>
                : <><span className="t-stub-no">#{h.no}</span><button className="btn primary" onClick={() => p.onDaily(p.today)}>{ts.kind === 'play' ? `Resume · ${ts.short}` : 'Today’s Game'}</button><button className="btn" onClick={openBoard}><Icon name="users" size={18} />Leaderboard</button></>}
            </div>
          </article>
        </section>

        <section className="hx-c-more" aria-label="Other ways to play">
          <article className="ticket dark">
            <div className="t-body">
              <h2 className="t-title">Multiplayer Mode</h2>
              <p>Hide from your friend(s), taking it in turns to hide in locations across Japan. Win by hiding for the longest</p>
            </div>
            <div className="t-stub"><button className="btn primary" onClick={p.onVersus}>Open a room</button><button className="btn join-btn" onClick={p.onVersus}>Join room</button></div>
          </article>
          <article className="ticket">
            <div className="t-body">
              <h2 className="t-title">Practice</h2>
              <p>Practice from a random starting location. Easy hides in big stations, where hard can be anywhere across Japan</p>
            </div>
            <div className="t-stub col">
              <button className="btn sm" onClick={() => p.onPractice('easy')}>Easy</button>
              <button className="btn sm" onClick={() => p.onPractice('medium')}>Medium</button>
              <button className="btn sm" onClick={() => p.onPractice('hard')}>Hard</button>
            </div>
          </article>
        </section>

        <section className="hx-c-arch" aria-labelledby="hx-c-arch">
          <div className="arch-head">
            <h2 id="hx-c-arch">Previous Days Archive</h2>
            <span className="muted small">{h.past.length} earlier hunts</span>
          </div>
          <div className="stubs">
            {past.map((d) => {
              const s = h.status(d);
              return (
                <button key={d} className={'stub ' + s.kind} onClick={() => p.onDaily(d)}>
                  <span className="n">#{dailyNumber(d)}</span>
                  <span className="d">{fmtDate(d)}<span className="from">{START_CITIES[dailyStartCity(d)].en}</span></span>
                  <span className="s">{s.kind === 'done' && <span className="punch" aria-hidden="true" />}{s.medal && <MedalBadge medal={s.medal} small />}{s.text}</span>
                </button>
              );
            })}
          </div>
          {h.past.length > ARCHIVE_SHOWN && (
            <button className="btn ghost sm more" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show ${h.past.length - ARCHIVE_SHOWN} more`}
              <Icon name="chevron" size={16} className={all ? 'flip' : ''} />
            </button>
          )}
        </section>
        <HowTo />
        <Footer />
      </div>
    </div>
  );
}
