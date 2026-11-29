-- Sin límite de jugadores
create or replace function rch_join_room(p_code text, p_name text, p_emoji text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r rch_rooms; pl rch_players;
begin
  select * into r from rch_rooms where code = upper(trim(coalesce(p_code, ''))) for update;
  if not found then raise exception 'Esa sala no existe' using hint = 'rch_no_room'; end if;
  pl := rch__new_player(r.id, p_name, p_emoji);
  update rch_rooms set version = version + 1 where id = r.id;
  return jsonb_build_object('code', r.code, 'player_id', pl.id, 'secret', pl.secret);
end $$;
