-- rs_patch_practice_cas — save only what changed (written 2026-12-05).
--
-- NOT APPLIED ANYWHERE LIVE. The owner is asked before this function goes
-- live. The client (index.html, "Patch saves") works without it: on "function
-- not found" it quietly uses full saves (rs_save_practice_cas) for the rest of
-- the session.
--
-- Why: the whole practice is one JSON text in public.radscheduler.data, and
-- every admin save uploaded all of it (~680 KB today, ~3 MB once the 2027 DR
-- schedule is built). This function takes a small patch instead and rebuilds
-- the new text from the stored text on the server.
--
-- Contract (the client's full-save text is JSON.stringify of the payload, so
-- the rebuilt text must be byte-identical to it):
--   * Same authorization, compare-and-swap, conflict shape and row lock as
--     rs_save_practice_cas. Validation runs in two steps: the cheap checks
--     (practice id, checksum format, patch is an object) before the
--     authorization check, the per-op checks and limits after it, so an account
--     that may not save is refused before any per-op work. (rs_save_practice_cas
--     checks the JSON before authorization; here the final text is checked as
--     jsonb after authorization, the compare-and-swap and the checksum.)
--   * The row must exist: if it does not, the result is {ok:false, missing:true}
--     and the client does a full save.
--   * The stored text is read WITHOUT a row lock; a stale expectation returns
--     the conflict at once. The text is rebuilt, size-checked, hashed and
--     validated; only then is the row locked (select … for update), its saved_at
--     checked again and the UPDATE run — the same lock-check-update as
--     rs_save_practice_cas, so the row lock is held for the write alone, not for
--     the rebuild. If another save landed in between, the result is the conflict
--     with the row's current saved_at and nothing is written.
--   * The new text is rebuilt piece by piece from the STORED text. Top-level
--     members come from json_each(data::json) in stored order (json, not jsonb:
--     jsonb reorders keys and reformats values). Every member the patch does
--     not touch keeps its value text verbatim. Pieces are joined with ',' and
--     ':' and no spaces, as JSON.stringify does.
--   * p_patch = {"v":1, "ops":[op, ...]}, one op per key, each op one of
--       {"k":key, "set":"<JSON text>"}   replace the member's value with this
--                                        exact text; a key the row does not
--                                        have is appended, in ops order
--       {"k":key, "del":true}           drop the member
--       {"k":key, "a":{"trim":n, "put":[[id,"<record JSON>"],...],
--                      "del":[id,...], "ins":[[afterId|null,"<record JSON>"],...],
--                      "add":["<record JSON>",...]}}
--                                        rebuild an array member: elements
--                                        come from json_array_elements WITH
--                                        ORDINALITY; the first n are dropped
--                                        (trim); an element whose "id" (compared
--                                        as text, elem->>'id') is in del is
--                                        dropped, in put is replaced by that
--                                        exact text, otherwise kept verbatim;
--                                        an ins record goes right after the kept
--                                        element whose id is afterId (null: before
--                                        the first kept element), ins records with
--                                        the same afterId in ins order (an afterId
--                                        no kept element has drops the record, and
--                                        the checksum then decides); add is
--                                        appended in order. Without put, del and
--                                        ins no id is read.
--     JSON texts travel as JSON strings inside p_patch so jsonb cannot
--     reformat them.
--   * p_expected_sha256 is the hex sha256 of the client's full new text. If the
--     rebuilt text's sha256 differs, the result is {ok:false, mismatch:true}
--     and NOTHING is written (the client then does one full save). That also
--     heals a row stored in another format (jsonb text written by the
--     self-service RPCs or a server-side cleanup): its untouched pieces keep
--     that format, the checksum cannot match, and the full save rewrites it.
--   * Otherwise data is updated; the existing trigger stamps saved_at from the
--     JSON savedAt; the result is {ok:true, saved_at}.
--
-- No other schema, table or data change.

