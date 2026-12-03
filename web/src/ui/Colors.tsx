/** colours a player can choose for their dot on the map (all readable against the light map and a black outline) */
export const PALETTE: { id: string; name: string; hex: string }[] = [
  { id: 'yellow', name: 'Signal yellow', hex: '#e4f222' },
  { id: 'coral', name: 'Coral', hex: '#ff6b4a' },
  { id: 'sky', name: 'Sky blue', hex: '#3fa9f5' },
  { id: 'mint', name: 'Mint', hex: '#2fd18b' },
  { id: 'violet', name: 'Violet', hex: '#9b7bff' },
  { id: 'pink', name: 'Sakura pink', hex: '#ff7ac6' },
  { id: 'orange', name: 'Orange', hex: '#ff9f1c' },
  { id: 'teal', name: 'Teal', hex: '#13b5b1' },
];

export const DEFAULT_COLOR = PALETTE[0].hex;

/** a colour from the palette only: anything else (an old save, a stranger's message) falls back to yellow */
export function colorOf(c?: string | null): string {
  return PALETTE.some((p) => p.hex === c) ? c! : DEFAULT_COLOR;
}

/** the colour this device's player chose, for solo games too */
export function myColor(): string {
  try { return colorOf(JSON.parse(localStorage.getItem('hsj:me') ?? 'null')?.color); } catch { return DEFAULT_COLOR; }
}

/** the first palette colour nobody in the room has yet */
export function freeColor(taken: string[]): string {
  return PALETTE.find((p) => !taken.includes(p.hex))?.hex ?? DEFAULT_COLOR;
}

/** taken: colours other players in the room already have (shown crossed out, not selectable) */
export function ColorPicker({ value, onChange, id = 'col', taken = [] }: { value?: string; onChange: (hex: string) => void; id?: string; taken?: string[] }) {
  const cur = colorOf(value);
  return (
    <div className="swatches" role="radiogroup" aria-labelledby={id}>
      {PALETTE.map((p) => {
        const off = taken.includes(p.hex) && cur !== p.hex;
        return (
          <button
            key={p.id} type="button" role="radio" aria-checked={cur === p.hex} aria-label={off ? `${p.name} (taken)` : p.name} title={off ? `${p.name}: taken` : p.name}
            disabled={off} className={'swatch' + (cur === p.hex ? ' on' : '') + (off ? ' taken' : '')} style={{ background: p.hex }} onClick={() => onChange(p.hex)}
          />
        );
      })}
    </div>
  );
}

export const Dot = ({ color }: { color?: string }) => <i className="pdot" style={{ background: colorOf(color) }} aria-hidden="true" />;
