import { api } from '../lib/api';
import { ExitLink, HostBar, HostButton, Logo } from '../components/ui';
import type { PhaseProps } from './Game';

export function Final({ state, session, run }: PhaseProps) {
  const ranked = [...state.players].sort((a, b) => b.total - a.total);
  const rank = (t: number) => 1 + ranked.filter((p) => p.total > t).length;
  const podium = ranked.slice(0, 3);
  const order = [podium[1], podium[0], podium[2]];
  const places = ['p2', 'p1', 'p3'];
  return (
    <div className={`page ${state.is_host ? 'has-hostbar' : ''}`}>
      <Logo small />
      <h1 className="title center" data-testid="winner">
        🏆 ¡Gana {ranked[0]?.emoji} {ranked[0]?.name}!
      </h1>
      <p className="center muted">
        Meta de {state.settings.target} puntos · {state.round} rondas
      </p>
      <div className="podium" data-testid="final-podium">
        {order.map((p, i) =>
          p ? (
            <div key={p.id} className={`podium-col ${places[i]} ${p.id === state.me_id ? 'is-me' : ''}`}>
              <span className="podium-emoji">{p.emoji}</span>
              <b className="podium-name">{p.name}</b>
              <span className="small muted">{p.total} pts</span>
              <div className="podium-block">{rank(p.total)}</div>
            </div>
          ) : (
            <div key={i} className="podium-col" />
          ),
        )}
      </div>
      <div className="card rank-list" data-testid="standings">
        {ranked.map((p) => (
          <div key={p.id} className={`rank-row std-row ${p.id === state.me_id ? 'is-me' : ''}`}>
            <span className="rank-pos">{rank(p.total)}º</span>
            <span className="rank-emoji">{p.emoji}</span>
            <span className="rank-name">{p.name}</span>
            <span className="rank-pts">{p.total}</span>
          </div>
        ))}
      </div>
      <div className="footer-links">
        <ExitLink />
      </div>
      {state.is_host ? (
        <HostBar pin={state.host_pin}>
          <HostButton onClick={() => run(() => api.restart(session))}>Jugar otra vez</HostButton>
        </HostBar>
      ) : (
        <p className="center muted">El anfitrión puede empezar otra partida.</p>
      )}
    </div>
  );
}
