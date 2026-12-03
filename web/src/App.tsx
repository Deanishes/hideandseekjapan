import { useEffect, useState } from 'react';
import { loadData } from './engine/data';
import { jstDateKey, newGame, type Difficulty, type Engine, type GameState } from './engine/game';
import { buildNetwork } from './engine/routing';
import { clearGame, loadGame } from './storage';
import Game from './ui/Game';
import Home from './ui/Home';
import Versus from './ui/Versus';
import StampBook from './ui/StampBook';

type Screen = { kind: 'home' } | { kind: 'game'; slot: string; state: GameState } | { kind: 'versus'; code: string | null } | { kind: 'stamps' };

function roomFromUrl(): string | null {
  try {
    const r = new URLSearchParams(location.search).get('room');
    return r && /^[A-Z0-9]{5}$/.test(r.toUpperCase()) ? r.toUpperCase() : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>(() => {
    const r = roomFromUrl();
    return r ? { kind: 'versus', code: r } : { kind: 'home' };
  });
  const [, force] = useState(0);
  const today = jstDateKey();

  useEffect(() => {
    loadData()
      .then((data) => setEngine({ data, net: buildNetwork(data) }))
      .catch((e) => setErr(String(e)));
  }, []);

  if (err) return <div className="loading">Could not load game data: {err}</div>;
  if (!engine) return <div className="loading">Loading 8971 stations…</div>;

  const startDaily = (dateKey: string) => {
    const slot = `daily:${dateKey}`;
    const saved = loadGame(slot);
    setScreen({ kind: 'game', slot, state: saved ?? newGame(engine.data, 'daily', 'medium', slot) });
  };
  const startPractice = (d: Difficulty) => {
    clearGame('practice');
    const seed = `practice:${d}:${Date.now()}:${Math.random()}`;
    setScreen({ kind: 'game', slot: 'practice', state: newGame(engine.data, 'practice', d, seed) });
  };
  const exit = () => {
    setScreen({ kind: 'home' });
    force((x) => x + 1);
  };

  if (screen.kind === 'stamps') return <StampBook engine={engine} onExit={exit} />;
  if (screen.kind === 'versus') return <Versus engine={engine} initialCode={screen.code} onExit={exit} />;
  if (screen.kind === 'game') {
    return (
      <Game
        key={screen.state.seedKey}
        engine={engine}
        initial={screen.state}
        slot={screen.slot}
        onExit={exit}
        onNewPractice={screen.state.mode === 'practice' ? () => startPractice(screen.state.difficulty) : undefined}
      />
    );
  }
  const practiceSaved = loadGame('practice');
  return (
    <Home
      engine={engine}
      today={today}
      practiceSaved={practiceSaved}
      onDaily={startDaily}
      onPractice={startPractice}
      onResumePractice={() => practiceSaved && setScreen({ kind: 'game', slot: 'practice', state: practiceSaved })}
      onVersus={() => setScreen({ kind: 'versus', code: null })}
      onStamps={() => setScreen({ kind: 'stamps' })}
    />
  );
}
