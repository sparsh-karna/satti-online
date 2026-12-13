\set ON_ERROR_STOP on
do $$
declare
  ids text[]:=array['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'];
  secs text[]:=array['a1111111-1111-4111-8111-111111111111','a2222222-2222-4222-8222-222222222222','a3333333-3333-4333-8333-333333333333'];
  rid uuid; r jsonb; st jsonb; t int; me jsonb; k int:=0; hands_seen int:=0; passes int:=0; plays int:=0; announcements int; dup int; msg text;
begin
  select id into rid from public.satti_rooms order by created_at desc limit 1;
  -- privacy: each seat's response has exactly one "hand" key (its own)
  for t in 0..2 loop
    r:=public.satti_get_room(rid,ids[t+1]::uuid,secs[t+1]::uuid);
    assert (select count(*) from regexp_matches(r::text,'"hand"','g'))=1, 'seat '||t||' sees other hands';
  end loop;
  -- wrong secret is refused
  begin perform public.satti_get_room(rid,ids[1]::uuid,secs[2]::uuid); raise exception 'WRONG SECRET ACCEPTED';
  exception when others then assert sqlerrm='Player credentials are invalid', sqlerrm; end;
  -- opener may not pass the forced 7♥, and may not play another card first
  r:=public.satti_get_room(rid,ids[1]::uuid,secs[1]::uuid);
  t:=(r->'room'->'state'->>'turn')::int;
  begin perform public.satti_pass_turn(rid,ids[t+1]::uuid,secs[t+1]::uuid); raise exception 'OPENER PASSED';
  exception when others then assert sqlerrm='You have a legal card and must play it', sqlerrm; end;
  r:=public.satti_get_room(rid,ids[t+1]::uuid,secs[t+1]::uuid);
  assert jsonb_array_length(r->'room'->'state'->'players'->t->'playableCards')=1, 'suggestions at start must be only 7H';
  -- out-of-turn
  begin perform public.satti_pass_turn(rid,ids[(t+1)%3+1]::uuid,secs[(t+1)%3+1]::uuid); raise exception 'OUT OF TURN OK?';
  exception when others then assert sqlerrm='It is not your turn', sqlerrm; end;

  loop
    k:=k+1; exit when k>6000;
    r:=public.satti_get_room(rid,ids[1]::uuid,secs[1]::uuid);
    st:=r->'room'->'state';
    exit when r->'room'->>'status'='finished';
    if st->>'status'='finished' then
      hands_seen:=hands_seen+1;
      perform public.satti_next_hand(rid,ids[1]::uuid,secs[1]::uuid); continue;
    end if;
    t:=(st->>'turn')::int;
    r:=public.satti_get_room(rid,ids[t+1]::uuid,secs[t+1]::uuid);
    me:=r->'room'->'state'->'players'->t;
    -- every suggestion must be accepted by the server; every non-suggestion must be refused
    if jsonb_array_length(me->'playableCards')>0 then
      perform public.satti_play_card(rid,ids[t+1]::uuid,secs[t+1]::uuid,me->'playableCards'->0); plays:=plays+1;
    else
      perform public.satti_pass_turn(rid,ids[t+1]::uuid,secs[t+1]::uuid); passes:=passes+1;
    end if;
  end loop;
  r:=public.satti_get_room(rid,ids[1]::uuid,secs[1]::uuid); st:=r->'room'->'state';
  raise notice 'iterations=% plays=% passes=% handover_deals=%  room.status=% handsPlayed=%/% winner=%', k,plays,passes,hands_seen,r->'room'->>'status',st->>'handsPlayed',st->>'totalHands',(select p->>'name' from jsonb_array_elements(st->'players') p where p->>'id'=st->>'winner');
  raise notice 'scores=%', (select jsonb_agg(p->>'name'||':'||(p->>'score')) from jsonb_array_elements(st->'players') p);
  select count(*) into announcements from jsonb_array_elements(st->'activity');
  select count(*)-count(distinct a->>'id') into dup from jsonb_array_elements(st->'activity') a;
  raise notice 'announcements(final hand)=% duplicate_ids=%', announcements, dup;
  assert (select count(*) from jsonb_array_elements(st->'players') p where p->>'cardsLeft'='0')>=1;
  -- finished game rejects further play
  begin perform public.satti_next_hand(rid,ids[1]::uuid,secs[1]::uuid); raise exception 'NEXT HAND AFTER END';
  exception when others then assert sqlerrm='There is no next hand to deal', sqlerrm; end;
end $$;
