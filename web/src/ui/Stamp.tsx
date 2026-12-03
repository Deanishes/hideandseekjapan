// An eki stamp drawn as SVG: a round ink stamp in the region's colour with the station's name in
// Japanese and English and a motif from the icon set. Found / hid stamps carry a small seal.
import type { GameData, Station } from '../engine/data';
import { hashSeed } from '../engine/rng';
import type { Stamp as StampData } from '../stamps';
import { ICON_PATHS } from './Icon';

/** one ink colour per region (meta.regions: Hokkaido, Tohoku, Kanto, Chubu, Kansai, Chugoku, Shikoku, Kyushu) */
export const REGION_INK = ['#2f63b0', '#23805f', '#c43a2d', '#7650b8', '#b23a6b', '#b8701a', '#14858f', '#86562a'];

const PLAIN = ['torii', 'sakura', 'pagoda', 'lantern', 'shrine', 'onsen'];
/** a motif that suits the station: Shinkansen, mountains, the sea, a big city, else a classic */
export function motifFor(s: Station): string {
  if (s.modes.includes('shinkansen')) return 'shinkansen';
  if (s.elev >= 400) return s.elev >= 800 ? 'fuji' : 'mountain';
  if (s.coast <= 0.6) return 'wave';
  if ((s.pax ?? 0) >= 50000) return 'city';
  return PLAIN[hashSeed('motif:' + s.id) % PLAIN.length];
}

export function inkFor(d: GameData, s: Station): string {
  return REGION_INK[d.meta.prefs[s.pref]?.region ?? 2] ?? REGION_INK[2];
}

export default function StampArt({ d, s, stamp, size = 120 }: { d: GameData; s: Station; stamp?: StampData; size?: number }) {
  const ink = inkFor(d, s);
  const tilt = (hashSeed('tilt:' + s.id) % 13) - 6;
  const ja = s.ja.length > 7 ? s.ja.slice(0, 7) + '…' : s.ja;
  const jaSize = Math.min(19, 78 / Math.max(2, ja.length));
  const en = s.en.length > 18 ? s.en.slice(0, 17) + '…' : s.en;
  const enSize = Math.min(10.5, 80 / Math.max(6, en.length * 0.74));
  const seal = stamp?.f ? '発見' : stamp?.h ? '潜伏' : null;
  return (
    <svg className="stamp-art" width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`Stamp: ${s.en} (${s.ja})${stamp?.f ? ', found the hider here' : stamp?.h ? ', hid here' : ''}`}>
      <g transform={`rotate(${tilt} 60 60)`} style={{ color: ink }} opacity="0.92">
        <circle cx="60" cy="60" r="55" fill="none" stroke="currentColor" strokeWidth="3.2" />
        <circle cx="60" cy="60" r="49" fill="none" stroke="currentColor" strokeWidth="1.1" strokeDasharray={stamp?.f ? '0' : '2.4 2.2'} />
        <text x="60" y="36" textAnchor="middle" fontSize={jaSize} fill="currentColor" fontFamily="'Noto Sans JP', sans-serif" fontWeight="500">{ja}</text>
        <g transform="translate(43 41) scale(1.42)">
          <path d={ICON_PATHS[motifFor(s)] ?? ICON_PATHS.torii} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
        <line x1="26" y1="82" x2="94" y2="82" stroke="currentColor" strokeWidth="1" />
        <text x="60" y="94" textAnchor="middle" fontSize={enSize} fill="currentColor" fontFamily="Inter, sans-serif" letterSpacing="0.04em">{en.toUpperCase()}</text>
        <text x="60" y="104" textAnchor="middle" fontSize="6.5" fill="currentColor" fontFamily="Inter, sans-serif" letterSpacing="0.1em">{(stamp?.d ?? '').replace(/-/g, '.')}</text>
      </g>
      {seal && (
        <g transform="rotate(-12 103 11)">
          <rect x="88" y="2" width="30" height="18" rx="3" fill="#e4f222" stroke="#0c0a08" strokeWidth="1.4" />
          <text x="103" y="15" textAnchor="middle" fontSize="10" fill="#0c0a08" fontFamily="'Noto Sans JP', sans-serif" fontWeight="500">{seal}</text>
        </g>
      )}
    </svg>
  );
}
