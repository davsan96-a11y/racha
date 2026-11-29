-- ¡Racha! · juego de cartas de arriesgar o plantarse (diseño original)
--
-- Baraja (54): números 1–10 en 4 colores (r rojo, a azul, v verde, m morado) + 3 🛡️ Escudo (E),
-- 3 ✖️2 Doble (D), 4 🎯 Reto (R), 4 🃏 Comodín (C).
-- En tu turno: robar o plantarte. Una carta de número tiene que ser MAYOR que tu último número o DEL
-- MISMO COLOR; si no, revientas (0 puntos esta ronda) salvo que tengas Escudo. El Comodín vale 0 y deja
-- libre la siguiente carta. Doble: tus puntos de la ronda ×2. Reto: eliges a un jugador que siga en
-- juego y roba una carta ya. Arcoíris: +10 si te plantas con los 4 colores. Gana quien llegue a la meta.
-- La baraja nunca sale del servidor. Todo con prefijo rch_.

create table rch_rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[A-HJ-NPR-Z]{4}$'),
  host_player_id uuid,
  host_pin text not null check (host_pin ~ '^[0-9]{4}$'),
  pin_fails int not null default 0,
  pin_locked_until timestamptz,
  settings jsonb not null default '{"target":150,"sound":true,"theme":"neutral"}'::jsonb,
  phase text not null default 'lobby' check (phase in ('lobby', 'play', 'round_end', 'final')),
  round int not null default 0,
  turn_order uuid[] not null default '{}',
  turn_idx int not null default 0,
  deck jsonb not null default '[]'::jsonb,
  pending_reto uuid,
  log jsonb not null default '[]'::jsonb,
  version bigint not null default 0,
  created_at timestamptz default now()
);

create table rch_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rch_rooms(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 16),
  emoji text not null check (char_length(emoji) between 1 and 16),
  secret uuid not null default gen_random_uuid(),
  joined_at timestamptz default clock_timestamp(),
  status text not null default 'wait' check (status in ('wait', 'in', 'stand', 'bust')),
  hand jsonb not null default '[]'::jsonb,
  last_num text,
  shield boolean not null default false,
  doubled boolean not null default false,
  round_pts int not null default 0,
  total int not null default 0
);
create unique index rch_players_room_name_uq on rch_players (room_id, lower(name));
create index rch_players_room_idx on rch_players (room_id);

create table rch_room_signal (code text primary key, version bigint not null default 0);

alter table rch_rooms enable row level security;
alter table rch_players enable row level security;
alter table rch_room_signal enable row level security;
revoke all on rch_rooms, rch_players, rch_room_signal from anon, authenticated;
grant select on rch_room_signal to anon, authenticated;
create policy rch_room_signal_read on rch_room_signal for select to anon, authenticated using (true);
alter publication supabase_realtime add table rch_room_signal;

create or replace function rch__sync_signal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    delete from rch_room_signal where code = old.code;
    return old;
  end if;
  insert into rch_room_signal (code, version) values (new.code, new.version)
  on conflict (code) do update set version = excluded.version;
  begin
    perform realtime.send(jsonb_build_object('v', new.version), 'bump', 'rch:' || new.code, false);
  exception when others then null;
  end;
  return new;
end $$;

create trigger rch_rooms_signal after insert or update of version or delete on rch_rooms
for each row execute function rch__sync_signal();

-- ───────────── Helpers ─────────────

create or replace function rch__deck() returns jsonb
language sql volatile set search_path = public as $$
  select jsonb_agg(c order by random()) from (
    select col || v as c from unnest(array['r','a','v','m']) col, generate_series(1, 10) v
    union all select 'E' from generate_series(1, 3)
    union all select 'D' from generate_series(1, 3)
    union all select 'R' from generate_series(1, 4)
    union all select 'C' from generate_series(1, 4)
  ) d;
$$;

