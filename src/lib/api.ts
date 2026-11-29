import { createClient } from '@supabase/supabase-js';
import type { GameState, Session, Settings } from './types';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

(window as unknown as { __rch: unknown }).__rch = { url, key };

export const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { params: { eventsPerSecond: 10 } },
});

export class ApiError extends Error {
  kind: 'auth' | 'no_room' | 'network' | 'game';
  constructor(message: string, kind: ApiError['kind']) {
    super(message);
    this.kind = kind;
  }
}

function timeout(ms: number): AbortSignal {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

const NET_MSG = 'Sin conexión. Vuelve a intentarlo en un momento.';
const NO_RETRY = new Set(['rch_create_room', 'rch_join_room']);

async function rpc<T>(fn: string, args: Record<string, unknown>, ms = 12000): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rpcOnce<T>(fn, args, ms);
    } catch (e) {
      if (!(e instanceof ApiError) || e.kind !== 'network' || attempt >= 1 || NO_RETRY.has(fn)) throw e;
      await new Promise((r) => setTimeout(r, 800));
    }
  }
}

async function rpcOnce<T>(fn: string, args: Record<string, unknown>, ms: number): Promise<T> {
  let res;
  try {
    res = await supabase.rpc(fn, args).abortSignal(timeout(ms));
  } catch {
    throw new ApiError(NET_MSG, 'network');
  }
  const { data, error } = res;
  if (error) {
    const hint = (error as { hint?: string }).hint;
    if (hint === 'rch_auth') throw new ApiError(error.message, 'auth');
    if (hint === 'rch_no_room') throw new ApiError(error.message, 'no_room');
    if (!error.code || /fetch|network|Failed|abort/i.test(error.message)) throw new ApiError(NET_MSG, 'network');
    throw new ApiError(error.message, 'game');
  }
  return data as T;
}

async function pinRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const data = await rpc<T & { error?: string }>(fn, args);
  if (data && typeof data === 'object' && 'error' in data && data.error) throw new ApiError(data.error, 'game');
  return data;
}

const who = (s: Session) => ({ p_code: s.roomCode, p_player_id: s.playerId, p_secret: s.secret });
type Ids = { code: string; player_id: string; secret: string };

export const api = {
  createRoom: (name: string, emoji: string) =>
    rpc<Ids & { host_pin: string }>('rch_create_room', { p_name: name, p_emoji: emoji }),
  joinRoom: (code: string, name: string, emoji: string) =>
    rpc<Ids>('rch_join_room', { p_code: code, p_name: name, p_emoji: emoji }),
  recoverHost: (code: string, pin: string) => pinRpc<Ids>('rch_recover_host', { p_code: code, p_pin: pin }),
  recoverPlayer: (code: string, pin: string, name: string) =>
    pinRpc<Ids>('rch_recover_player', { p_code: code, p_pin: pin, p_name: name }),
  reclaimHost: (s: Session, pin: string) =>
    pinRpc('rch_reclaim_host', { p_code: s.roomCode, p_pin: pin, p_player_id: s.playerId, p_secret: s.secret }),
  getState: (s: Session) => rpc<GameState>('rch_get_state', who(s), 8000),
  now: () => rpc<number>('rch_now', {}, 4000),
  updateSettings: (s: Session, settings: Partial<Settings>) =>
    rpc('rch_update_settings', { ...who(s), p_settings: settings }),
  start: (s: Session) => rpc('rch_start', who(s)),
  action: (s: Session, round: number, action: 'draw' | 'stand') =>
    rpc<{ ok: boolean; card?: string; result?: string; stale?: boolean }>('rch_action', { ...who(s), p_round: round, p_action: action }),
  reto: (s: Session, round: number, target: string) =>
    rpc<{ ok: boolean; card?: string; result?: string }>('rch_reto', { ...who(s), p_round: round, p_target: target }),
  forceStand: (s: Session, round: number, target: string) =>
    rpc('rch_force_stand', { ...who(s), p_round: round, p_target: target }),
  nextRound: (s: Session, round: number) => rpc('rch_next_round', { ...who(s), p_round: round }),
  restart: (s: Session) => rpc('rch_restart', who(s)),
  kick: (s: Session, target: string) => rpc('rch_kick_player', { ...who(s), p_target: target }),
};

export async function fetchSignalVersion(code: string): Promise<number | null> {
  const { data, error } = await supabase
    .from('rch_room_signal')
    .select('version')
    .eq('code', code)
    .retry(false)
    .abortSignal(timeout(4000))
    .maybeSingle();
  if (error) throw new ApiError(NET_MSG, 'network');
  return data ? Number(data.version) : null;
}
