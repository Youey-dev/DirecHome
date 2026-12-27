-- ==============================================================================
-- OwnersMarket: the owner's first name and "what I love about it" (both optional)
-- Run ONCE in Supabase Dashboard -> SQL Editor (after 20261044). Safe to run twice.
--
-- Owners can choose to show their first name and one line about what they love about the home.
-- Both are empty until the owner fills them in. They are reviewed like the headline and
-- description: on a live listing, changes wait in listing_pending_edits until an admin approves.
--
-- Safe before or after publishing the website: until this runs, the website hides the two fields.
-- ==============================================================================

begin;

-- 1. The two fields, on the listing and on changes waiting for review
alter table public.listings
  add column if not exists owner_first_name text
    constraint listings_owner_first_name_len check (char_length(owner_first_name) between 1 and 30),
  add column if not exists owner_loves text
    constraint listings_owner_loves_len check (char_length(owner_loves) between 1 and 160);

alter table public.listing_pending_edits
  add column if not exists owner_first_name text
    constraint pending_owner_first_name_len check (char_length(owner_first_name) between 1 and 30),
  add column if not exists owner_loves text
    constraint pending_owner_loves_len check (char_length(owner_loves) between 1 and 160);

-- listings uses column-level read access (billing columns are private): add the new columns
grant select (owner_first_name, owner_loves) on public.listings to anon, authenticated;

-- 2. No links, and an approved listing goes back to review if an owner changes these directly
-- (the website sends such changes to listing_pending_edits instead). Runs after
-- trg_protect_listing_fields and before trg_stamp_*: triggers run in name order.
create or replace function public.protect_owner_intro()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.owner_first_name is not distinct from old.owner_first_name
     and new.owner_loves is not distinct from old.owner_loves then
    return new;
  end if;
  if public.text_has_link(new.owner_first_name) or public.text_has_link(new.owner_loves) then
    raise exception using
      errcode = 'check_violation',
      message = 'Links and web addresses can''t be shown with your name or in what you love about your home. Please remove them.';
  end if;
  if tg_table_name = 'listings' and tg_op = 'UPDATE' then
    if old.status in ('live', 'paused') and new.status in ('live', 'paused') and not old.admin_hold then
      new.status := 'in_review';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.protect_owner_intro() from public, anon, authenticated;

drop trigger if exists trg_protect_owner_intro on public.listings;
create trigger trg_protect_owner_intro
  before insert or update on public.listings
  for each row execute function public.protect_owner_intro();

drop trigger if exists trg_protect_owner_intro on public.listing_pending_edits;
create trigger trg_protect_owner_intro
  before insert or update on public.listing_pending_edits
  for each row execute function public.protect_owner_intro();

-- 3. Approving changes also applies these two fields (otherwise unchanged from 20261031)
create or replace function public.admin_approve_listing_edit(_listing_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _e public.listing_pending_edits;
  _owner uuid;
  _p jsonb;
  _i int;
  _has_cover boolean;
begin
  if not public.is_admin() then
    raise exception 'Only administrators can do this.';
  end if;
  select * into _e from public.listing_pending_edits where listing_id = _listing_id and status = 'pending' for update;
  if not found then
    raise exception 'These changes are no longer waiting for review.';
  end if;
  select user_id into _owner from public.listings where id = _listing_id;

  -- The words and the area (the listing keeps its status: live stays live)
  update public.listings set
    headline = _e.headline,
    description = _e.description,
    neighborhood = _e.neighborhood,
    neighborhood_highlights = _e.neighborhood_highlights,
    recent_upgrades = _e.recent_upgrades,
    inclusions = _e.inclusions,
    owner_first_name = _e.owner_first_name,
    owner_loves = _e.owner_loves,
    city = _e.city,
    province = _e.province,
    postal_fsa = _e.postal_fsa,
    lat = _e.lat,
    lng = _e.lng
  where id = _listing_id;

  -- The exact address
  insert into public.listing_private_details (listing_id, street_address, unit_number, postal_code, exact_lat, exact_lng, updated_at)
  values (_listing_id, _e.street_address, _e.unit_number, _e.postal_code, _e.lat, _e.lng, now())
  on conflict (listing_id) do update set
    street_address = excluded.street_address,
    unit_number = excluded.unit_number,
    postal_code = excluded.postal_code,
    exact_lat = excluded.exact_lat,
    exact_lng = excluded.exact_lng,
    updated_at = now();

  -- Photos the owner removed: off the listing, and their files queued for the owner to delete
  insert into public.listing_photo_cleanup (user_id, url)
  select _owner, u from public.listing_photos ph, lateral (values (ph.url), (ph.thumbnail_url)) v(u)
  where ph.listing_id = _listing_id
    and u is not null
    and not exists (select 1 from jsonb_array_elements(_e.photos) x where x->>'id' = ph.id::text);
  delete from public.listing_photos ph
  where ph.listing_id = _listing_id
    and not exists (select 1 from jsonb_array_elements(_e.photos) x where x->>'id' = ph.id::text);

  -- Kept photos get their new order, cover and caption; new photos are added
  _has_cover := exists (select 1 from jsonb_array_elements(_e.photos) x where (x->>'is_cover')::boolean);
  for _p, _i in select x, (o - 1)::int from jsonb_array_elements(_e.photos) with ordinality as t(x, o) loop
    if exists (select 1 from public.listing_photos where listing_id = _listing_id and id::text = _p->>'id') then
      update public.listing_photos set
        sort_order = _i,
        is_cover = case when _has_cover then coalesce((_p->>'is_cover')::boolean, false) else _i = 0 end,
        caption = nullif(left(_p->>'caption', 120), '')
      where listing_id = _listing_id and id::text = _p->>'id';
    else
      insert into public.listing_photos (listing_id, url, thumbnail_url, caption, is_cover, sort_order, width, height, file_size)
      values (
        _listing_id,
        _p->>'url',
        coalesce(_p->>'thumbnail_url', _p->>'url'),
        nullif(left(_p->>'caption', 120), ''),
        case when _has_cover then coalesce((_p->>'is_cover')::boolean, false) else _i = 0 end,
        _i,
        nullif(_p->>'width', '')::int,
        nullif(_p->>'height', '')::int,
        nullif(_p->>'file_size', '')::int
      );
    end if;
  end loop;

  delete from public.listing_pending_edits where listing_id = _listing_id;

  insert into public.notifications (user_id, type, title, body, listing_id)
  values (_owner, 'listing_live', 'Your changes are live',
    '"' || _e.headline || '" now shows your changes to buyers.', _listing_id);
end;
$$;
revoke execute on function public.admin_approve_listing_edit(uuid) from public, anon;
grant execute on function public.admin_approve_listing_edit(uuid) to authenticated;

commit;