create or replace function rch__settings(p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  s jsonb := '{"target":150,"sound":true,"theme":"neutral"}'::jsonb || coalesce(p, '{}'::jsonb);
  t int;
begin
  begin t := (s->>'target')::numeric::int; exception when others then t := 150; end;
  return jsonb_build_object(
    'target', case when t in (50, 100, 150, 200, 300) then t else 150 end,
    'sound', coalesce((s->>'sound')::boolean, true),
    'theme', case when s->>'theme' in ('neutral', 'xmas') then s->>'theme' else 'neutral' end
  );
end $$;

create or replace function rch__auth(p_code text, p_player_id uuid, p_secret uuid, p_need_host boolean, p_lock boolean)
returns rch_rooms
language plpgsql security definer set search_path = public as $$
declare r rch_rooms;
begin
  if p_lock then
    select * into r from rch_rooms where code = upper(trim(coalesce(p_code, ''))) for update;
  else
    select * into r from rch_rooms where code = upper(trim(coalesce(p_code, '')));
  end if;
  if not found then raise exception 'Esa sala no existe' using hint = 'rch_no_room'; end if;
  if not exists (select 1 from rch_players where id = p_player_id and room_id = r.id and secret = p_secret) then
    raise exception 'Ya no estás en esta sala' using hint = 'rch_auth';
  end if;
  if p_need_host and r.host_player_id is distinct from p_player_id then
    raise exception 'Solo el anfitrión puede hacer eso' using hint = 'rch_not_host';
  end if;
  return r;
end $$;

create or replace function rch__check_pin(p_room_id uuid, p_pin text) returns text
language plpgsql security definer set search_path = public as $$
declare r rch_rooms;
begin
  select * into r from rch_rooms where id = p_room_id for update;
  if r.pin_locked_until is not null and r.pin_locked_until > now() then
    return 'Demasiados intentos. Espera un minuto y vuelve a probar';
  end if;
  if r.host_pin = trim(coalesce(p_pin, '')) then
    if r.pin_fails > 0 then update rch_rooms set pin_fails = 0, pin_locked_until = null where id = r.id; end if;
    return null;
  end if;
  if r.pin_fails + 1 >= 5 then
    update rch_rooms set pin_fails = 0, pin_locked_until = now() + interval '1 minute' where id = r.id;
  else
    update rch_rooms set pin_fails = pin_fails + 1 where id = r.id;
  end if;
  return 'PIN incorrecto';
end $$;

create or replace function rch__new_player(p_room uuid, p_name text, p_emoji text) returns rch_players
language plpgsql security definer set search_path = public as $$
declare
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_emoji text := trim(coalesce(p_emoji, ''));
  pl rch_players;
begin
  if char_length(v_name) < 1 then raise exception 'Escribe tu nombre'; end if;
  if char_length(v_name) > 16 then raise exception 'El nombre es demasiado largo (máx. 16)'; end if;
  if char_length(v_emoji) < 1 or char_length(v_emoji) > 16 then raise exception 'Elige un icono'; end if;
  if exists (select 1 from rch_players where room_id = p_room and lower(name) = lower(v_name)) then
    raise exception 'Ese nombre ya está cogido';
  end if;
  insert into rch_players (room_id, name, emoji) values (p_room, v_name, v_emoji) returning * into pl;
  return pl;
exception when unique_violation then
  raise exception 'Ese nombre ya está cogido';
end $$;

-- Saca la carta de arriba (baraja nueva si se acaba)
create or replace function rch__pop(p_room uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  d jsonb;
  c text;
begin
  select deck into d from rch_rooms where id = p_room;
  if jsonb_array_length(d) = 0 then d := rch__deck(); end if;
  c := d->>0;
  update rch_rooms set deck = d - 0 where id = p_room;
  return c;
end $$;

create or replace function rch__log(p_room uuid, e jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  select jsonb_build_array(e || jsonb_build_object('at', (extract(epoch from clock_timestamp()) * 1000)::bigint)) || log
  into v from rch_rooms where id = p_room;
  update rch_rooms set log = (select coalesce(jsonb_agg(x order by i), '[]'::jsonb)
                              from jsonb_array_elements(v) with ordinality t(x, i) where i <= 12)
  where id = p_room;
end $$;

-- Aplica una carta robada por un jugador. Devuelve el resultado: ok, bust, shield, reto, extra
create or replace function rch__apply(p_room uuid, p_player uuid, c text, p_by_reto boolean) returns text
language plpgsql security definer set search_path = public as $$
declare
  pl rch_players;
  v_col text;
  v_val int;
  l_col text;
  l_val int;
  res text := 'ok';
begin
  select * into pl from rch_players where id = p_player for update;
  if c = 'E' then
    if pl.shield then res := 'extra'; else update rch_players set shield = true, hand = hand || to_jsonb(c) where id = pl.id; end if;
  elsif c = 'D' then
    if pl.doubled then res := 'extra'; else update rch_players set doubled = true, hand = hand || to_jsonb(c) where id = pl.id; end if;
  elsif c = 'C' then
    update rch_players set last_num = 'C', hand = hand || to_jsonb(c) where id = pl.id;
  elsif c = 'R' then
    if p_by_reto then res := 'extra'; else res := 'reto'; end if;
  else
    v_col := left(c, 1);
    v_val := substring(c from 2)::int;
    if pl.last_num is not null and pl.last_num <> 'C' then
      l_col := left(pl.last_num, 1);
      l_val := substring(pl.last_num from 2)::int;
      if v_val <= l_val and v_col <> l_col then
        if pl.shield then
          -- El escudo se gasta (sale de la mano) y la carta mala se descarta
          update rch_players set shield = false,
            hand = hand - (select (min(i) - 1)::int from jsonb_array_elements(pl.hand) with ordinality t(x, i)
                           where x = '"E"'::jsonb)
          where id = pl.id;
          return 'shield';
        end if;
        update rch_players set status = 'bust', round_pts = 0, hand = hand || to_jsonb(c) where id = pl.id;
        return 'bust';
      end if;
    end if;
    update rch_players set last_num = c, hand = hand || to_jsonb(c) where id = pl.id;
  end if;
  return res;
end $$;

-- Puntos de la mano: suma de números ×2 si Doble, +10 si tiene los 4 colores
create or replace function rch__hand_pts(pl rch_players) returns int
language sql stable security definer set search_path = public as $$
  select (coalesce(sum(substring(x from 2)::int), 0) * case when pl.doubled then 2 else 1 end
          + case when count(distinct left(x, 1)) = 4 then 10 else 0 end)::int
  from jsonb_array_elements_text(pl.hand) x
  where x ~ '^[ravm][0-9]+$';
$$;

create or replace function rch__new_round(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r rch_rooms;
  v_order uuid[];
  n int;
begin
  select * into r from rch_rooms where id = p_room;
  update rch_players set status = 'in', hand = '[]'::jsonb, last_num = null, shield = false, doubled = false, round_pts = 0
  where room_id = p_room;
  select array_agg(id order by joined_at, id) into v_order from rch_players where room_id = p_room;
  n := array_length(v_order, 1);
  update rch_rooms set phase = 'play', round = r.round + 1, turn_order = v_order,
    turn_idx = (r.round) % n, deck = rch__deck(), pending_reto = null, version = version + 1
  where id = p_room;
end $$;

-- Pasa el turno al siguiente que siga en juego; si no queda nadie, cierra la ronda
create or replace function rch__advance(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r rch_rooms;
  n int;
  k int;
  idx int;
  pl rch_players;
begin
  select * into r from rch_rooms where id = p_room;
  n := array_length(r.turn_order, 1);
  for k in 1..n loop
    idx := (r.turn_idx + k) % n;
    select * into pl from rch_players where id = r.turn_order[idx + 1];
    if found and pl.status = 'in' then
      update rch_rooms set turn_idx = idx, version = version + 1 where id = p_room;
      return;
    end if;
  end loop;
  -- Fin de ronda
  for pl in select * from rch_players where room_id = p_room and status in ('stand', 'in') loop
    update rch_players set round_pts = rch__hand_pts(pl), total = total + rch__hand_pts(pl) where id = pl.id;
  end loop;
  update rch_rooms set phase = case when exists (select 1 from rch_players where room_id = p_room
                                                  and total >= (r.settings->>'target')::int)
                                    then 'final' else 'round_end' end,
    version = version + 1
  where id = p_room;
end $$;

create or replace function rch__player_json(pl rch_players) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', pl.id, 'name', pl.name, 'emoji', pl.emoji, 'status', pl.status, 'hand', pl.hand,
    'last_num', pl.last_num, 'shield', pl.shield, 'doubled', pl.doubled, 'round_pts', pl.round_pts,
    'total', pl.total, 'live_pts', case when pl.status = 'bust' then 0 else rch__hand_pts(pl) end);
$$;

-- ───────────── RPC públicas ─────────────

create or replace function rch_create_room(p_name text, p_emoji text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_letters constant text := 'ABCDEFGHJKLMNPRSTUVWXYZ';
  v_code text;
  v_pin text := lpad(floor(random() * 10000)::int::text, 4, '0');
  r rch_rooms;
  pl rch_players;
begin
  for attempt in 1..50 loop
    v_code := '';
    for i in 1..4 loop
      v_code := v_code || substr(v_letters, 1 + floor(random() * length(v_letters))::int, 1);
    end loop;
    exit when not exists (select 1 from rch_rooms where code = v_code);
    v_code := null;
  end loop;
  if v_code is null then raise exception 'No se pudo crear la sala, inténtalo otra vez'; end if;
  insert into rch_rooms (code, host_pin) values (v_code, v_pin) returning * into r;
  pl := rch__new_player(r.id, p_name, p_emoji);
  update rch_rooms set host_player_id = pl.id, version = version + 1 where id = r.id;
  return jsonb_build_object('code', v_code, 'player_id', pl.id, 'secret', pl.secret, 'host_pin', v_pin);
end $$;

create or replace function rch_join_room(p_code text, p_name text, p_emoji text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rch_rooms; pl rch_players;
begin
  select * into r from rch_rooms where code = upper(trim(coalesce(p_code, ''))) for update;
  if not found then raise exception 'Esa sala no existe' using hint = 'rch_no_room'; end if;
  if (select count(*) from rch_players where room_id = r.id) >= 12 then raise exception 'La sala está llena (máx. 12)'; end if;
  pl := rch__new_player(r.id, p_name, p_emoji);
  update rch_rooms set version = version + 1 where id = r.id;
  return jsonb_build_object('code', r.code, 'player_id', pl.id, 'secret', pl.secret);
end $$;

create or replace function rch_reclaim_host(p_code text, p_pin text, p_player_id uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rch_rooms; v_err text;
begin
  r := rch__auth(p_code, p_player_id, p_secret, false, true);
  v_err := rch__check_pin(r.id, p_pin);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  update rch_rooms set host_player_id = p_player_id, version = version + 1 where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function rch_recover_host(p_code text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rch_rooms; pl rch_players; v_err text;
begin
  select * into r from rch_rooms where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Esa sala no existe' using hint = 'rch_no_room'; end if;
  v_err := rch__check_pin(r.id, p_pin);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  select * into pl from rch_players where id = r.host_player_id;
  if not found then return jsonb_build_object('error', 'El anfitrión ya no está en la sala'); end if;
  return jsonb_build_object('code', r.code, 'player_id', pl.id, 'secret', pl.secret);
end $$;

create or replace function rch_recover_player(p_code text, p_pin text, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rch_rooms; pl rch_players; v_err text;
begin
  select * into r from rch_rooms where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Esa sala no existe' using hint = 'rch_no_room'; end if;
  v_err := rch__check_pin(r.id, p_pin);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  select * into pl from rch_players
  where room_id = r.id and lower(name) = lower(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'));
  if not found then return jsonb_build_object('error', 'No hay nadie con ese nombre en la sala'); end if;
  return jsonb_build_object('code', r.code, 'player_id', pl.id, 'secret', pl.secret);
end $$;

create or replace function rch_get_state(p_code text, p_player_id uuid, p_secret uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r rch_rooms; res jsonb;
begin
  r := rch__auth(p_code, p_player_id, p_secret, false, false);
  res := jsonb_build_object(
    'phase', r.phase, 'version', r.version, 'code', r.code, 'round', r.round,
    'is_host', r.host_player_id = p_player_id, 'me_id', p_player_id, 'host_id', r.host_player_id,
    'settings', r.settings,
    'turn_id', case when r.phase = 'play' then r.turn_order[r.turn_idx + 1] end,
    'pending_reto', r.pending_reto,
    'deck_count', jsonb_array_length(r.deck),
    'log', r.log,
    'players', coalesce((select jsonb_agg(rch__player_json(p) order by
                           coalesce(array_position(r.turn_order, p.id), 1000), p.joined_at)
                         from rch_players p where p.room_id = r.id), '[]'::jsonb)
  );
  if r.host_player_id = p_player_id then res := res || jsonb_build_object('host_pin', r.host_pin); end if;
  return res;
end $$;

create or replace function rch_update_settings(p_code text, p_player_id uuid, p_secret uuid, p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rch_rooms;
begin
  r := rch__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase <> 'lobby' then raise exception 'Solo se puede cambiar en la sala de espera'; end if;
  update rch_rooms set settings = rch__settings(r.settings || coalesce(p_settings, '{}'::jsonb)), version = version + 1
  where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function rch_start(p_code text, p_player_id uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rch_rooms;
begin
  r := rch__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase <> 'lobby' then return jsonb_build_object('ok', true); end if;
  if (select count(*) from rch_players where room_id = r.id) < 2 then raise exception 'Hacen falta al menos 2 jugadores'; end if;
  update rch_players set total = 0 where room_id = r.id;
  update rch_rooms set round = 0, log = '[]'::jsonb where id = r.id;
  perform rch__new_round(r.id);
  return jsonb_build_object('ok', true);
end $$;

-- Robar o plantarse. p_round/p_turn: guarda contra dobles toques
create or replace function rch_action(p_code text, p_player_id uuid, p_secret uuid, p_round int, p_action text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r rch_rooms;
  pl rch_players;
  c text;
  res text;
begin
  r := rch__auth(p_code, p_player_id, p_secret, false, true);
  if r.phase <> 'play' or r.round <> p_round or r.turn_order[r.turn_idx + 1] <> p_player_id or r.pending_reto is not null then
    return jsonb_build_object('ok', false, 'stale', true);
  end if;
  select * into pl from rch_players where id = p_player_id;
  if pl.status <> 'in' then return jsonb_build_object('ok', false, 'stale', true); end if;
  if p_action = 'stand' then
    update rch_players set status = 'stand' where id = p_player_id;
    perform rch__log(r.id, jsonb_build_object('p', p_player_id, 'a', 'stand'));
    perform rch__advance(r.id);
    return jsonb_build_object('ok', true);
  end if;
  if p_action <> 'draw' then raise exception 'Acción no válida'; end if;
  c := rch__pop(r.id);
  res := rch__apply(r.id, p_player_id, c, false);
  perform rch__log(r.id, jsonb_build_object('p', p_player_id, 'a', 'draw', 'c', c, 'r', res));
  if res = 'reto' then
    update rch_rooms set pending_reto = p_player_id, version = version + 1 where id = r.id;
  else
    perform rch__advance(r.id);
  end if;
  return jsonb_build_object('ok', true, 'card', c, 'result', res);
end $$;

-- Reto: quien lo sacó elige a alguien que siga en juego, que roba una carta ya
create or replace function rch_reto(p_code text, p_player_id uuid, p_secret uuid, p_round int, p_target uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r rch_rooms;
  c text;
  res text;
begin
  r := rch__auth(p_code, p_player_id, p_secret, false, true);
  if r.phase <> 'play' or r.round <> p_round or r.pending_reto is distinct from p_player_id then
    return jsonb_build_object('ok', false, 'stale', true);
  end if;
  if not exists (select 1 from rch_players where id = p_target and room_id = r.id and status = 'in') then
    raise exception 'Ese jugador ya no está en juego';
  end if;
  c := rch__pop(r.id);
  res := rch__apply(r.id, p_target, c, true);
  perform rch__log(r.id, jsonb_build_object('p', p_target, 'a', 'reto', 'by', p_player_id, 'c', c, 'r', res));
  update rch_rooms set pending_reto = null where id = r.id;
  perform rch__advance(r.id);
  return jsonb_build_object('ok', true, 'card', c, 'result', res);
end $$;

-- El anfitrión planta a alguien que no responde (o resuelve su reto al azar)
create or replace function rch_force_stand(p_code text, p_player_id uuid, p_secret uuid, p_round int, p_target uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rch_rooms;
begin
  r := rch__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase <> 'play' or r.round <> p_round then return jsonb_build_object('ok', false, 'stale', true); end if;
  update rch_players set status = 'stand' where id = p_target and room_id = r.id and status = 'in';
  perform rch__log(r.id, jsonb_build_object('p', p_target, 'a', 'stand', 'forced', true));
  if r.pending_reto = p_target then update rch_rooms set pending_reto = null where id = r.id; end if;
  if r.turn_order[r.turn_idx + 1] = p_target or r.pending_reto = p_target then
    perform rch__advance(r.id);
  else
    update rch_rooms set version = version + 1 where id = r.id;
    if not exists (select 1 from rch_players where room_id = r.id and status = 'in') then perform rch__advance(r.id); end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function rch_next_round(p_code text, p_player_id uuid, p_secret uuid, p_round int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rch_rooms;
begin
  r := rch__auth(p_code, p_player_id, p_secret, true, true);
  if r.phase <> 'round_end' or r.round <> p_round then return jsonb_build_object('ok', true); end if;
  perform rch__new_round(r.id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function rch_restart(p_code text, p_player_id uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rch_rooms;
begin
  r := rch__auth(p_code, p_player_id, p_secret, true, true);
  update rch_players set status = 'wait', hand = '[]'::jsonb, last_num = null, shield = false, doubled = false,
    round_pts = 0, total = 0 where room_id = r.id;
  update rch_rooms set phase = 'lobby', round = 0, deck = '[]'::jsonb, pending_reto = null, log = '[]'::jsonb,
    turn_order = '{}', turn_idx = 0, version = version + 1 where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function rch_kick_player(p_code text, p_player_id uuid, p_secret uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rch_rooms;
begin
  r := rch__auth(p_code, p_player_id, p_secret, true, true);
  if p_target = p_player_id then raise exception 'No te puedes expulsar a ti mismo'; end if;
  if r.phase <> 'lobby' then raise exception 'Solo se puede expulsar en la sala de espera'; end if;
  delete from rch_players where id = p_target and room_id = r.id;
  update rch_rooms set version = version + 1 where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function rch_now() returns bigint
language sql volatile set search_path = public as $$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'rch\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if left(f.proname, 5) <> 'rch__' then execute format('grant execute on function %s to anon', f.sig); end if;
  end loop;
end $$;
