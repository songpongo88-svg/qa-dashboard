-- Independent Dashboard maintenance control, not Sparks access and not QA data.
-- A null state means no override has ever been requested. Installation does not close/open the system.
create table public.qa_dashboard_maintenance_cloud (
  id text primary key check (id='global'),
  revision bigint not null default 0 check (revision>=0),
  state jsonb check (state is null or jsonb_typeof(state)='object')
);
alter table public.qa_dashboard_maintenance_cloud enable row level security;
revoke all on public.qa_dashboard_maintenance_cloud from public, anon, authenticated;
grant select on public.qa_dashboard_maintenance_cloud to anon, authenticated;
create policy dashboard_maintenance_notice_read on public.qa_dashboard_maintenance_cloud
  for select to anon, authenticated using (id='global');
insert into public.qa_dashboard_maintenance_cloud(id) values ('global');

create schema if not exists qa_maintenance_private;
revoke all on schema qa_maintenance_private from public, anon, authenticated;
grant usage on schema qa_maintenance_private to authenticated;
create table qa_maintenance_private.audit (
  revision bigint primary key,
  operation text not null,
  actor text not null,
  changed_at timestamptz not null default now(),
  previous_state jsonb,
  next_state jsonb not null
);
alter table qa_maintenance_private.audit enable row level security;
revoke all on qa_maintenance_private.audit from public, anon, authenticated;

create function qa_maintenance_private.write_control(p_operation text,p_revision bigint,p_state jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor text; v_role text; v_status text; v_revision bigint;
  v_previous jsonb; v_next jsonb; v_current jsonb;
  v_now timestamptz:=clock_timestamp(); v_start timestamptz; v_end timestamptz;
  v_auto boolean; v_scheduled boolean;
begin
  if auth.uid() is null then raise exception 'Verified login required' using errcode='42501'; end if;
  select lower(trim(i.username)),i.role,i.status into v_actor,v_role,v_status
    from public.sparks_verified_identity_v1() i limit 1;
  if v_actor is distinct from 'songpon' or v_role is distinct from 'Quality Assurance' or v_status is distinct from 'Active' then
    raise exception 'Owner required' using errcode='42501';
  end if;
  if p_operation is null or p_operation not in ('start','restore','cancel') or p_revision is null then
    raise exception 'Invalid operation' using errcode='22023';
  end if;
  select c.revision,c.state into v_revision,v_previous from public.qa_dashboard_maintenance_cloud c where c.id='global' for update;
  if v_revision is distinct from p_revision then raise exception 'Revision changed' using errcode='40001'; end if;
  v_current:=v_previous;
  if v_current->>'status'='scheduled' and nullif(v_current->>'scheduledStartAt','')::timestamptz<=v_now then
    v_current:=v_current||jsonb_build_object('enabled',true,'status','active');
  end if;
  if v_current->>'status'='active' and v_current->>'autoOpenEnabled'='true' and nullif(v_current->>'scheduledEndAt','')::timestamptz<=v_now then
    v_current:=v_current||jsonb_build_object('enabled',false,'status','completed');
  end if;
  if p_operation='start' then
    if v_current->>'status' in ('scheduled','active') then raise exception 'Maintenance already active or scheduled' using errcode='40001'; end if;
    if jsonb_typeof(p_state) is distinct from 'object' or length(p_state::text)>12000
      or coalesce(length(trim(p_state->>'title')),0) not between 1 and 160
      or coalesce(length(trim(p_state->>'message')),0) not between 1 and 4000
      or coalesce(length(p_state->>'reasonId'),0) not between 1 and 200
      or coalesce(length(p_state->>'reasonName'),0) not between 1 and 200
      or coalesce(p_state->>'severity','') not in ('planned','important','emergency')
      or coalesce(p_state->>'status','') not in ('scheduled','active')
      or jsonb_typeof(p_state->'autoOpenEnabled') is distinct from 'boolean'
    then raise exception 'Invalid maintenance details' using errcode='22023'; end if;
    v_auto:=(p_state->>'autoOpenEnabled')::boolean;
    v_scheduled:=p_state->>'status'='scheduled';
    v_start:=case when v_scheduled then (p_state->>'scheduledStartAt')::timestamptz else v_now end;
    if v_start is null or (v_scheduled and v_start<=v_now) then raise exception 'Invalid start time' using errcode='22023'; end if;
    v_end:=case when v_auto then (p_state->>'scheduledEndAt')::timestamptz else null end;
    if v_auto and (v_end is null or v_end<=v_start) then raise exception 'Invalid restore time' using errcode='22023'; end if;
    v_next:=jsonb_build_object('enabled',not v_scheduled,'status',case when v_scheduled then 'scheduled' else 'active' end,
      'title',trim(p_state->>'title'),'message',trim(p_state->>'message'),'reasonId',p_state->>'reasonId','reasonName',p_state->>'reasonName',
      'severity',p_state->>'severity','scheduledStartAt',to_char(v_start at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'scheduledEndAt',case when v_end is null then '' else to_char(v_end at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
      'autoOpenEnabled',v_auto);
  else
    -- Explicit first restore/cancel is allowed during a Firebase outage, even
    -- when no independent snapshot exists. Never copy stale settings to cloud.
    if v_current is not null and p_operation='cancel' and v_current->>'status' is distinct from 'scheduled' then
      raise exception 'Schedule changed' using errcode='40001';
    end if;
    if v_current is not null and p_operation='restore' and v_current->>'status' is distinct from 'active' then
      raise exception 'Maintenance changed' using errcode='40001';
    end if;
    v_next:=coalesce(v_current,'{}'::jsonb)||jsonb_build_object('enabled',false,'status',case when p_operation='cancel' then 'open' else 'completed' end,
      'autoOpenEnabled',false,'scheduledEndAt','');
    if p_operation='cancel' then v_next:=v_next||jsonb_build_object('scheduledStartAt','','lastCancelledStartAt',coalesce(v_current->>'scheduledStartAt',''),'lastCancelledAt',to_char(v_now at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')); end if;
  end if;
  v_next:=v_next||jsonb_build_object('updatedAt',to_char(v_now at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'updatedBy','System Owner');
  update public.qa_dashboard_maintenance_cloud set state=v_next,revision=v_revision+1 where id='global';
  insert into qa_maintenance_private.audit(revision,operation,actor,previous_state,next_state) values(v_revision+1,p_operation,v_actor,v_previous,v_next);
  return jsonb_build_object('state',v_next,'revision',v_revision+1,'previous',v_previous);
end $$;
revoke all on function qa_maintenance_private.write_control(text,bigint,jsonb) from public,anon,authenticated;
grant execute on function qa_maintenance_private.write_control(text,bigint,jsonb) to authenticated;

create function public.qa_dashboard_maintenance_write_v1(p_operation text,p_revision bigint,p_state jsonb default null)
returns jsonb language sql security invoker set search_path='' as $$
  select qa_maintenance_private.write_control(p_operation,p_revision,p_state)
$$;
revoke all on function public.qa_dashboard_maintenance_write_v1(text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.qa_dashboard_maintenance_write_v1(text,bigint,jsonb) to authenticated;
