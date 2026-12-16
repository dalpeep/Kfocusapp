begin;
create schema if not exists ai_voice_private;
revoke all on schema ai_voice_private from public, anon, authenticated;
create table if not exists ai_voice_private.settings (
 id boolean primary key default true check(id), enabled boolean not null default false
);
insert into ai_voice_private.settings(id,enabled) values(true,false) on conflict(id) do nothing;
create table if not exists ai_voice_private.usage (
 digest text primary key check(digest ~ '^[0-9a-f]{64}$'),
 visitor text not null check(visitor ~ '^[A-Za-z0-9_-]{43}$'),
 ip_hash text not null check(ip_hash ~ '^[A-Za-z0-9_-]{43}$'),
 occurred_at timestamptz not null default now(),
 reserved_microdollars integer not null default 2000 check(reserved_microdollars=2000)
);
alter table ai_voice_private.settings enable row level security;
alter table ai_voice_private.usage enable row level security;
revoke all on all tables in schema ai_voice_private from public,anon,authenticated;
create index if not exists ai_voice_usage_time on ai_voice_private.usage(occurred_at);
create or replace function public.ai_voice_config_v1(new_enabled boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare active boolean; master boolean;
begin
 if new_enabled is not null then
  update ai_voice_private.settings set enabled=new_enabled where id;
 end if;
 select enabled into strict active from ai_voice_private.settings where id;
 select enabled into strict master from ai_gateway_private.settings where id;
 return jsonb_build_object('enabled',active,'master',master);
end; $$;
revoke all on function public.ai_voice_config_v1(boolean) from public, anon, authenticated;
grant execute on function public.ai_voice_config_v1(boolean) to service_role;
create or replace function public.ai_voice_reserve_v1(p_digest text,p_visitor text,p_ip text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare active boolean; master boolean; stamp timestamptz:=statement_timestamp();
 day_start timestamptz:=date_trunc('day',stamp at time zone 'America/Chicago') at time zone 'America/Chicago';
 month_start timestamptz:=date_trunc('month',stamp at time zone 'America/Chicago') at time zone 'America/Chicago';
begin
 if coalesce(p_digest,'') !~ '^[0-9a-f]{64}$' or coalesce(p_visitor,'') !~ '^[A-Za-z0-9_-]{43}$' or coalesce(p_ip,'') !~ '^[A-Za-z0-9_-]{43}$' then
  raise sqlstate 'PT400' using message='input';
 end if;
 select enabled into strict active from ai_voice_private.settings where id for update;
 select enabled into strict master from ai_gateway_private.settings where id for share;
 if not active or not master then raise sqlstate 'PT503' using message='disabled'; end if;
 delete from ai_voice_private.usage where occurred_at < month_start - interval '32 days';
 if exists(select 1 from ai_voice_private.usage where digest=p_digest) then raise sqlstate 'PT409' using message='duplicate'; end if;
 if (select coalesce(sum(reserved_microdollars),0) from ai_voice_private.usage where occurred_at>=day_start)+2000>1000000
 or (select coalesce(sum(reserved_microdollars),0) from ai_voice_private.usage where occurred_at>=month_start)+2000>10000000 then
  raise sqlstate 'PT429' using message='budget';
 end if;
 if (select count(*) from ai_voice_private.usage where visitor=p_visitor and occurred_at>=day_start)>=10
 or (select count(*) from ai_voice_private.usage where ip_hash=p_ip and occurred_at>=day_start)>=40
 or (select count(*) from ai_voice_private.usage where ip_hash=p_ip and occurred_at>=stamp-interval '1 minute')>=4 then
  raise sqlstate 'PT429' using message='rate_limit';
 end if;
 insert into ai_voice_private.usage(digest,visitor,ip_hash,occurred_at) values(p_digest,p_visitor,p_ip,stamp);
 return jsonb_build_object('allowed',true);
end; $$;
revoke all on function public.ai_voice_reserve_v1(text,text,text) from public,anon,authenticated;
grant execute on function public.ai_voice_reserve_v1(text,text,text) to service_role;
commit;
