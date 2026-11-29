import { test, expect } from '@playwright/test';
import { createRoom, joinRoom, newPlayer, rpc, setSettings, shot, stateOf, waitPhase, type P } from './helpers';

/** ¡Racha!: reglas del servidor con partidas simuladas, y una partida real con 3 móviles */

type Who = { code: string; id: string; secret: string; name: string };
const w = (p: Who) => ({ p_code: p.code, p_player_id: p.id, p_secret: p.secret });
const isNum = (c: string) => /^[ravm]\d+$/.test(c);
const val = (c: string) => Number(c.slice(1));

/** Recalcula una mano según las reglas y comprueba que el servidor la ha tratado bien */
function checkHand(p: any) {
  let last: string | null = null;
  const nums: string[] = [];
  for (let i = 0; i < p.hand.length; i++) {
    const c = p.hand[i];
    if (c === 'C') last = 'C';
    if (!isNum(c)) continue;
    const bad = last && last !== 'C' && val(c) <= val(last) && c[0] !== last[0];
    if (bad) {
      // Solo puede ser la última carta de quien ha reventado
      expect(p.status, `${p.name} ${p.hand.join(',')}`).toBe('bust');
      expect(i, `${p.name} ${p.hand.join(',')}`).toBe(p.hand.length - 1);
    }
    nums.push(c);
    last = c;
  }
  const sum = nums.reduce((s, c) => s + val(c), 0) * (p.hand.includes('D') ? 2 : 1);
  const rainbow = new Set(nums.map((c) => c[0])).size === 4 ? 10 : 0;
  return p.status === 'bust' ? 0 : sum + rainbow;
}

test('reglas: partidas simuladas completas con 4 jugadores', async () => {
  for (let game = 0; game < 3; game++) {
    const h = await rpc('rch_create_room', { p_name: 'H', p_emoji: '🦊' });
    const all: Who[] = [{ code: h.code, id: h.player_id, secret: h.secret, name: 'H' }];
    for (const n of ['A', 'B', 'C']) {
      const j = await rpc('rch_join_room', { p_code: h.code, p_name: n, p_emoji: '🐻' });
      all.push({ code: h.code, id: j.player_id, secret: j.secret, name: n });
    }
    const host = all[0];
    await rpc('rch_update_settings', { ...w(host), p_settings: { target: 100 } });
    await expect(rpc('rch_action', { ...w(all[1]), p_round: 1, p_action: 'draw' })).resolves.toMatchObject({ ok: false });
    await rpc('rch_start', w(host));
    const totals = new Map<string, number>();
    let steps = 0;
    let rounds = 0;
    let seenReto = false;
    let seenShield = false;
    for (;;) {
      const s = await rpc('rch_get_state', w(host));
      expect(s.deck).toBeUndefined(); // la baraja nunca sale del servidor
      if (s.phase === 'round_end' || s.phase === 'final') {
        rounds++;
        for (const p of s.players) {
          const pts = checkHand(p);
          expect(p.round_pts, `${p.name} ${p.hand.join(',')}`).toBe(pts);
          totals.set(p.id, (totals.get(p.id) ?? 0) + pts);
          expect(p.total).toBe(totals.get(p.id));
        }
        if (s.phase === 'final') {
          expect(Math.max(...s.players.map((p: any) => p.total))).toBeGreaterThanOrEqual(100);
          break;
        }
        expect(Math.max(...s.players.map((p: any) => p.total))).toBeLessThan(100);
        await rpc('rch_next_round', { ...w(host), p_round: s.round });
        await rpc('rch_next_round', { ...w(host), p_round: s.round }); // doble toque: no salta otra ronda
        expect((await rpc('rch_get_state', w(host))).round).toBe(s.round + 1);
        continue;
      }
      if (++steps > 2000) throw new Error('la partida no acaba');
      for (const e of s.log) {
        if (e.r === 'reto') seenReto = true;
        if (e.r === 'shield') seenShield = true;
      }
      if (s.pending_reto) {
        const who = all.find((p) => p.id === s.pending_reto)!;
        const targets = s.players.filter((p: any) => p.status === 'in');
        const t = targets[Math.floor(Math.random() * targets.length)];
        await rpc('rch_reto', { ...w(who), p_round: s.round, p_target: t.id });
        continue;
      }
      const who = all.find((p) => p.id === s.turn_id)!;
      const me = s.players.find((p: any) => p.id === who.id);
      // Fuera de turno no se puede
      const other = all.find((p) => p.id !== who.id)!;
      expect((await rpc('rch_action', { ...w(other), p_round: s.round, p_action: 'draw' })).ok).toBe(false);
      const action = me.hand.length > 0 && me.live_pts >= 15 + Math.random() * 15 ? 'stand' : 'draw';
      await rpc('rch_action', { ...w(who), p_round: s.round, p_action: action });
    }
    console.log(`partida ${game + 1}: ${rounds} rondas, reto ${seenReto}, escudo ${seenShield}`);
  }
});

test('partida real con 3 móviles hasta el final', async ({ browser }) => {
  test.setTimeout(400000);
  const host = await newPlayer(browser, 'Host', '🦊');
  const code = await createRoom(host);
  const others: P[] = [];
  for (const [n, e] of [
    ['Ana', '🐷'],
    ['Berto', '🐥'],
  ] as const) {
    const p = await newPlayer(browser, n, e, { width: 375, height: 667 });
    await joinRoom(p, code);
    others.push(p);
  }
  const all = [host, ...others];
  await host.page.getByRole('radio', { name: '150' }).click();
  await expect(others[0].page.getByTestId('target')).toHaveText('150 puntos');
  await setSettings(host, code, { target: 50 });
  await shot(others[0], '01-sala');
  await host.page.getByRole('button', { name: 'Empezar partida' }).click();
  await waitPhase(all, 'play');
  await shot(host, '02-mesa');
  let shots = 0;
  for (let step = 0; step < 400; step++) {
    const s = await stateOf(host, code);
    if (s.phase === 'final') break;
    if (s.phase === 'round_end') {
      if (shots < 1) {
        await expect(others[0].page.getByTestId('round-summary')).toBeVisible();
        await shot(others[0], '04-fin-ronda');
        shots++;
      }
      await host.page.getByRole('button', { name: 'Siguiente ronda' }).click();
      await expect.poll(async () => (await stateOf(host, code)).phase).toBe('play');
      continue;
    }
    const actorId = s.pending_reto ?? s.turn_id;
    const p = all.find((x) => x.id === actorId)!;
    if (s.pending_reto) {
      await p.page.getByRole('button', { name: /^🐥|^🐷|^🦊/ }).first().click();
    } else {
      await expect(p.page.getByTestId('your-turn')).toBeVisible();
      const me = s.players.find((x: any) => x.id === actorId);
      if (step === 2) await shot(p, '03-tu-turno');
      if (me.hand.length > 0 && me.live_pts >= 12) await p.page.getByRole('button', { name: '✋ Plantarme' }).click();
      else await p.page.getByRole('button', { name: '🃏 Robar' }).click();
    }
    await expect.poll(async () => (await stateOf(host, code)).version).toBeGreaterThan(s.version);
  }
  await waitPhase(all, 'final');
  await expect(others[1].page.getByTestId('winner')).toContainText('Gana');
  await shot(others[1], '05-final');
  // Jugar otra vez
  await host.page.getByRole('button', { name: 'Jugar otra vez' }).click();
  await waitPhase(all, 'lobby');
});
