-- One short-lived signaling session shared by all production instances.
-- Provision id=1 with hex SHA-256 of the production-only DJ_SIGNAL_TOKEN.
create table if not exists public.station_dj_state (
  id smallint primary key check (id = 1),
  key_hash text not null,
  revision bigint not null default 0,
  live jsonb
);
alter table public.station_dj_state enable row level security;
revoke all on public.station_dj_state from public, anon, authenticated;
grant select (id, revision, live), update (revision, live)
  on public.station_dj_state to anon;
drop policy if exists dj_backend on public.station_dj_state;
create policy dj_backend on public.station_dj_state for all to anon
  using (key_hash = encode(sha256(convert_to(
    nullif(current_setting('request.headers', true), '')::json ->> 'x-radio-key', 'UTF8')), 'hex'))
  with check (key_hash = encode(sha256(convert_to(
    nullif(current_setting('request.headers', true), '')::json ->> 'x-radio-key', 'UTF8')), 'hex'));
