
create table public.qa_pg_migration_state_v1 (
 id text primary key check(id='qa-core-v1'),
 kind_index integer not null default 0 check(kind_index between 0 and 6),
 cursor_name text,
 quota_day date not null default (now() at time zone 'America/Los_Angeles')::date,
 reserved_reads integer not null default 0 check(reserved_reads between 0 and 500),
 lease uuid, lease_until timestamptz,
 updated_at timestamptz not null default now()
);
create table public.qa_pg_migration_rows_v1 (
 kind text not null check(kind in ('profiles','role_permissions','individual_permissions','evaluations','appeals','activity')),
 document_name text not null,
 source_update_time timestamptz not null,
 payload jsonb not null,
 captured_at timestamptz not null default now(),
 primary key(kind,document_name)
);
alter table public.qa_pg_migration_state_v1 enable row level security;
alter table public.qa_pg_migration_rows_v1 enable row level security;
revoke all on public.qa_pg_migration_state_v1,public.qa_pg_migration_rows_v1 from public,anon,authenticated;
grant select,insert,update on public.qa_pg_migration_state_v1,public.qa_pg_migration_rows_v1 to service_role;
insert into public.qa_pg_migration_state_v1(id) values ('qa-core-v1');
create function public.qa_pg_migration_step_v1(p_action text,p_lease uuid default null,p_rows jsonb default '[]'::jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.qa_pg_migration_state_v1%rowtype;
 kinds text[] := array['profiles','role_permissions','individual_permissions','evaluations','appeals','activity'];
 collections text[] := array['qa_user_profiles','qa_role_permissions','qa_user_permission_overrides','qa_evaluations','qa_appeal_events','qa_evaluation_progress'];
 k text; prefix text; today date := (now() at time zone 'America/Los_Angeles')::date;
 n integer; x jsonb; last_name text; prior_name text; new_lease uuid;
begin
 select * into strict s from public.qa_pg_migration_state_v1 where id='qa-core-v1' for update;
 if s.quota_day<>today then
   update public.qa_pg_migration_state_v1 set quota_day=today,reserved_reads=0 where id=s.id;
   s.reserved_reads:=0;
 end if;
 if s.kind_index=6 then return jsonb_build_object('ok',true,'status','initial_scan_complete'); end if;
 k:=kinds[s.kind_index+1];
 prefix:='projects/qa-dashboard-b0b5d/databases/(default)/documents/'||collections[s.kind_index+1]||'/';
 if p_action='claim' then
   if s.lease_until>now() then return jsonb_build_object('ok',true,'status','busy'); end if;
   if s.reserved_reads+25>500 then return jsonb_build_object('ok',true,'status','daily_budget_reached'); end if;
   new_lease:=gen_random_uuid();
   update public.qa_pg_migration_state_v1 set lease=new_lease,lease_until=now()+interval '120 seconds',reserved_reads=reserved_reads+25,updated_at=now() where id=s.id;
   return jsonb_build_object('ok',true,'status','claimed','kind',k,'collection',collections[s.kind_index+1],'cursor',s.cursor_name,'lease',new_lease,'limit',25);
 end if;
 if p_lease is null or s.lease is distinct from p_lease or s.lease_until<=now() then raise exception 'invalid migration lease'; end if;
 if p_action='quota' then
   update public.qa_pg_migration_state_v1 set reserved_reads=500,lease=null,lease_until=null,updated_at=now() where id=s.id;
   return jsonb_build_object('ok',true,'status','firestore_quota_paused');
 end if;
 if p_action not in ('commit','commit-partial') or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'invalid migration action'; end if;
 n:=jsonb_array_length(p_rows);
 if n>25 or (p_action='commit-partial' and n=0) then raise exception 'invalid page size'; end if;
 prior_name:=s.cursor_name;
 for x in select value from jsonb_array_elements(p_rows) loop
   last_name:=x->>'name';
   if last_name is null or left(last_name,length(prefix))<>prefix or length(last_name)<=length(prefix)
      or position('/' in substr(last_name,length(prefix)+1))>0
      or (prior_name is not null and last_name collate "C" <= prior_name collate "C")
      or jsonb_typeof(x->'fields') is distinct from 'object' or x->>'updateTime' is null then raise exception 'invalid source document'; end if;
   insert into public.qa_pg_migration_rows_v1(kind,document_name,source_update_time,payload)
   values(k,last_name,(x->>'updateTime')::timestamptz,x)
   on conflict(kind,document_name) do update set source_update_time=excluded.source_update_time,payload=excluded.payload,captured_at=now()
   where public.qa_pg_migration_rows_v1.source_update_time<=excluded.source_update_time;
   prior_name:=last_name;
 end loop;
 update public.qa_pg_migration_state_v1 set kind_index=kind_index+case when n<25 and p_action='commit' then 1 else 0 end,
 cursor_name=case when n<25 and p_action='commit' then null else last_name end,lease=null,lease_until=null,updated_at=now() where id=s.id;
 return jsonb_build_object('ok',true,'status','committed','kind',k,'rows',n,'collection_complete',n<25 and p_action='commit');
end $$;
revoke all on function public.qa_pg_migration_step_v1(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.qa_pg_migration_step_v1(text,uuid,jsonb) to service_role;
