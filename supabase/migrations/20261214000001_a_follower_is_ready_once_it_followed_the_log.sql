alter table public.box add column followed_through timestamptz;

comment on column public.box.followed_through is
  'the store time of the newest WAL piece or file journal entry a follower had listed a round before its last round of following, every one kept by then being in its live copy of the database and on its disk. Null for a box that has not followed, and for one on a release that reports a share instead';

create function internal.log_folders_a_follower_lists()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['wal/', 'file-journal/'];
$$;

revoke all on function internal.log_folders_a_follower_lists() from public, anon, authenticated;

comment on function internal.log_folders_a_follower_lists() is
  'the folders of the company''s log a follower lists every round, as followedFolders in cmd/internkim-host names them. The rest of the log is kept before what needs it: a base backup''s chunks before its manifest, an entry''s chunks before the entry, a timeline''s history before its first piece. A live copy that follows the WAL needs no newer base backup';

create function internal.newest_log_piece_a_follower_must_have_followed(kept_company uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select date_trunc('milliseconds', max(piece.created_at))
  from storage.objects as piece
  cross join unnest(internal.log_folders_a_follower_lists()) as folder (name)
  where piece.bucket_id = 'box_backup'
    and piece.name collate "C" like kept_company::text || '/' || folder.name || '%'
    and piece.created_at <= now() - interval '30 seconds';
$$;

revoke all on function internal.newest_log_piece_a_follower_must_have_followed(uuid) from public, anon, authenticated;

comment on function internal.newest_log_piece_a_follower_must_have_followed(uuid) is
  'the newest WAL piece or file journal entry of the company kept at least 30 seconds ago, by the store''s clock and to the millisecond its listing gives a box';

comment on function internal.log_folders() is
  'the folders under a company''s folder of box_backup that hold its log, over which a follower on a release before followed_through placed its share. It goes with internal.an_earlier_release_holds_its_whole_share';

create function internal.box_followed_the_log(held public.box)
returns boolean
language sql
stable
set search_path = ''
as $$
  select held.followed_through is not null
    and held.followed_through >= coalesce(internal.newest_log_piece_a_follower_must_have_followed(held.company_id), '-infinity');
$$;

revoke all on function internal.box_followed_the_log(public.box) from public, anon, authenticated;

comment on function internal.box_followed_the_log(public.box) is
  'whether a follower has reported following the company''s log, through every WAL piece and file journal entry kept 30 seconds ago or earlier';

create function internal.an_earlier_release_holds_its_whole_share(held public.box)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    held.share_ranked_against = internal.followers_digest(held.company_id)
      and held.held_pieces = held.share_pieces
      and coalesce(held.share_kept_through, '-infinity') >= coalesce(internal.newest_log_piece_a_follower_must_hold(held.company_id), '-infinity'),
    false
  );
$$;

revoke all on function internal.an_earlier_release_holds_its_whole_share(public.box) from public, anon, authenticated;

comment on function internal.an_earlier_release_holds_its_whole_share(public.box) is
  'how a follower on a release before followed_through shows it is caught up: it placed its share of the log against the followers as they stand, holds the whole share, and held it through every piece kept 30 seconds ago or earlier. It goes, with the share columns, note_box_share, share_placement_of and followers_digest_of, once no box reports a share';

create or replace function internal.box_is_ready(held public.box)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case when internal.box_holds_the_company(held)
    then exists (
      select 1
      from public.box_keyring as keyring
      where keyring.company_id = held.company_id
        and internal.box_holds_the_company_key(held, keyring)
        and held.last_seen_at >= now() - interval '3 minutes'
    )
    else coalesce(
      internal.company_keeps_a_base_backup(held.company_id)
        and exists (select 1 from internal.live_followers(held.company_id) as follower where follower.public_key = held.public_key)
        and (internal.box_followed_the_log(held) or internal.an_earlier_release_holds_its_whole_share(held)),
      false
    )
  end;
$$;

comment on function internal.box_is_ready(public.box) is
  'whether a box would carry the company: the holder when it holds the company key and checked in within three minutes; a follower when the company''s log holds a base backup, it is one of internal.live_followers, and it followed the log through every WAL piece and file journal entry kept 30 seconds ago or earlier';

create function public.note_box_followed(box_key text, reported_followed_through timestamptz)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  with noted as (
    update public.box
    set followed_through = least(reported_followed_through, now()),
      share_ranked_against = null,
      share_kept_through = null,
      share_pieces = null,
      held_pieces = null,
      log_pieces = null
    where public_key = box_key
    returning 1
  )
  select exists (select 1 from noted);
$$;

revoke all on function public.note_box_followed(text, timestamptz) from public, anon, authenticated;
grant execute on function public.note_box_followed(text, timestamptz) to service_role;

comment on function public.note_box_followed(text, timestamptz) is
  'keeps how far a follower followed the company''s log on its row, never past now, and clears the share it reported on an earlier release; false for a box no company has';
