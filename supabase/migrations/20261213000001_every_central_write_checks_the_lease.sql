drop policy asset_kept_by_the_host on storage.objects;

create policy asset_read_by_the_company_boxes on storage.objects
  for select to authenticated
  using (
    bucket_id = 'asset'
    and public.asset_company(name) = (select public.my_app_company())
    and public.asset_scope(name) is not null
  );

create policy asset_written_by_the_holder on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'asset'
    and (select public.my_box_holds_the_company())
    and public.asset_company(name) = (select public.my_app_company())
    and public.asset_scope(name) is not null
  );

create policy asset_replaced_by_the_holder on storage.objects
  for update to authenticated
  using (
    bucket_id = 'asset'
    and (select public.my_box_holds_the_company())
    and public.asset_company(name) = (select public.my_app_company())
    and public.asset_scope(name) is not null
  )
  with check (
    bucket_id = 'asset'
    and (select public.my_box_holds_the_company())
    and public.asset_company(name) = (select public.my_app_company())
    and public.asset_scope(name) is not null
  );

create policy asset_removed_by_the_holder on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'asset'
    and (select public.my_box_holds_the_company())
    and public.asset_company(name) = (select public.my_app_company())
    and public.asset_scope(name) is not null
  );

drop policy contact_kept_by_host on public.contact;

create policy contact_read_by_the_company_boxes on public.contact
  for select to authenticated
  using (company_id = (select public.my_app_company()));

create policy contact_written_by_the_holder on public.contact
  for insert to authenticated
  with check ((select public.my_box_holds_the_company()) and company_id = (select public.my_app_company()));

create policy contact_changed_by_the_holder on public.contact
  for update to authenticated
  using ((select public.my_box_holds_the_company()) and company_id = (select public.my_app_company()))
  with check ((select public.my_box_holds_the_company()) and company_id = (select public.my_app_company()));
drop policy member_channel_written_by_host on realtime.messages;

create policy member_channel_written_by_the_holder on realtime.messages
  for insert to authenticated
  with check (
    (select public.my_box_holds_the_company())
    and exists (
      select 1
      from public.member
      where member.company_id = (select public.my_app_company())
        and realtime.topic() = public.member_topic(member.id)
    )
  );

drop policy company_channel_joined_by_host on realtime.messages;

create policy company_channel_joined_by_the_holder on realtime.messages
  for insert to authenticated
  with check (
    (select public.my_box_holds_the_company())
    and realtime.topic() = public.company_topic((select public.my_app_company()))
  );

comment on function public.my_app_company() is
  'the company the calling host session acts for, while the box it names is one of that company''s boxes. A computer acts for a company only as a box, so a session that names no box, or a box the company let go, names nothing. What a host reads asks this; what it writes also asks public.my_box_holds_the_company(), so only the box company_lease names writes for the company';

comment on function public.my_box_holds_the_company() is
  'whether the box the calling host session names holds its company; null when the session names no box of the company. Every policy a host writes through, and every route of the web app, edge function and gateway that takes a host session, asks this, so a follower writes nothing for the company and a holder the lease has moved past is refused from its next call. Realtime asks a channel''s policies when a box joins it, so a channel joined before the lease moved stays open to that box until it leaves';
