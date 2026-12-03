import { useEffect, useState, type ReactNode } from 'react';
import Icon from './Icon';

/** the Activity button under Tutorial on the map, and the scrollable pop-up it opens */
export function useActivity(title: string, summary: string, body: () => ReactNode) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      // a zoomed photo closes first; the pop-up stays open under it
      if (ev.key === 'Escape' && !document.querySelector('.photo-big')) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const button = (
    <button className={'note-btn act-btn glass' + (open ? ' on' : '')} aria-label="Activity" aria-pressed={open} aria-haspopup="dialog" onClick={() => setOpen(!open)} title="Everything that has happened so far">
      <Icon name="log" size={18} /><span className="lbl">Activity</span>
    </button>
  );
  const ui = open ? (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="act-title" onClick={() => setOpen(false)}>
      <div className="modal activity" onClick={(ev) => ev.stopPropagation()}>
        <div className="act-head">
          <div className="grow">
            <div className="micro">{summary}</div>
            <h3 id="act-title">{title}</h3>
          </div>
          <button className="x" onClick={() => setOpen(false)} aria-label="Close" autoFocus><Icon name="close" size={18} /></button>
        </div>
        <div className="act-body">{body()}</div>
      </div>
    </div>
  ) : null;
  return { button, ui, open, close: () => setOpen(false) };
}
