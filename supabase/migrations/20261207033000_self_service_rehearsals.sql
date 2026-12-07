begin;
create schema if not exists club_rehearsal;
revoke all on schema club_rehearsal from public, anon, authenticated;

create table club_rehearsal.config (
 single boolean primary key default true check(single),
 enabled boolean not null default false,
 invite_digest bytea
);
insert into club_rehearsal.config default values;
create table club_rehearsal.members (
 user_id uuid primary key references auth.users(id) on delete cascade
);
alter table club_rehearsal.config enable row level security;
alter table club_rehearsal.members enable row level security;

alter function public.club_api(text,jsonb) rename to club_api_before_rehearsals;
revoke all on function public.club_api_before_rehearsals(text,jsonb) from public,anon,authenticated;

create function public.club_api(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid(); admin boolean; vk boolean; member boolean;
 cfg club_rehearsal.config%rowtype; result jsonb; rehearsal jsonb;
 v_monday date; first_week date; current_week date; next_drum date; v_parity text;
 slot text; kind text; v_instrument text; v_name text; slot_start timestamp; slot_end timestamp;
 invite text; active boolean;
 local_now timestamp:=now() at time zone 'Europe/Moscow';
begin
 if uid is null then raise exception 'Войдите на сайт';end if;
 select exists(select 1 from public.club_admins a where a.user_id=uid),
        exists(select 1 from public.club_vk_identities i where i.user_id=uid)
 into admin,vk;
 select c.* into cfg from club_rehearsal.config c where c.single;
 member:=admin or (vk and exists(select 1 from club_rehearsal.members m where m.user_id=uid));

 if action='rehearsal_config' then
  if not admin then raise exception 'Доступ только для администратора';end if;
  select c.* into cfg from club_rehearsal.config c where c.single for update;
  invite:=nullif(lower(btrim(payload->>'invite')),'');
  active:=coalesce((payload->>'enabled')::boolean,false);
  if invite is not null and invite !~ '^[0-9a-f]{24}$' then raise exception 'Сгенерируй новый код на сайте';end if;
  if active and invite is null and cfg.invite_digest is null then
   raise exception 'Сгенерируй код клуба';
  end if;
  update club_rehearsal.config c set enabled=active,
   invite_digest=case when invite is null then c.invite_digest else sha256(convert_to(invite,'UTF8')) end
   where c.single returning c.* into cfg;
  result:=public.club_api_before_rehearsals('snapshot',jsonb_build_object('monday',payload->>'monday'));
 elsif action='rehearsal_join' then
  if not vk then raise exception 'Сначала войди через ВК';end if;
  invite:=lower(btrim(payload->>'invite'));
  if not cfg.enabled or invite is null or invite !~ '^[0-9a-f]{24}$' or cfg.invite_digest is null
     or sha256(convert_to(invite,'UTF8'))<>cfg.invite_digest then raise exception 'Код клуба не подошёл';end if;
  insert into club_rehearsal.members(user_id) values(uid) on conflict do nothing;
  member:=true;
  result:=public.club_api_before_rehearsals('snapshot',jsonb_build_object('monday',payload->>'monday'));
 elsif action='rehearsal_book' then
  if not cfg.enabled or not member then raise exception 'Сначала открой расписание по коду клуба';end if;
  select left(btrim(i.display_name),60) into v_name from public.club_vk_identities i where i.user_id=uid;
  if admin and coalesce(v_name,'')='' then v_name:=left(btrim(payload->>'name'),60);end if;
  if coalesce(v_name,'')='' then raise exception 'Войдите через ВК';end if;
  v_instrument:=payload->>'instrument';
  if v_instrument is null or v_instrument not in ('acoustic','electric','bass','drums') then raise exception 'Выберите инструмент';end if;
  if v_instrument<>'drums' then
   result:=public.club_api_before_rehearsals('submit',jsonb_build_object(
    'name',v_name,'instrument',v_instrument,'own',coalesce((payload->>'own')::boolean,false),
    'monday',payload->>'monday','slotId',payload->>'slotId','preferences',jsonb_build_array(payload->>'slotId')));
  else
   v_monday:=(payload->>'monday')::date;
   current_week:=local_now::date-(extract(isodow from local_now)::integer-1);
   perform pg_advisory_xact_lock(78202,hashtext(uid::text));
   select s.first_monday,s.maintenance_mode into first_week,kind from public.club_settings s where s.id for share;
   if kind='full' and not admin then raise exception 'Идут технические работы. Запись временно закрыта';end if;
   if v_monday is null or v_monday<first_week or v_monday not in (current_week+7,current_week+14) then
    raise exception 'Запись открыта только на две следующие недели';
   end if;
   next_drum:=public.club_next_drum_week(uid);
   if next_drum is not null and v_monday<next_drum then raise exception 'Следующая запись на барабаны доступна с %',to_char(next_drum,'DD.MM.YYYY');end if;
   perform pg_advisory_xact_lock(78123,v_monday-date '2000-01-01');
   v_parity:=case when ((v_monday-first_week)/7+1)%2=0 then 'even' else 'odd' end;
   slot:=payload->>'slotId';
   select s.kind,(v_monday+s.day)+split_part(s.time,'–',1)::time,(v_monday+s.day)+split_part(s.time,'–',2)::time
   into kind,slot_start,slot_end from public.club_slots s
   where s.parity=v_parity and (s.parity||'-'||s.day||'-'||regexp_replace(s.time,'[^0-9]','','g'))=slot;
   if kind is distinct from 'drums' or slot_start is null or slot_start<=local_now then raise exception 'Выберите подходящее будущее время';end if;
   if exists(select 1 from public.club_bookings b where b.monday=v_monday and b.instrument='drums' and b.user_id=uid) then
    raise exception 'На эту неделю уже есть запись или заявка на барабаны. Её можно отменить в личном кабинете';
   end if;
   if exists(select 1 from public.club_bookings b where b.monday=v_monday and b.slot_id=slot and b.status='assigned' and b.instrument='drums') then
    raise exception 'Место уже занято. Выбери другое время';
   end if;
   if exists(select 1 from public.club_bookings b join public.club_slots s
    on (s.parity||'-'||s.day||'-'||regexp_replace(s.time,'[^0-9]','','g'))=b.slot_id
    where b.monday=v_monday and b.user_id=uid and b.status='assigned'
    and (v_monday+s.day)+split_part(s.time,'–',1)::time<slot_end
    and (v_monday+s.day)+split_part(s.time,'–',2)::time>slot_start) then
    raise exception 'У тебя уже есть запись на это время';
   end if;
   insert into public.club_bookings(user_id,name,instrument,own,monday,preferences,slot_id,status,manual_locked)
   values(uid,v_name,'drums',false,v_monday,array[slot],slot,'assigned',true);
   result:=public.club_api_before_rehearsals('snapshot',jsonb_build_object('monday',v_monday));
  end if;
 else
  result:=public.club_api_before_rehearsals(action,payload);
 end if;

 if result->>'monday' is null then return result;end if;
 rehearsal:=jsonb_build_object('enabled',cfg.enabled,'member',member,'vk',vk);
 if admin then rehearsal:=rehearsal||jsonb_build_object('hasInvite',cfg.invite_digest is not null);end if;
 if cfg.enabled and member then
  v_monday:=(result->>'monday')::date;
  rehearsal:=rehearsal||jsonb_build_object('roster',coalesce((
   select jsonb_agg(jsonb_build_object('slotId',b.slot_id,'instrument',b.instrument,'name',b.name) order by b.name,b.id)
   from public.club_bookings b where b.monday=v_monday and b.status='assigned' and b.slot_id is not null
  ),'[]'::jsonb));
 end if;
 return result||jsonb_build_object('rehearsal',rehearsal);
end $$;

revoke all on function public.club_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.club_api(text,jsonb) to authenticated;
commit;
