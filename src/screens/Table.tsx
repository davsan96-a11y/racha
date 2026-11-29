import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { COLORS, SPECIALS, bustRisk, numVal } from '../lib/cards';
import { beep, unlockAudio, vibrate } from '../lib/sound';
import type { GameState, LogEntry, Player } from '../lib/types';
import { HostBar, HostButton, useUi } from '../components/ui';
import { Card } from '../components/Card';
import type { PhaseProps } from './Game';

const statusLabel: Record<string, string> = { in: 'en juego', stand: '✋ plantado', bust: '💥 reventó', wait: 'espera' };

/** Mesa: la mano de cada uno, de quién es el turno y, si es el mío, robar o plantarme */
export function Table({ state, session, run }: PhaseProps) {
  const { confirm } = useUi();
  const me = state.players.find((p) => p.id === state.me_id);
  const myTurn = state.phase === 'play' && state.turn_id === state.me_id && !state.pending_reto;
  const myReto = state.pending_reto === state.me_id;
  const turnP = state.players.find((p) => p.id === (state.pending_reto ?? state.turn_id));
  const [busy, setBusy] = useState(false);
  const last = state.log[0];
  useFeedback(state, last);

  const act = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    unlockAudio();
    setBusy(true);
    await run(fn);
    setBusy(false);
  };

  const risk = me && me.status === 'in' ? bustRisk(me, state.players) : 0;

  if (state.phase === 'round_end') return <RoundEnd state={state} session={session} run={run} refresh={async () => {}} />;

  return (
    <div className={`page table-page ${state.is_host ? 'has-hostbar-sm' : ''}`}>
      <p className="round-label">
        Ronda {state.round} · meta {state.settings.target} puntos
      </p>

      <LastEvent state={state} e={last} />

      <div className="seats" data-testid="seats">
        {state.players.map((p) => (
          <Seat key={p.id} p={p} state={state} active={p.id === turnP?.id} />
        ))}
      </div>

      {me && me.status === 'in' && (
        <div className="my-zone" data-testid="my-zone">
          {myReto ? (
            <>
              <p className="center">
                🎯 <b>¡Reto!</b> Elige a quien tenga que robar una carta ahora:
              </p>
              <div className="choice-grid">
                {state.players
                  .filter((p) => p.status === 'in')
                  .map((p) => (
                    <button
                      key={p.id}
                      className="btn btn-soft"
                      disabled={busy}
                      onClick={() => act(() => api.reto(session, state.round, p.id))}
                    >
                      {p.emoji} {p.id === me.id ? 'Yo' : p.name}
                    </button>
                  ))}
              </div>
            </>
          ) : myTurn ? (
            <>
              <p className="center turn-msg" data-testid="your-turn">
                ¡Tu turno! Llevas <b>{me.live_pts}</b> puntos
              </p>
              <p className="center muted small" data-testid="risk">
                {me.last_num && me.last_num !== 'C'
                  ? `Necesitas más de ${numVal(me.last_num)} o ${COLORS[me.last_num[0]].name}. Riesgo de reventar: ${Math.round(risk * 100)} %${me.shield ? ' (tienes escudo 🛡️)' : ''}`
                  : 'Robes lo que robes, esta carta no te hace reventar.'}
              </p>
              <div className="action-grid">
                <button className="btn btn-primary btn-big" disabled={busy} onClick={() => act(() => api.action(session, state.round, 'draw'))}>
                  🃏 Robar
                </button>
                <button
                  className="btn btn-ghost btn-big"
                  disabled={busy || me.hand.length === 0}
                  onClick={() => act(() => api.action(session, state.round, 'stand'))}
                >
                  ✋ Plantarme
                </button>
              </div>
            </>
          ) : (
            <p className="center muted waiting-dots" data-testid="wait-turn">
              Turno de {turnP?.emoji} {turnP?.name}
            </p>
          )}
        </div>
      )}
      {me && me.status !== 'in' && (
        <p className="center muted" data-testid="my-status">
          {me.status === 'bust'
            ? '💥 Has reventado esta ronda. Mira cómo arriesgan los demás…'
            : me.status === 'stand'
              ? `✋ Te has plantado con ${me.live_pts} puntos.`
              : 'Juegas desde la ronda siguiente.'}
        </p>
      )}

      <details className="card rules-mini">
        <summary>Reglas</summary>
        <p className="small">
          Cada número tiene que ser <b>mayor que tu último número</b> o <b>del mismo color</b>. Si no, revientas y pierdes
          los puntos de la ronda. Plántate a tiempo.
        </p>
        <ul className="small specials-list">
          {Object.entries(SPECIALS).map(([k, s]) => (
            <li key={k}>
              <Card c={k} size="sm" /> <b>{s.name}</b>: {s.desc}
            </li>
          ))}
          <li>🌈 <b>Arcoíris</b>: +10 si te plantas con los 4 colores</li>
        </ul>
      </details>

      {state.is_host && turnP && turnP.id !== state.me_id && (
        <HostBar pin={state.host_pin}>
          <button
            className="btn btn-ghost btn-thin"
            onClick={async () => {
              if (await confirm({ title: `¿Plantar a ${turnP.name}?`, body: 'Por si no responde. Se queda con los puntos que lleva.', ok: 'Plantar' }))
                run(() => api.forceStand(session, state.round, turnP.id));
            }}
          >
            ✋ Plantar a {turnP.name} (no responde)
          </button>
        </HostBar>
      )}
    </div>
  );
}

