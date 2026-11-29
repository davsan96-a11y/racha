import { useCallback, useEffect } from 'react';
import { ApiError } from '../lib/api';
import { useGameState } from '../lib/useGameState';
import { useWakeLock } from '../lib/wakeLock';
import type { GameState, Session } from '../lib/types';
import { OfflineBanner, Snow, useUi } from '../components/ui';
import { Lobby } from './Lobby';
import { Table } from './Table';
import { Final } from './Final';

export interface PhaseProps {
  state: GameState;
  session: Session;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  refresh: () => Promise<void>;
}

export function Game({ session, onSessionLost }: { session: Session; onSessionLost: (msg: string) => void }) {
  const { toast } = useUi();
  const { state, offline, act, refresh } = useGameState(session, onSessionLost);
  useWakeLock(true);

  const theme = state?.settings.theme ?? 'neutral';
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    return () => {
      document.documentElement.dataset.theme = 'neutral';
    };
  }, [theme]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [state?.phase, state?.round]);

  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      try {
        await act(fn);
        return true;
      } catch (e) {
        if (e instanceof ApiError && (e.kind === 'auth' || e.kind === 'no_room')) onSessionLost(e.message);
        else toast(e instanceof ApiError ? e.message : 'Algo ha fallado, inténtalo otra vez');
        return false;
      }
    },
    [act, toast, onSessionLost],
  );

  if (!state) {
    return (
      <div className="page center-page">
        <OfflineBanner show={offline} />
        <div className="big-emoji spin">🃏</div>
        <p className="muted">Entrando en la sala…</p>
      </div>
    );
  }
  const props: PhaseProps = { state, session, run, refresh };
  return (
    <>
      <OfflineBanner show={offline} />
      {theme === 'xmas' && <Snow />}
      <div data-phase={state.phase} className="phase-wrap">
        {state.phase === 'lobby' ? <Lobby {...props} /> : state.phase === 'final' ? <Final {...props} /> : <Table {...props} />}
      </div>
    </>
  );
}
