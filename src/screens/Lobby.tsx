import { api } from '../lib/api';
import type { Settings } from '../lib/types';
import { HostBar, HostButton, Logo, QrCode, useUi } from '../components/ui';
import { Card } from '../components/Card';
import { SPECIALS } from '../lib/cards';
import type { PhaseProps } from './Game';

const THEMES: [Settings['theme'], string][] = [
  ['neutral', 'Neutro'],
  ['xmas', '🎄 Navidad'],
];

export function Lobby({ state, session, run }: PhaseProps) {
  const { confirm } = useUi();
  const host = state.is_host;
  const s = state.settings;
  const kick = async (id: string, name: string) => {
    if (await confirm({ title: `¿Expulsar a ${name}?`, ok: 'Expulsar', danger: true })) run(() => api.kick(session, id));
  };
  const set = (patch: Partial<Settings>) => run(() => api.updateSettings(session, patch));

  return (
    <div className={`page ${host ? 'has-hostbar' : ''}`}>
      <Logo small />
      <div className="card room-card">
        <div className="room-code-wrap">
          <span className="label">Código de la sala</span>
          <b className="room-code" data-testid="room-code">
            {state.code}
          </b>
          {host && (
            <span className="muted small">
              PIN de anfitrión: <b data-testid="host-pin">{state.host_pin}</b>
            </span>
          )}
        </div>
        <QrCode code={state.code} className="qr" />
      </div>

      <div className="card">
        <span className="label">Jugadores ({state.players.length})</span>
        <ul className="player-list" data-testid="player-list">
          {state.players.map((p) => (
            <li key={p.id} className={p.id === state.me_id ? 'is-me' : ''}>
              <span className="pl-emoji">{p.emoji}</span>
              <span className="pl-name">
                {p.name}
                {p.id === state.host_id && <span className="tag">anfitrión</span>}
                {p.id === state.me_id && <span className="tag tag-soft">tú</span>}
              </span>
              {host && p.id !== state.host_id && (
                <button className="kick" aria-label={`Expulsar a ${p.name}`} onClick={() => kick(p.id, p.name)}>
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="card" data-testid="settings">
        <div className="row-between">
          <span className="text">Gana quien llegue a</span>
          {host ? (
            <div className="seg" role="radiogroup" aria-label="Meta">
              {[100, 150, 200].map((t) => (
                <button
                  key={t}
                  role="radio"
                  aria-checked={s.target === t}
                  className={`seg-btn ${s.target === t ? 'is-on' : ''}`}
                  onClick={() => s.target !== t && set({ target: t })}
                >
                  {t}
                </button>
              ))}
            </div>
          ) : (
            <b data-testid="target">{s.target} puntos</b>
          )}
        </div>
        {host && (
          <>
            <button role="switch" aria-checked={s.sound} className="toggle-row" onClick={() => set({ sound: !s.sound })}>
              <span className="toggle-text">
                <span className="text">Sonido y vibración</span>
              </span>
              <span className={`switch ${s.sound ? 'is-on' : ''}`} aria-hidden="true">
                <span />
              </span>
            </button>
            <div className="row-between">
              <span className="text">Tema</span>
              <div className="seg" role="radiogroup" aria-label="Tema">
                {THEMES.map(([v, l]) => (
                  <button
                    key={v}
                    role="radio"
                    aria-checked={s.theme === v}
                    className={`seg-btn ${s.theme === v ? 'is-on' : ''}`}
                    onClick={() => s.theme !== v && set({ theme: v })}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      <details className="card" open>
        <summary>Cómo se juega</summary>
        <ol className="rules">
          <li>
            Por turnos: <b>roba</b> una carta o <b>plántate</b> con lo que llevas.
          </li>
          <li>
            Cada número que robes tiene que ser <b>mayor que tu último número</b> o <b>del mismo color</b>. Si no,
            <b> ¡revientas!</b> y esta ronda sumas 0.
          </li>
          <li>Cuando todos se han plantado o han reventado, se suman los puntos. Gana quien llegue a la meta.</li>
        </ol>
        <div className="example">
          <Card c="r3" size="sm" /> <Card c="a7" size="sm" /> <Card c="a2" size="sm" /> ✅{' '}
          <span className="small muted">(el 2 es azul como el 7)</span>
        </div>
        <div className="example">
          <Card c="r3" size="sm" /> <Card c="a7" size="sm" /> <Card c="v5" size="sm" bad /> 💥{' '}
          <span className="small muted">(el 5 no es mayor que 7 ni azul)</span>
        </div>
        <ul className="small specials-list">
          {Object.entries(SPECIALS).map(([k, sp]) => (
            <li key={k}>
              <Card c={k} size="sm" /> <b>{sp.name}</b>: {sp.desc}
            </li>
          ))}
          <li>
            🌈 <b>Arcoíris</b>: +10 si te plantas con los 4 colores
          </li>
        </ul>
      </details>

      {!host && <p className="center muted waiting-dots">Esperando a que el anfitrión empiece</p>}
      {host && (
        <HostBar pin={state.host_pin}>
          <HostButton onClick={() => run(() => api.start(session))}>Empezar partida</HostButton>
        </HostBar>
      )}
    </div>
  );
}