function Seat({ p, state, active }: { p: Player; state: GameState; active: boolean }) {
  const me = p.id === state.me_id;
  return (
    <div className={`seat seat-${p.status} ${active ? 'is-turn' : ''} ${me ? 'is-me' : ''}`} data-testid={`seat-${p.name}`}>
      <div className="seat-head">
        <span>
          {p.emoji} <b>{p.name}</b>
          {me && <span className="tag tag-soft">tú</span>}
        </span>
        <span className="seat-pts">
          {p.status === 'bust' ? '0' : p.live_pts} <span className="muted small">/ {p.total}</span>
        </span>
      </div>
      <div className="hand">
        {p.hand.length === 0 && <span className="muted small">{statusLabel[p.status]}</span>}
        {p.hand.map((c, i) => (
          <Card key={i} c={c} size="sm" bad={p.status === 'bust' && i === p.hand.length - 1} />
        ))}
      </div>
      {p.hand.length > 0 && <span className="seat-status small muted">{statusLabel[p.status]}{p.shield ? ' · 🛡️' : ''}{p.doubled ? ' · ×2' : ''}</span>}
    </div>
  );
}

function who(state: GameState, id?: string) {
  const p = state.players.find((x) => x.id === id);
  return p ? `${p.emoji} ${p.name}` : '';
}

/** Última jugada en grande */
function LastEvent({ state, e }: { state: GameState; e?: LogEntry }) {
  if (!e) return <p className="center muted last-ev">Empieza {who(state, state.turn_id ?? undefined)}</p>;
  const name = who(state, e.p);
  let text: string;
  if (e.a === 'stand') text = `${name} se planta${e.forced ? ' (por el anfitrión)' : ''}`;
  else if (e.r === 'bust') text = `${name} ¡revienta!`;
  else if (e.r === 'shield') text = `${name} se salva con el escudo 🛡️`;
  else if (e.r === 'reto') text = `${name} saca un Reto 🎯`;
  else if (e.r === 'extra') text = `${name} saca una carta que no le sirve`;
  else text = e.a === 'reto' ? `${name} roba por el reto de ${who(state, e.by)}` : `${name} roba`;
  return (
    <div className={`last-ev ${e.r === 'bust' ? 'is-bust' : ''}`} data-testid="last-event" key={e.at}>
      {e.c && <Card c={e.c} size="lg" fresh bad={e.r === 'bust'} />}
      <span>{text}</span>
    </div>
  );
}

/** Pitido/vibración al pasar algo, y aviso cuando te toca */
function useFeedback(state: GameState, last?: LogEntry) {
  const seen = useRef(last?.at ?? 0);
  const turn = useRef(state.turn_id);
  useEffect(() => {
    if (!last || last.at === seen.current) return;
    seen.current = last.at;
    if (!state.settings.sound) return;
    if (last.r === 'bust') {
      beep(140, 500, 0.4);
      if (last.p === state.me_id) vibrate(400);
    } else if (last.a === 'draw' || last.a === 'reto') beep(700, 80);
  }, [last, state.settings.sound, state.me_id]);
  useEffect(() => {
    if (state.turn_id === turn.current) return;
    turn.current = state.turn_id;
    if (state.turn_id === state.me_id && state.settings.sound) {
      beep(880, 120);
      vibrate(80);
    }
  }, [state.turn_id, state.me_id, state.settings.sound]);
}

function RoundEnd({ state, session, run }: PhaseProps) {
  const ranked = [...state.players].sort((a, b) => b.total - a.total);
  return (
    <div className={`page ${state.is_host ? 'has-hostbar' : ''}`}>
      <p className="round-label">Fin de la ronda {state.round}</p>
      <div className="card rank-list" data-testid="round-summary">
        {ranked.map((p) => (
          <div key={p.id} className={`rank-row re-row ${p.id === state.me_id ? 'is-me' : ''}`}>
            <span className="rank-emoji">{p.emoji}</span>
            <span className="rank-name">
              {p.name}
              <span className="hand mini">
                {p.hand.map((c, i) => (
                  <Card key={i} c={c} size="sm" bad={p.status === 'bust' && i === p.hand.length - 1} />
                ))}
              </span>
            </span>
            <span className={`rank-pts ${p.status === 'bust' ? 'neg' : ''}`}>
              {p.status === 'bust' ? '💥 0' : `+${p.round_pts}`}
            </span>
            <span className="rank-total">{p.total}</span>
          </div>
        ))}
      </div>
      <p className="center muted small">Meta: {state.settings.target} puntos</p>
      {state.is_host ? (
        <HostBar pin={state.host_pin}>
          <HostButton onClick={() => run(() => api.nextRound(session, state.round))}>Siguiente ronda</HostButton>
        </HostBar>
      ) : (
        <p className="center muted waiting-dots">Esperando al anfitrión</p>
      )}
    </div>
  );
}