create or replace function public.rs_patch_practice_cas(
  p_practice text,
  p_patch jsonb,
  p_expected_saved_at timestamp with time zone,
  p_expected_sha256 text
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  service_call boolean := coalesce((select auth.jwt()) ->> 'role', '') = 'service_role';
  v_ops jsonb;
  v_nops integer;
  v_opmap jsonb;
  v_stored text;
  v_stamp timestamptz;
  v_found boolean := false;
  v_doc json;
  v_key text;
  v_val json;
  v_op jsonb;
  v_a jsonb;
  v_trim bigint;
  v_add jsonb;
  v_ins jsonb;
  v_putmap jsonb;
  v_delmap jsonb;
  v_seen jsonb := '{}'::jsonb;
  v_pieces text[] := array[]::text[];
  v_piece text;
  v_new text;
  v_check jsonb;
  v_saved timestamptz;
begin
  -- ── Cheap validation, before authorization ──
  if p_practice is null or length(p_practice) < 1 or length(p_practice) > 160 then
    raise exception 'invalid practice id' using errcode = '22023';
  end if;
  if p_expected_sha256 is null or p_expected_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid practice patch checksum' using errcode = '22023';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid practice patch' using errcode = '22023';
  end if;

  -- ── Authorization (same as rs_save_practice_cas) ──
  if not service_call
     and not coalesce(radscheduler_admin_aal2(), false)
     and not coalesce(radscheduler_admin_same_practice(p_practice), false) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  -- ── The patch's shape and limits ──
  if coalesce(p_patch ->> 'v', '') <> '1' or jsonb_typeof(p_patch -> 'ops') is distinct from 'array' then
    raise exception 'invalid practice patch' using errcode = '22023';
  end if;
  if octet_length(p_patch::text) > 15000000 then
    raise exception 'invalid practice patch' using errcode = '22023';
  end if;
  v_ops := p_patch -> 'ops';
  v_nops := jsonb_array_length(v_ops);
  if v_nops > 1000 then
    raise exception 'invalid practice patch' using errcode = '22023';
  end if;
  -- Every op: an object with a key of 1..256 characters and exactly one of
  -- set (a string), del (true) or a (an object of the array shape above).
  if exists (
    select 1
      from jsonb_array_elements(v_ops) o(op)
     where case
             when jsonb_typeof(o.op) <> 'object' then true
             when jsonb_typeof(o.op -> 'k') is distinct from 'string' then true
             when length(o.op ->> 'k') < 1 or length(o.op ->> 'k') > 256 then true
             when ((o.op ? 'set')::int + (o.op ? 'del')::int + (o.op ? 'a')::int) <> 1 then true
             when o.op ? 'set' then jsonb_typeof(o.op -> 'set') <> 'string'
             when o.op ? 'del' then (o.op -> 'del') <> 'true'::jsonb
             when jsonb_typeof(o.op -> 'a') <> 'object' then true
             when (o.op -> 'a') ? 'trim'
                  and (jsonb_typeof(o.op -> 'a' -> 'trim') <> 'number' or (o.op -> 'a' ->> 'trim') !~ '^[0-9]{1,9}$') then true
             when jsonb_typeof(coalesce(o.op -> 'a' -> 'put', '[]'::jsonb)) <> 'array' then true
             when jsonb_typeof(coalesce(o.op -> 'a' -> 'del', '[]'::jsonb)) <> 'array' then true
             when jsonb_typeof(coalesce(o.op -> 'a' -> 'ins', '[]'::jsonb)) <> 'array' then true
             when jsonb_typeof(coalesce(o.op -> 'a' -> 'add', '[]'::jsonb)) <> 'array' then true
             when exists (select 1 from jsonb_array_elements(coalesce(o.op -> 'a' -> 'put', '[]'::jsonb)) p(e)
                           where case when jsonb_typeof(p.e) <> 'array' then true
                                      when jsonb_array_length(p.e) <> 2 then true
                                      else jsonb_typeof(p.e -> 0) <> 'string' or jsonb_typeof(p.e -> 1) <> 'string' end) then true
             when exists (select 1 from jsonb_array_elements(coalesce(o.op -> 'a' -> 'del', '[]'::jsonb)) d(e)
                           where jsonb_typeof(d.e) <> 'string') then true
             when exists (select 1 from jsonb_array_elements(coalesce(o.op -> 'a' -> 'ins', '[]'::jsonb)) i(e)
                           where case when jsonb_typeof(i.e) <> 'array' then true
                                      when jsonb_array_length(i.e) <> 2 then true
                                      else jsonb_typeof(i.e -> 0) not in ('string', 'null') or jsonb_typeof(i.e -> 1) <> 'string' end) then true
             when exists (select 1 from jsonb_array_elements(coalesce(o.op -> 'a' -> 'add', '[]'::jsonb)) x(e)
                           where jsonb_typeof(x.e) <> 'string') then true
             else false
           end
  ) then
    raise exception 'invalid practice patch' using errcode = '22023';
  end if;
  if (select count(distinct o.op ->> 'k') from jsonb_array_elements(v_ops) o(op)) <> v_nops then
    raise exception 'invalid practice patch' using errcode = '22023';
  end if;
  if (select coalesce(sum(jsonb_array_length(coalesce(o.op -> 'a' -> 'put', '[]'::jsonb))
                        + jsonb_array_length(coalesce(o.op -> 'a' -> 'del', '[]'::jsonb))
                        + jsonb_array_length(coalesce(o.op -> 'a' -> 'ins', '[]'::jsonb))
                        + jsonb_array_length(coalesce(o.op -> 'a' -> 'add', '[]'::jsonb))), 0)
        from jsonb_array_elements(v_ops) o(op) where o.op ? 'a') > 500000 then
    raise exception 'invalid practice patch' using errcode = '22023';
  end if;

  -- ── Read the stored row (no lock yet) + compare-and-swap ──
  select data, saved_at, true into v_stored, v_stamp, v_found
    from public.radscheduler
   where id = p_practice;

  if not coalesce(v_found, false) then
    return jsonb_build_object('ok', false, 'missing', true);
  end if;
  if v_stamp is distinct from p_expected_saved_at then
    return jsonb_build_object('ok', false, 'conflict', true, 'current_saved_at', v_stamp);
  end if;

  -- ── Rebuild the text from the stored text ──
  begin
    v_doc := v_stored::json;
  exception when others then
    v_doc := null;
  end;
  if v_doc is null or json_typeof(v_doc) <> 'object' then
    return jsonb_build_object('ok', false, 'mismatch', true);
  end if;

  select coalesce(jsonb_object_agg(o.op ->> 'k', o.op), '{}'::jsonb) into v_opmap
    from jsonb_array_elements(v_ops) o(op);

  for v_key, v_val in
    select s.key, s.value from json_each(v_doc) with ordinality s(key, value, ord) order by s.ord
  loop
    v_seen := v_seen || jsonb_build_object(v_key, true);
    v_op := v_opmap -> v_key;
    if v_op is null then
      v_piece := v_val::text;
    elsif v_op ? 'del' then
      continue;
    elsif v_op ? 'set' then
      v_piece := v_op ->> 'set';
    else
      if json_typeof(v_val) <> 'array' then
        return jsonb_build_object('ok', false, 'mismatch', true);
      end if;
      v_a := v_op -> 'a';
      v_trim := coalesce((v_a ->> 'trim')::bigint, 0);
      v_add := coalesce(v_a -> 'add', '[]'::jsonb);
      v_ins := coalesce(v_a -> 'ins', '[]'::jsonb);
      if coalesce(jsonb_array_length(v_a -> 'put'), 0) = 0
         and coalesce(jsonb_array_length(v_a -> 'del'), 0) = 0
         and jsonb_array_length(v_ins) = 0 then
        -- Trim and/or append only (the audit log, records added at the end): no id is read.
        select '[' || coalesce(string_agg(z.t, ',' order by z.g, z.o), '') || ']' into v_piece
          from (
            select 0 as g, e.ord as o, e.value::text as t
              from json_array_elements(v_val) with ordinality e(value, ord)
             where e.ord > v_trim
            union all
            select 1, x.ord, x.t
              from jsonb_array_elements_text(v_add) with ordinality x(t, ord)
          ) z;
      else
        select coalesce(jsonb_object_agg(p.e ->> 0, p.e -> 1), '{}'::jsonb) into v_putmap
          from jsonb_array_elements(coalesce(v_a -> 'put', '[]'::jsonb)) p(e);
        select coalesce(jsonb_object_agg(d.id, true), '{}'::jsonb) into v_delmap
          from jsonb_array_elements_text(coalesce(v_a -> 'del', '[]'::jsonb)) d(id);
        -- kept: the elements that stay, each id read once.
        with kept as materialized (
          select s.ord, s.id, coalesce(v_putmap ->> s.id, s.value::text) as t
            from (select e.ord, e.value, e.value ->> 'id' as id
                    from json_array_elements(v_val) with ordinality e(value, ord)
                   where e.ord > v_trim
                  offset 0) s
           where not coalesce(v_delmap ? s.id, false)
        ), ins as materialized (
          select i.ord, i.e ->> 0 as after_id, i.e ->> 1 as t
            from jsonb_array_elements(v_ins) with ordinality i(e, ord)
        )
        select '[' || coalesce(string_agg(z.t, ',' order by z.g, z.o, z.s), '') || ']' into v_piece
          from (
            select 0 as g, k.ord as o, 0::bigint as s, k.t from kept k
            union all
            select 0, 0, i.ord, i.t from ins i where i.after_id is null
            union all
            select 0, k.ord, i.ord, i.t from ins i join kept k on k.id = i.after_id
            union all
            select 1, x.ord, 0, x.t
              from jsonb_array_elements_text(v_add) with ordinality x(t, ord)
          ) z;
      end if;
    end if;
    v_pieces := v_pieces || (to_json(v_key)::text || ':' || v_piece);
  end loop;

  -- Keys the row does not have yet: appended in the client's (ops) order.
  for v_op in
    select o.op from jsonb_array_elements(v_ops) with ordinality o(op, ord)
     where o.op ? 'set' and not (v_seen ? (o.op ->> 'k'))
     order by o.ord
  loop
    v_pieces := v_pieces || (to_json(v_op ->> 'k')::text || ':' || (v_op ->> 'set'));
  end loop;

  v_new := '{' || array_to_string(v_pieces, ',') || '}';

  if octet_length(v_new) > 15000000 then
    raise exception 'invalid practice payload size' using errcode = '22023';
  end if;
  -- The checksum decides: anything but the client's exact text writes nothing.
  if encode(sha256(convert_to(v_new, 'UTF8')), 'hex') <> p_expected_sha256 then
    return jsonb_build_object('ok', false, 'mismatch', true);
  end if;
  begin
    v_check := v_new::jsonb;
  exception when others then
    raise exception 'practice payload must be valid JSON' using errcode = '22023';
  end;
  if jsonb_typeof(v_check) <> 'object' then
    raise exception 'practice payload must be a JSON object' using errcode = '22023';
  end if;

  -- ── Row lock + compare-and-swap again, then the write (as rs_save_practice_cas) ──
  v_found := false;
  select saved_at, true into v_stamp, v_found
    from public.radscheduler
   where id = p_practice
   for update;
  if not coalesce(v_found, false) then
    return jsonb_build_object('ok', false, 'conflict', true, 'current_saved_at', null);
  end if;
  if v_stamp is distinct from p_expected_saved_at then
    return jsonb_build_object('ok', false, 'conflict', true, 'current_saved_at', v_stamp);
  end if;

  update public.radscheduler
     set data = v_new
   where id = p_practice
     and saved_at is not distinct from p_expected_saved_at
  returning saved_at into v_saved;
  if not found then
    return jsonb_build_object('ok', false, 'conflict', true, 'current_saved_at', v_stamp);
  end if;

  return jsonb_build_object('ok', true, 'saved_at', v_saved);
end;
$function$;

revoke all on function public.rs_patch_practice_cas(text, jsonb, timestamp with time zone, text) from public, anon;
grant execute on function public.rs_patch_practice_cas(text, jsonb, timestamp with time zone, text) to authenticated, service_role;

comment on function public.rs_patch_practice_cas(text, jsonb, timestamp with time zone, text) is
  'Compare-and-swap save of a practice row from a patch: rebuilds the text from the stored text (untouched pieces verbatim) and writes it only when its sha256 equals p_expected_sha256. Same auth, compare-and-swap, row lock and conflict shape as rs_save_practice_cas.';
