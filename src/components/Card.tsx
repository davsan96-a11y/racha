import { COLORS, SPECIALS, isNum, numVal } from '../lib/cards';

/** Carta de ¡Racha!: número de color o especial */
export function Card({ c, size = 'md', fresh, bad }: { c: string; size?: 'sm' | 'md' | 'lg'; fresh?: boolean; bad?: boolean }) {
  if (isNum(c)) {
    const col = COLORS[c[0]];
    return (
      <span
        className={`card-c card-${size} card-num ${fresh ? 'is-fresh' : ''} ${bad ? 'is-bad' : ''}`}
        style={{ background: col.css }}
        aria-label={`${numVal(c)} ${col.name}`}
        data-card={c}
      >
        <span className="card-v">{numVal(c)}</span>
      </span>
    );
  }
  const s = SPECIALS[c];
  return (
    <span className={`card-c card-${size} card-special ${fresh ? 'is-fresh' : ''}`} aria-label={s?.name} data-card={c}>
      <span className="card-icon">{s?.icon}</span>
      {size !== 'sm' && <span className="card-name">{s?.name}</span>}
    </span>
  );
}
