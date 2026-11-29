import { navigate } from '../lib/router';
import type { Session } from '../lib/types';
import { Logo, useUi } from '../components/ui';
import { Card } from '../components/Card';

export function Home({ session, onForget }: { session: Session | null; onForget: () => void }) {
  const { confirm } = useUi();
  const forget = async () => {
    if (
      await confirm({
        title: '¿Olvidar esta partida?',
        body: `Este móvil dejará de entrar automáticamente en la sala ${session?.roomCode}.`,
        ok: 'Olvidar',
        danger: true,
      })
    )
      onForget();
  };
  return (
    <div className="page home">
      <div className="home-hero">
        <Logo />
        <p className="home-tag">¿Robas otra… o te plantas?</p>
        <div className="hand hero-hand" aria-hidden="true">
          <Card c="r2" /> <Card c="a5" /> <Card c="a3" /> <Card c="m8" /> <Card c="C" />
        </div>
      </div>
      <div className="stack">
        <button className="btn btn-primary" onClick={() => navigate('unirse')}>
          Unirme a una sala
        </button>
        <button className="btn btn-outline" onClick={() => navigate('crear')}>
          Crear sala
        </button>
        {session && (
          <button className="btn btn-soft" onClick={() => navigate(`sala/${session.roomCode}`)}>
            Volver a mi partida · sala {session.roomCode}
          </button>
        )}
        {session && (
          <button className="link muted-link" onClick={forget}>
            Olvidar esta partida
          </button>
        )}
      </div>
      <p className="muted small center home-foot">Juego de cartas. Recomendado a partir de 3 jugadores (se puede con 2). Sin registros.</p>
    </div>
  );
}
