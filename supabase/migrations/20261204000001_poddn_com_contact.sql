-- Moderation notices point appeals at the owned domain (poddn.com, was the placeholder poddn.app).
-- mod_act is otherwise identical to 20261203000002_safety_functions.sql; CREATE OR REPLACE keeps its grants.

create or replace function public.mod_act(
  p_action text, p_target_type text, p_target_id uuid, p_reason text default null, p_days integer default null
) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_mod uuid := public.require_moderator();
  v_subject uuid := public.content_subject(p_target_type, p_target_id);
  v_blurb public.blurbs;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_why text;
  v_days integer := greatest(1, least(coalesce(p_days, 7), 365));
  appeal constant text := ' If you think this is a mistake, email safety@poddn.com.';
begin
  if p_target_type not in ('blurb', 'comment', 'profile') then
    raise exception 'Unknown target type.' using errcode = '22023';
  end if;
  if v_subject is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
  v_why := coalesce(': ' || v_reason, '');
  if p_target_type = 'blurb' then select * into v_blurb from public.blurbs where id = p_target_id; end if;

  case p_action
    when 'dismiss' then
      null;

    when 'remove' then
      if p_target_type = 'blurb' then
        if v_blurb.status <> 'removed' then
          update public.blurbs set status = 'removed', removed_reason = 'moderator' || v_why where id = p_target_id;
          if v_blurb.audio_bucket = 'audio' and v_blurb.audio_path is not null then
            insert into public.jobs (type, blurb_id) values ('quarantine_audio', p_target_id);
          end if;
          update public.profiles set strikes = strikes + 1 where id = v_subject;
          perform public.notify_moderation(v_subject,
            'Your blurb' || coalesce(' “' || v_blurb.title || '”', '') || ' was removed for breaking the community guidelines' || v_why || '.' || appeal, p_target_id);
        end if;
      elsif p_target_type = 'comment' then
        update public.comments set hidden_at = now(), hidden_reason = 'moderator' || v_why where id = p_target_id and hidden_at is null;
        if found then
          update public.profiles set strikes = strikes + 1 where id = v_subject;
          perform public.notify_moderation(v_subject, 'Your comment was removed for breaking the community guidelines' || v_why || '.' || appeal);
        end if;
      else
        p_action := 'clear_profile';
      end if;

    when 'restore' then
      if p_target_type = 'blurb' then
        if v_blurb.status = 'removed' and v_blurb.removed_reason is distinct from 'author' and v_blurb.audio_path is not null then
          update public.blurbs set status = 'held', held_reason = 'restoring', removed_reason = null where id = p_target_id;
          insert into public.jobs (type, blurb_id) values ('publish_audio', p_target_id);
          perform public.notify_moderation(v_subject, 'Your blurb was reviewed again and restored.', p_target_id);
        else
          raise exception 'This blurb can’t be restored.' using errcode = '22023';
        end if;
      elsif p_target_type = 'comment' then
        update public.comments set hidden_at = null, hidden_reason = null where id = p_target_id;
        perform public.notify_moderation(v_subject, 'Your comment was reviewed again and restored.');
      else
        raise exception 'Profiles can’t be restored; edit them instead.' using errcode = '22023';
      end if;

    when 'approve' then
      if p_target_type <> 'blurb' or v_blurb.status <> 'held' then
        raise exception 'Only blurbs held for review can be approved.' using errcode = '22023';
      end if;
      update public.blurbs set held_reason = 'approved' where id = p_target_id;
      insert into public.jobs (type, blurb_id) values ('publish_audio', p_target_id);
      perform public.notify_moderation(v_subject, 'Your blurb was reviewed and is now live.', p_target_id);

    when 'warn' then
      update public.profiles set strikes = strikes + 1 where id = v_subject;
      perform public.notify_moderation(v_subject, 'Warning from the Poddn moderators' || v_why || '. Please review the community guidelines.');

    when 'suspend' then
      update public.profiles set suspended_until = now() + make_interval(days => v_days),
        suspension_reason = coalesce(v_reason, 'guidelines'), strikes = strikes + 1 where id = v_subject;
      perform public.notify_moderation(v_subject,
        'Your account is suspended for ' || v_days || ' day' || case when v_days = 1 then '' else 's' end || v_why || '.' || appeal);

    when 'ban' then
      update public.profiles set banned_at = now(), suspended_until = 'infinity',
        suspension_reason = coalesce(v_reason, 'guidelines') where id = v_subject;
      update public.blurbs set author_hidden = true where author_id = v_subject;
      delete from public.follows where follower_id = v_subject or followee_id = v_subject;
      update public.device_tokens set revoked_at = now() where user_id = v_subject and revoked_at is null;
      perform public.notify_moderation(v_subject, 'Your account was permanently suspended for breaking the community guidelines' || v_why || '.' || appeal);

    when 'unsuspend' then
      update public.profiles set suspended_until = null, banned_at = null, suspension_reason = null
        where id = v_subject and suspension_reason is distinct from 'age';
      update public.blurbs set author_hidden = false
        where author_id = v_subject and not exists (select 1 from public.profiles where id = v_subject and deleted_at is not null);
      perform public.notify_moderation(v_subject, 'Your account was reinstated.');

    when 'clear_profile' then
      null;

    else
      raise exception 'Unknown moderation action.' using errcode = '22023';
  end case;

  if p_action = 'clear_profile' then
    update public.profiles set bio = null, display_name = handle::text, avatar_url = null, strikes = strikes + 1 where id = v_subject;
    perform public.notify_moderation(v_subject, 'Parts of your profile were removed for breaking the community guidelines' || v_why || '.' || appeal);
  end if;

  update public.reports set
    status = case when p_action = 'dismiss' then 'dismissed' else 'actioned' end,
    resolved_at = now(), resolved_by = v_mod, action = p_action
  where status = 'open' and target_type = p_target_type and target_id = p_target_id;

  insert into public.mod_actions (moderator_id, action, target_type, target_id, subject_id, reason, details)
  values (v_mod, p_action, p_target_type, p_target_id, v_subject, v_reason,
    case when p_action = 'suspend' then jsonb_build_object('days', v_days) end);
  return jsonb_build_object('ok', true, 'action', p_action);
end $$;
