import type { Player } from './types';

export const COLORS: Record<string, { name: string; css: string }> = {
  r: { name: 'rojo', css: 'var(--c-r)' },
  a: { name: 'azul', css: 'var(--c-a)' },
  v: { name: 'verde', css: 'var(--c-v)' },
  m: { name: 'morado', css: 'var(--c-m)' },
};

export const SPECIALS: Record<string, { icon: string; name: string; desc: string }> = {
  E: { icon: '🛡️', name: 'Escudo', desc: 'Te salva del próximo reventón' },
  D: { icon: '✖️2', name: 'Doble', desc: 'Tus puntos de la ronda ×2' },
  R: { icon: '🎯', name: 'Reto', desc: 'Elige a alguien: roba una carta ya' },
  C: { icon: '🃏', name: 'Comodín', desc: 'Vale 0 y deja libre la siguiente' },
};

export const isNum = (c: string) => /^[ravm]\d+$/.test(c);
export const numVal = (c: string) => Number(c.slice(1));

/** La baraja completa (54 cartas) */
export function fullDeck(): string[] {
  const d: string[] = [];
  for (const col of ['r', 'a', 'v', 'm']) for (let v = 1; v <= 10; v++) d.push(col + v);
  for (const [c, n] of [
    ['E', 3],
    ['D', 3],
    ['R', 4],
    ['C', 4],
  ] as const)
    for (let i = 0; i < n; i++) d.push(c);
  return d;
}

/** ¿Revienta esta carta encima de `last`? */
export function busts(card: string, last: string | null) {
  if (!isNum(card) || !last || last === 'C') return false;
  return numVal(card) <= numVal(last) && card[0] !== last[0];
}

/**
 * Probabilidad aproximada de reventar al robar: cartas que quedan = baraja completa menos las que se
 * ven en las manos. (El orden real de la baraja nunca sale del servidor.)
 */
export function bustRisk(me: Player, players: Player[]): number {
  if (!me.last_num || me.last_num === 'C' || me.shield) return 0;
  const left = fullDeck();
  for (const p of players)
    for (const c of p.hand) {
      const i = left.indexOf(c);
      if (i >= 0) left.splice(i, 1);
    }
  if (!left.length) return 0;
  return left.filter((c) => busts(c, me.last_num)).length / left.length;
}

/** Puntos de una mano (igual que el servidor) */
export function handPts(p: Pick<Player, 'hand' | 'doubled'>) {
  const nums = p.hand.filter(isNum);
  const sum = nums.reduce((s, c) => s + numVal(c), 0) * (p.doubled ? 2 : 1);
  const colors = new Set(nums.map((c) => c[0]));
  return sum + (colors.size === 4 ? 10 : 0);
}
