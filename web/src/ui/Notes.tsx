// Sticky notes on the map: tap "Note", tap the map, write. Kept on this device for this game.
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

export function useMapNotes(e: Engine, key: string) {
  const [notes, setNotes] = useState<MapNote[]>(() => load(key));
  const [placing, setPlacing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { setNotes(load(key)); setOpen(null); setPlacing(false); }, [key]);
  const update = (n: MapNote[]) => { setNotes(n); save(key, n); };

  const onPlace = (lat: number, lon: number) => {
    const n: MapNote = { id: Math.random().toString(36).slice(2, 10), lat, lon, text: '', at: Date.now() };
    update([...notes, n]);
    setPlacing(false);
    setOpen(n.id);
  };
  /** keep the text, or drop the note if it was left empty */
  const commit = (id: string, text: string) => {
    update(text.trim() ? notes.map((n) => (n.id === id ? { ...n, text } : n)) : notes.filter((n) => n.id !== id));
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

  const ui = (
    <>
      <button className={'note-btn glass' + (placing ? ' on' : '')} aria-pressed={placing} onClick={() => setPlacing(!placing)} title="Leave a note on the map">
        <Icon name="note" size={18} /><span className="lbl">{placing ? 'Cancel' : 'Note'}</span>{notes.length > 0 && !placing && <span className="badge">{notes.length}</span>}
      </button>
      {placing && <div className="note-hint" role="status">Tap the map where you want your note</div>}
      {note && <NoteDialog note={note} near={near} onSave={(text) => commit(note.id, text)} onDelete={() => { update(notes.filter((n) => n.id !== note.id)); setOpen(null); }} />}
    </>
  );
  return { mapProps: { notes, placing, onPlace, onNote: (id: string) => { setPlacing(false); setOpen(id); } }, ui };
}

function NoteDialog({ note, near, onSave, onDelete }: {
  note: MapNote; near: { s: { en: string; ja: string }; km: number } | null;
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
            <div className="micro">{note.text ? 'Note' : 'New note'}{near ? ` · near ${near.s.en}` : ''}</div>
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
        <p className="small muted note-foot">Only you can see your notes. They stay on this device for this game.</p>
      </div>
    </div>
  );
}
