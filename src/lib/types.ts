export type Phase = 'lobby' | 'play' | 'round_end' | 'final';
export type Status = 'wait' | 'in' | 'stand' | 'bust';

export interface Settings {
  target: number;
  sound: boolean;
  theme: 'neutral' | 'xmas';
}

export interface Player {
  id: string;
  name: string;
  emoji: string;
  status: Status;
  hand: string[];
  last_num: string | null;
  shield: boolean;
  doubled: boolean;
  round_pts: number;
  total: number;
  live_pts: number;
}

export interface LogEntry {
  p: string;
  a: 'draw' | 'stand' | 'reto';
  c?: string;
  r?: 'ok' | 'bust' | 'shield' | 'reto' | 'extra';
  by?: string;
  forced?: boolean;
  at: number;
}

export interface GameState {
  phase: Phase;
  version: number;
  code: string;
  round: number;
  is_host: boolean;
  me_id: string;
  host_id: string;
  settings: Settings;
  turn_id: string | null;
  pending_reto: string | null;
  deck_count: number;
  log: LogEntry[];
  players: Player[];
  host_pin?: string;
}

export interface Session {
  roomCode: string;
  playerId: string;
  secret: string;
}
