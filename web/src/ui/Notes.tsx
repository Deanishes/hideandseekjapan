// Sticky notes on the map: tap "Note", tap the map, write. Kept on this device for this game;
// in group play the seekers' notes are shared with the team through the room.
import { useEffect, useMemo, useRef, useState } from 'react';
import { havKm } from '../engine/data';
import type { Engine } from '../engine/game';
import Icon from './Icon';
import type { MapNote } from './MapView';

const load = (key: string): MapNote[] => {
  try { const v = localStorage.getItem('hsj:notes:' + key); return v ? (JSON.parse(v) as MapNote[]) : []; } catch { return []; }
};
const save = (key: string, n: MapNote[]) => {
  try { localStorage.setItem('hsj:notes:' + key, JSON.stringify(n)); } catch { /* ignore */ }
};

/** group play: notes shared with the other seekers in the room */
export interface NoteShare {
  /** your name, shown on notes you write */
  by: string;
  /** the latest notes another seeker sent; n changes with every message */
  incoming: { notes: MapNote[]; n: number } | null;
  send: (notes: MapNote[]) => void;
}

/** combine two note lists: newest edit of each note wins, deletions included */
export function mergeNotes(a: MapNote[], b: MapNote[]): MapNote[] {
  const byId = new Map<string, MapNote>();
  for (const n of [...a, ...b]) {
    const cur = byId.get(n.id);
    if (!cur || n.at > cur.at) byId.set(n.id, n);
  }
  return [...byId.values()];
}

/** multiplayer: forget every note from a room once its round is over */
export function clearRoomNotes(code: string) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith('hsj:notes:') && k.includes(code + ':')) localStorage.removeItem(k);
    }
  } catch { /* ignore */ }
}

export function useMapNotes(e: Engine, key: string, share?: NoteShare) {
  // all notes, including deleted ones (kept so a deletion reaches the rest of the team)
  const [all, setAll] = useState<MapNote[]>(() => load(key));
  const [placing, setPlacing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const allRef = useRef(all);
  allRef.current = all;
  const shareRef = useRef(share);
  shareRef.current = share;
  useEffect(() => { setAll(load(key)); setOpen(null); setPlacing(false); }, [key]);
  /** what the team gets: written notes and deletions, never an empty draft */
  const outgoing = (n: MapNote[]) => n.filter((x) => x.deleted || x.text.trim());
  const update = (n: MapNote[], broadcast = true) => {
    setAll(n);
    allRef.current = n;
    save(key, n);
    if (broadcast && shareRef.current) shareRef.current.send(outgoing(n));
  };

  // a teammate's notes arrived
  useEffect(() => {
    if (!share?.incoming) return;
    update(mergeNotes(allRef.current, share.incoming.notes), false);
  }, [share?.incoming?.n]);  // eslint-disable-line react-hooks/exhaustive-deps

  // resend now and then, so a teammate who reconnects catches up
  useEffect(() => {
    if (!share) return;
    const tick = () => { const o = outgoing(allRef.current); if (o.length) shareRef.current?.send(o); };
    tick();
    const t = setInterval(tick, 15000);
    return () => clearInterval(t);
  }, [key, !!share]);  // eslint-disable-line react-hooks/exhaustive-deps

  const notes = useMemo(() => all.filter((n) => !n.deleted), [all]);

  const onPlace = (lat: number, lon: number) => {
    const n: MapNote = { id: Math.random().toString(36).slice(2, 10), lat, lon, text: '', at: Date.now(), by: share?.by };
    update([...all, n], false);
    setPlacing(false);
    setOpen(n.id);
  };
  const remove = (id: string) => update(all.map((n) => (n.id === id ? { ...n, text: '', deleted: true, at: Date.now() } : n)));
  /** keep the text, or drop the note if it was left empty */
  const commit = (id: string, text: string) => {
    const cur = all.find((n) => n.id === id);
    if (!text.trim()) {
      // a draft nobody else has seen just disappears; a shared note is deleted for everyone
      if (cur?.text.trim()) remove(id); else update(all.filter((n) => n.id !== id), false);
    } else if (text !== cur?.text) {
      update(all.map((n) => (n.id === id ? { ...n, text, at: Date.now(), by: share?.by ?? n.by } : n)));
    }
    setOpen(null);
  };

  const note = notes.find((n) => n.id === open) ?? null;
  const near = useMemo(() => {
    if (!note) return null;
    let best = -1, bd = Infinity;
    for (const id of e.data.playable) {
      const s = e.data.stations[id];
      const d = havKm(note.lat, note.lon, s.lat, s.lon);
      if (d < bd) { bd = d; best = id; }
    }
    return best >= 0 ? { s: e.data.stations[best], km: bd } : null;
  }, [note?.id, note?.lat]);  // eslint-disable-line react-hooks/exhaustive-deps

  const button = (
      <button className={'note-btn glass' + (placing ? ' on' : '')} aria-pressed={placing} onClick={() => setPlacing(!placing)} title="Leave a note on the map">
        <Icon name="note" size={18} /><span className="lbl">{placing ? 'Cancel' : 'Note'}</span>{notes.length > 0 && !placing && <span className="badge">{notes.length}</span>}
      </button>
  );
  const ui = (
    <>
      {placing && <div className="note-hint" role="status">Tap the map where you want your note</div>}
      {note && <NoteDialog note={note} near={near} shared={!!share} onSave={(text) => commit(note.id, text)} onDelete={() => { remove(note.id); setOpen(null); }} />}
    </>
  );
  return { button, mapProps: { notes, placing, onPlace, onNote: (id: string) => { setPlacing(false); setOpen(id); } }, ui };
}

function NoteDialog({ note, near, shared, onSave, onDelete }: {
  note: MapNote; near: { s: { en: string; ja: string }; km: number } | null; shared: boolean;
  onSave: (t: string) => void; onDelete: () => void;
}) {
  const [text, setText] = useState(note.text);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setText(note.text); ta.current?.focus(); }, [note.id]);  // eslint-disable-line react-hooks/exhaustive-deps
  const done = () => onSave(text);
  return (
    <div className="confirm-wrap" role="dialog" aria-modal="true" aria-labelledby="nt-t"
      onKeyDown={(ev) => { if (ev.key === 'Escape') done(); }}
      onClick={(ev) => { if (ev.target === ev.currentTarget) done(); }}>
      <div className="confirm glass note-card">
        <div className="note-head">
          <div>
            <div className="micro">{note.text ? (shared && note.by ? `Note by ${note.by}` : 'Note') : 'New note'}{near ? ` · near ${near.s.en}` : ''}</div>
            <h3 id="nt-t">{near ? <>{near.s.en} <span className="jp muted">{near.s.ja}</span></> : 'Map note'}</h3>
          </div>
          <button className="x" onClick={done} aria-label="Close"><Icon name="close" size={18} /></button>
        </div>
        <label className="sr" htmlFor="nt-x">Note text</label>
        <textarea id="nt-x" ref={ta} value={text} maxLength={600} rows={5} placeholder="e.g. Hider said yes to the sea question here. Check the coast line next."
          onChange={(ev) => setText(ev.target.value)}
          onKeyDown={(ev) => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) done(); }} />
        <div className="row">
          <button className="btn primary" onClick={done}><Icon name="check" size={18} />Save note</button>
          {note.text && <button className="btn ghost" onClick={onDelete}><Icon name="trash" size={18} />Delete</button>}
        </div>
        <p className="small muted note-foot">{shared ? 'Shared with the other seekers, never the hider. Notes are cleared when the round ends.' : 'Only you can see your notes. They stay on this device for this game.'}</p>
      </div>
    </div>
  );
}
