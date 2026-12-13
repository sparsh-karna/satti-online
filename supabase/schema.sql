-- Satti Online: run this entire file in the Supabase SQL Editor.
-- It is safe to run again when deploying schema updates.

-- Private source of truth. Opponents can never read this table directly.
create table if not exists public.satti_rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  host_id uuid not null,
  status text not null default 'waiting' check (status in ('waiting','playing','finished')),
  state jsonb not null,
  revision bigint not null default 1,
  created_at timestamptz not null default now()
);
alter table public.satti_rooms add column if not exists revision bigint not null default 1;

-- Guest IDs identify seats; separate secrets authorize access to a seat's hand.
create table if not exists public.satti_room_secrets (
  room_id uuid not null references public.satti_rooms(id) on delete cascade,
  player_id uuid not null,
  player_secret uuid not null,
  auth_user_id uuid,
  primary key (room_id, player_id)
);
alter table public.satti_room_secrets add column if not exists auth_user_id uuid;
create index if not exists satti_room_secrets_auth_idx
  on public.satti_room_secrets(auth_user_id,room_id);

-- The only table exposed to Realtime. Membership RLS prevents room enumeration.
-- Its state contains names, cardsLeft, CLEAR, turn, board, scores, handsPlayed, activity only.
create table if not exists public.satti_room_public (
  id uuid primary key references public.satti_rooms(id) on delete cascade,
  code text unique not null,
  host_id uuid not null,
  status text not null check (status in ('waiting','playing','finished')),
  revision bigint not null,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.satti_rooms enable row level security;
alter table public.satti_room_secrets enable row level security;
alter table public.satti_room_public enable row level security;
drop policy if exists "rooms can be read" on public.satti_rooms;
drop policy if exists "public room state can be read" on public.satti_room_public;
drop policy if exists "member can read room public" on public.satti_room_public;
create policy "member can read room public" on public.satti_room_public
  for select to anon, authenticated using (
    exists(
      select 1 from public.satti_room_secrets s
      where s.room_id = satti_room_public.id
      and s.auth_user_id = auth.uid()
    )
  );

revoke all on table public.satti_rooms from public, anon, authenticated;
revoke all on table public.satti_room_secrets from public, anon, authenticated;
revoke all on table public.satti_room_public from public, anon, authenticated;
grant select on table public.satti_room_public to anon, authenticated;

-- Remove the old RPC signatures, which trusted a public player UUID alone.
drop function if exists public.satti_create_room(text,uuid);
drop function if exists public.satti_join_room(text,text,uuid);
drop function if exists public.satti_start_game(uuid,uuid);
drop function if exists public.satti_play_card(uuid,uuid,jsonb);
drop function if exists public.satti_pass_turn(uuid,uuid);
drop function if exists public.satti_shuffle_deck(uuid,uuid,uuid);  -- removed: it corrupted the players array

-- CLEAR: simulate both ends of every suit on copied rank arrays.
-- Neither the actual hand nor board is changed by this function.
create or replace function public.satti_clear_count(p_hand jsonb,p_board jsonb)
returns integer language plpgsql immutable set search_path=public as $$
declare
  v_suit text;
  v_ranks integer[];
  v_row jsonb;
  v_low integer;
  v_high integer;
  v_added boolean;
  v_clear integer := 0;
begin
  foreach v_suit in array array['S','H','D','C'] loop
    select coalesce(array_agg((c->>'rank')::integer),'{}'::integer[])
      into v_ranks
      from jsonb_array_elements(coalesce(p_hand,'[]'::jsonb)) c
      where c->>'suit'=v_suit;
    v_row:=coalesce(p_board->v_suit,'[]'::jsonb);

    if jsonb_array_length(v_row)=0 then
      if not 7=any(v_ranks) then continue; end if;
      v_low:=7;
      v_high:=7;
      v_clear:=v_clear+1;
      v_ranks:=array_remove(v_ranks,7);
    else
      select min((c->>'rank')::integer),max((c->>'rank')::integer)
        into v_low,v_high from jsonb_array_elements(v_row) c;
    end if;

    loop
      v_added:=false;
      if v_low>1 and (v_low-1)=any(v_ranks) then
        v_ranks:=array_remove(v_ranks,v_low-1);
        v_low:=v_low-1;
        v_clear:=v_clear+1;
        v_added:=true;
      end if;
      if v_high<13 and (v_high+1)=any(v_ranks) then
        v_ranks:=array_remove(v_ranks,v_high+1);
        v_high:=v_high+1;
        v_clear:=v_clear+1;
        v_added:=true;
      end if;
      exit when not v_added;
    end loop;
  end loop;
  return v_clear;
end $$;

-- Server-authoritative suggestions returned only for the requesting seat.
create or replace function public.satti_playable_cards(p_hand jsonb,p_board jsonb)
returns jsonb language sql immutable set search_path=public as $$
  select coalesce(jsonb_agg(c order by h.ord),'[]'::jsonb)
  from jsonb_array_elements(coalesce(p_hand,'[]'::jsonb)) with ordinality h(c,ord)
  where (
    (c->>'rank')::integer=7
    and jsonb_array_length(coalesce(p_board->(c->>'suit'),'[]'::jsonb))=0
  ) or (
    jsonb_array_length(coalesce(p_board->(c->>'suit'),'[]'::jsonb))>0
    and (
      (c->>'rank')::integer=(
        select min((z->>'rank')::integer)
        from jsonb_array_elements(p_board->(c->>'suit')) z
      )-1
      or (c->>'rank')::integer=(
        select max((z->>'rank')::integer)
        from jsonb_array_elements(p_board->(c->>'suit')) z
      )+1
    )
  );
$$;

create or replace function public.satti_legal_cards(p_state jsonb,p_hand jsonb)
returns jsonb language sql immutable set search_path=public as $$
  select case when coalesce((p_state->>'mustPlaySevenHearts')::boolean,false)
    then coalesce((select jsonb_agg(c) from jsonb_array_elements(coalesce(p_hand,'[]'::jsonb)) c
                   where c->>'suit'='H' and (c->>'rank')::integer=7),'[]'::jsonb)
    else public.satti_playable_cards(p_hand,p_state->'board') end;
$$;

-- Deal a fresh hand to every seat; returns {players, turn}. Scores are kept.
create or replace function public.satti_deal(p_players jsonb)
returns jsonb language plpgsql volatile set search_path=public as $$
declare v_deck jsonb; v_hand jsonb; v_players jsonb:=p_players; v_turn integer:=0; i integer; n integer:=jsonb_array_length(p_players);
begin
  select jsonb_agg(jsonb_build_object('suit',s,'rank',r) order by random()) into v_deck
  from unnest(array['S','H','D','C']) s cross join generate_series(1,13) r;
  for i in 0..n-1 loop
    select coalesce(jsonb_agg(x order by ord),'[]'::jsonb) into v_hand
    from jsonb_array_elements(v_deck) with ordinality a(x,ord) where (ord-1)%n=i;
    v_players:=jsonb_set(v_players,array[i::text,'hand'],v_hand);
    if exists(select 1 from jsonb_array_elements(v_hand) c where c->>'suit'='H' and (c->>'rank')::integer=7) then v_turn:=i; end if;
  end loop;
  return jsonb_build_object('players',v_players,'turn',v_turn);
end $$;

-- Score calculation: sum of card ranks (A=1, 2-10=face, J=11, Q=12, K=13)
create or replace function public.satti_hand_score(p_hand jsonb)
returns integer language sql immutable set search_path=public as $$
  select coalesce(sum((c->>'rank')::integer),0)
  from jsonb_array_elements(coalesce(p_hand,'[]'::jsonb)) c;
$$;

create or replace function public.satti_public_state(p_state jsonb)
returns jsonb language plpgsql immutable set search_path=public as $$
declare v_players jsonb;
begin
  select jsonb_agg(
    jsonb_build_object(
      'id',p.player->>'id',
      'name',p.player->>'name',
      'cardsLeft',jsonb_array_length(coalesce(p.player->'hand','[]'::jsonb)),
      'clear',public.satti_clear_count(p.player->'hand',p_state->'board'),
      'score',coalesce((p.player->>'score')::integer,0)
    ) order by p.ord
  ) into v_players
  from jsonb_array_elements(p_state->'players') with ordinality p(player,ord);

  return jsonb_build_object(
    'status',p_state->>'status',
    'players',v_players,
    'board',p_state->'board',
    'turn',(p_state->>'turn')::integer,
    'winner',coalesce(p_state->'winner','null'::jsonb),
    'lastMove',coalesce(p_state->'lastMove','null'::jsonb),
    'activity',coalesce(p_state->'activity','[]'::jsonb),
    'handsPlayed',coalesce((p_state->>'handsPlayed')::integer,0),
    'totalHands',coalesce((p_state->>'totalHands')::integer,0),
    'mustPlaySevenHearts',coalesce((p_state->>'mustPlaySevenHearts')::boolean,false)
  );
end $$;

create or replace function public.satti_assert_player(
  p_room_id uuid,p_player_id uuid,p_player_secret uuid
) returns void language plpgsql security definer set search_path=public as $$
begin
  update public.satti_room_secrets
     set auth_user_id=coalesce(auth.uid(),auth_user_id)
   where room_id=p_room_id and player_id=p_player_id and player_secret=p_player_secret;
  if not found then raise exception 'Player credentials are invalid'; end if;
end $$;

-- Append one announcement per changed CLEAR value at three cards or fewer.
-- Suppress announcements when a player has 0 cards (won) or the game is finished.
create or replace function public.satti_with_announcements(p_state jsonb,p_revision bigint)
returns jsonb language plpgsql immutable set search_path=public as $$
declare
  v_player jsonb;
  v_cards integer;
  v_clear integer;
  v_previous integer;
  v_player_id text;
  v_announced jsonb:=coalesce(p_state->'announcedClear','{}'::jsonb);
  v_activity jsonb:=coalesce(p_state->'activity','[]'::jsonb);
  v_finished boolean:=(p_state->>'status')='finished';
begin
  for v_player in select value from jsonb_array_elements(p_state->'players') loop
    v_cards:=jsonb_array_length(coalesce(v_player->'hand','[]'::jsonb));
    v_clear:=public.satti_clear_count(v_player->'hand',p_state->'board');
    v_player_id:=v_player->>'id';
    v_previous:=coalesce((v_announced->>v_player_id)::integer,-1);

    if v_cards>0 and v_cards<=3 and not v_finished and v_previous<>v_clear then
      v_activity:=v_activity||jsonb_build_array(jsonb_build_object(
        'id',p_revision::text||':'||v_player_id||':'||v_clear::text,
        'playerId',v_player_id,
        'clear',v_clear,
        'text',upper(v_player->>'name')||' HAS '||v_clear::text||' CARD'||case when v_clear=1 then '' else 'S' end||' CLEAR!',
        'revision',p_revision
      ));
      v_announced:=jsonb_set(v_announced,array[v_player_id],to_jsonb(v_clear));
    end if;
  end loop;

  return jsonb_set(jsonb_set(p_state,'{announcedClear}',v_announced),'{activity}',v_activity);
end $$;

create or replace function public.satti_refresh_public(p_room_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_room public.satti_rooms;
begin
  select * into v_room from public.satti_rooms where id=p_room_id;
  if not found then return; end if;
  insert into public.satti_room_public(id,code,host_id,status,revision,state,updated_at)
  values(
    v_room.id,v_room.code,v_room.host_id,v_room.status,v_room.revision,
    public.satti_public_state(v_room.state),now()
  )
  on conflict(id) do update set
    code=excluded.code,
    host_id=excluded.host_id,
    status=excluded.status,
    revision=excluded.revision,
    state=excluded.state,
    updated_at=excluded.updated_at;
end $$;

-- Full room response is sanitized per seat: only the requester receives hand
-- and playableCards. The private announcedClear map and every other hand stay out.
create or replace function public.satti_get_room(
  p_room_id uuid,p_player_id uuid,p_player_secret uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_room public.satti_rooms;
  v_state jsonb;
  v_players jsonb;
  v_private_player jsonb;
  i integer;
begin
  select * into v_room from public.satti_rooms where id=p_room_id;
  if not found then raise exception 'Room not found'; end if;
  perform public.satti_assert_player(p_room_id,p_player_id,p_player_secret);

  v_state:=public.satti_public_state(v_room.state);
  v_players:=v_state->'players';
  for i in 0..jsonb_array_length(v_players)-1 loop
    if v_players->i->>'id'=p_player_id::text then
      v_private_player:=v_room.state->'players'->i;
      v_players:=jsonb_set(v_players,array[i::text],
        (v_players->i)||jsonb_build_object(
          'hand',v_private_player->'hand',
          'playableCards',case when v_room.state->>'status'='playing' then public.satti_legal_cards(v_room.state,v_private_player->'hand') else '[]'::jsonb end
        )
      );
    end if;
  end loop;
  v_state:=jsonb_set(v_state,'{players}',v_players);

  return jsonb_build_object('room',jsonb_build_object(
    'id',v_room.id,
    'code',v_room.code,
    'host_id',v_room.host_id,
    'status',v_room.status,
    'revision',v_room.revision,
    'state',v_state
  ));
end $$;

create or replace function public.satti_create_room(
  p_name text,p_player_id uuid,p_player_secret uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_room public.satti_rooms; v_code text;
begin
  if length(trim(p_name)) not between 1 and 18 then raise exception 'Name must be 1–18 characters'; end if;
  v_code:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  insert into public.satti_rooms(code,host_id,state)
  values(v_code,p_player_id,jsonb_build_object(
    'status','lobby',
    'players',jsonb_build_array(jsonb_build_object('id',p_player_id,'name',trim(p_name),'hand','[]'::jsonb,'score',0)),
    'board',jsonb_build_object('S','[]'::jsonb,'H','[]'::jsonb,'D','[]'::jsonb,'C','[]'::jsonb),
    'turn',0,'winner',null,'lastMove',null,'activity','[]'::jsonb,'announcedClear','{}'::jsonb,
    'handsPlayed',0,'totalHands',0,'mustPlaySevenHearts',false
  )) returning * into v_room;
  insert into public.satti_room_secrets(room_id,player_id,player_secret,auth_user_id)
  values(v_room.id,p_player_id,p_player_secret,auth.uid());
  perform public.satti_refresh_public(v_room.id);
  return public.satti_get_room(v_room.id,p_player_id,p_player_secret);
end $$;

create or replace function public.satti_join_room(
  p_code text,p_name text,p_player_id uuid,p_player_secret uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_room public.satti_rooms; v_players jsonb;
begin
  select * into v_room from public.satti_rooms where code=upper(trim(p_code)) for update;
  if not found then raise exception 'Room not found'; end if;
  v_players:=v_room.state->'players';

  if exists(select 1 from jsonb_array_elements(v_players) p where p->>'id'=p_player_id::text) then
    perform public.satti_assert_player(v_room.id,p_player_id,p_player_secret);
    return public.satti_get_room(v_room.id,p_player_id,p_player_secret);
  end if;
  if v_room.status<>'waiting' then raise exception 'This game has already started'; end if;
  if jsonb_array_length(v_players)>=6 then raise exception 'This table is full (maximum 6 players)'; end if;
  if length(trim(p_name)) not between 1 and 18 then raise exception 'Name must be 1–18 characters'; end if;

  v_players:=v_players||jsonb_build_array(jsonb_build_object(
    'id',p_player_id,'name',trim(p_name),'hand','[]'::jsonb,'score',0
  ));
  update public.satti_rooms
    set state=jsonb_set(state,'{players}',v_players),revision=revision+1
    where id=v_room.id returning * into v_room;
  insert into public.satti_room_secrets(room_id,player_id,player_secret,auth_user_id)
  values(v_room.id,p_player_id,p_player_secret,auth.uid());
  perform public.satti_refresh_public(v_room.id);
  return public.satti_get_room(v_room.id,p_player_id,p_player_secret);
end $$;


create or replace function public.satti_start_game(
  p_room_id uuid,p_player_id uuid,p_player_secret uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_room public.satti_rooms; v_deal jsonb; v_state jsonb; v_revision bigint; n integer;
begin
  select * into v_room from public.satti_rooms where id=p_room_id for update;
  if not found then raise exception 'Room not found'; end if;
  perform public.satti_assert_player(p_room_id,p_player_id,p_player_secret);
  if v_room.host_id<>p_player_id then raise exception 'Only the host can start this game'; end if;
  if v_room.status<>'waiting' then raise exception 'Game has already started'; end if;
  n:=jsonb_array_length(v_room.state->'players');
  if n<2 then raise exception 'At least 2 players are required'; end if;
  v_deal:=public.satti_deal(v_room.state->'players');
  v_revision:=v_room.revision+1;
  v_state:=jsonb_build_object(
    'status','playing','players',v_deal->'players',
    'board',jsonb_build_object('S','[]'::jsonb,'H','[]'::jsonb,'D','[]'::jsonb,'C','[]'::jsonb),
    'turn',(v_deal->>'turn')::integer,'winner',null,'lastMove',null,'activity','[]'::jsonb,'announcedClear','{}'::jsonb,
    'handsPlayed',0,'totalHands',n,'mustPlaySevenHearts',true);
  update public.satti_rooms set status='playing',state=v_state,revision=v_revision
    where id=p_room_id returning * into v_room;
  perform public.satti_refresh_public(v_room.id);
  return public.satti_get_room(v_room.id,p_player_id,p_player_secret);
end $$;

-- Host deals the next hand after a hand ends (scores carry over).
create or replace function public.satti_next_hand(
  p_room_id uuid,p_player_id uuid,p_player_secret uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_room public.satti_rooms; v_deal jsonb; v_state jsonb; v_revision bigint;
begin
  select * into v_room from public.satti_rooms where id=p_room_id for update;
  if not found then raise exception 'Room not found'; end if;
  perform public.satti_assert_player(p_room_id,p_player_id,p_player_secret);
  if v_room.host_id<>p_player_id then raise exception 'Only the host can deal the next hand'; end if;
  if v_room.status<>'playing' or v_room.state->>'status'<>'finished'
     or (v_room.state->>'handsPlayed')::integer>=(v_room.state->>'totalHands')::integer then
    raise exception 'There is no next hand to deal';
  end if;
  v_deal:=public.satti_deal(v_room.state->'players');
  v_revision:=v_room.revision+1;
  v_state:=v_room.state||jsonb_build_object(
    'status','playing','players',v_deal->'players',
    'board',jsonb_build_object('S','[]'::jsonb,'H','[]'::jsonb,'D','[]'::jsonb,'C','[]'::jsonb),
    'turn',(v_deal->>'turn')::integer,'winner',null,'lastMove',null,'announcedClear','{}'::jsonb,
    'mustPlaySevenHearts',true);
  update public.satti_rooms set state=v_state,revision=v_revision where id=p_room_id returning * into v_room;
  perform public.satti_refresh_public(v_room.id);
  return public.satti_get_room(v_room.id,p_player_id,p_player_secret);
end $$;

create or replace function public.satti_play_card(
  p_room_id uuid,p_player_id uuid,p_player_secret uuid,p_card jsonb
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_room public.satti_rooms;
  v_state jsonb;
  v_players jsonb;
  v_board jsonb;
  v_hand jsonb;
  v_idx integer;
  v_s text;
  v_r integer;
  v_row jsonb;
  v_min integer;
  v_max integer;
  v_newhand jsonb;
  v_next integer;
  v_count integer;
  v_winner text;
  v_revision bigint;
  v_hands_played integer;
  v_total_hands integer;
  v_must_play_7h boolean;
  v_score integer;
  i integer;
begin
  select * into v_room from public.satti_rooms where id=p_room_id for update;
  if not found or v_room.status<>'playing' or v_room.state->>'status'<>'playing' then raise exception 'Game is not in progress'; end if;
  perform public.satti_assert_player(p_room_id,p_player_id,p_player_secret);

  v_state:=v_room.state;
  v_hands_played:=coalesce((v_state->>'handsPlayed')::integer,0);
  v_total_hands:=coalesce((v_state->>'totalHands')::integer,jsonb_array_length(v_state->'players'));
  v_players:=v_state->'players';
  v_idx:=(v_state->>'turn')::integer;
  if v_players->v_idx->>'id'<>p_player_id::text then raise exception 'It is not your turn'; end if;

  v_s:=p_card->>'suit';
  if v_s not in ('S','H','D','C') then raise exception 'Invalid card'; end if;
  v_r:=(p_card->>'rank')::integer;
  if v_r not between 1 and 13 then raise exception 'Invalid card'; end if;
  v_hand:=v_players->v_idx->'hand';
  if not exists(
    select 1 from jsonb_array_elements(v_hand) c
    where c->>'suit'=v_s and (c->>'rank')::integer=v_r
  ) then raise exception 'That card is not in your hand'; end if;

  -- Rule: First move of the game must be 7 of Hearts
  v_must_play_7h:=coalesce((v_state->>'mustPlaySevenHearts')::boolean,false);
  if v_must_play_7h then
    if not (v_s='H' and v_r=7) then
      raise exception 'First move must be the 7 of Hearts';
    end if;
    v_state:=jsonb_set(v_state,'{mustPlaySevenHearts}','false'::jsonb);
  end if;

  v_board:=v_state->'board';
  v_row:=coalesce(v_board->v_s,'[]'::jsonb);
  select min((x->>'rank')::integer),max((x->>'rank')::integer)
    into v_min,v_max from jsonb_array_elements(v_row) x;
  if not (
    (v_r=7 and jsonb_array_length(v_row)=0)
    or (jsonb_array_length(v_row)>0 and (v_r=v_min-1 or v_r=v_max+1))
  ) then raise exception 'That card cannot be placed yet'; end if;

  -- Every accepted play is legal, preserving the mandatory-play rule.
  select coalesce(jsonb_agg(c order by h.ord),'[]'::jsonb) into v_newhand
  from jsonb_array_elements(v_hand) with ordinality h(c,ord)
  where not (c->>'suit'=v_s and (c->>'rank')::integer=v_r);
  v_players:=jsonb_set(v_players,array[v_idx::text,'hand'],v_newhand);
  v_board:=jsonb_set(v_board,array[v_s],v_row||jsonb_build_array(
    jsonb_build_object('suit',v_s,'rank',v_r)
  ));
  v_count:=jsonb_array_length(v_newhand);
  v_next:=(v_idx+1)%jsonb_array_length(v_players);
  v_revision:=v_room.revision+1;

  v_state:=jsonb_set(v_state,'{players}',v_players);
  v_state:=jsonb_set(v_state,'{board}',v_board);
  v_state:=jsonb_set(v_state,'{turn}',to_jsonb(v_next));
  v_state:=jsonb_set(v_state,'{lastMove}',jsonb_build_object(
    'playerId',p_player_id,'card',jsonb_build_object('suit',v_s,'rank',v_r)
  ));
  if v_count=0 then
    v_winner:=p_player_id::text;
    v_state:=jsonb_set(v_state,'{status}','"finished"'::jsonb);
    v_state:=jsonb_set(v_state,'{winner}',to_jsonb(v_winner));
    
    -- Calculate scores for this hand
    v_hands_played:=v_hands_played+1;
    
    -- Update scores for all players
    for i in 0..jsonb_array_length(v_players)-1 loop
      v_hand:=v_players->i->'hand';
      v_score:=public.satti_hand_score(v_hand);
      v_players:=jsonb_set(v_players,array[i::text,'score'],
        to_jsonb(coalesce((v_players->i->>'score')::integer,0)+v_score));
    end loop;
    
    v_state:=jsonb_set(v_state,'{players}',v_players);
    v_state:=jsonb_set(v_state,'{handsPlayed}',to_jsonb(v_hands_played));
    
    if v_hands_played>=v_total_hands then
      -- Game complete - determine overall winner (lowest score)
      v_winner:=(select p.player->>'id'
        from jsonb_array_elements(v_players) with ordinality p(player,ord)
        order by coalesce((p.player->>'score')::integer,0) asc, ord asc
        limit 1);
      v_state:=jsonb_set(v_state,'{winner}',to_jsonb(v_winner));
      v_state:=jsonb_set(v_state,'{status}','"finished"'::jsonb);
    end if;
  end if;

  -- Recompute and announce CLEAR for every player after each successful move.
  v_state:=public.satti_with_announcements(v_state,v_revision);
  update public.satti_rooms set
    status=case when v_count>0 or v_hands_played<v_total_hands then 'playing' else 'finished' end,
    state=v_state,
    revision=v_revision
  where id=p_room_id returning * into v_room;
  perform public.satti_refresh_public(v_room.id);
  return public.satti_get_room(v_room.id,p_player_id,p_player_secret);
end $$;

create or replace function public.satti_pass_turn(
  p_room_id uuid,p_player_id uuid,p_player_secret uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_room public.satti_rooms;
  v_state jsonb;
  v_players jsonb;
  v_board jsonb;
  v_hand jsonb;
  v_idx integer;
  v_legal boolean;
  v_next integer;
  v_revision bigint;
begin
  select * into v_room from public.satti_rooms where id=p_room_id for update;
  if not found or v_room.status<>'playing' or v_room.state->>'status'<>'playing' then raise exception 'Game is not in progress'; end if;
  perform public.satti_assert_player(p_room_id,p_player_id,p_player_secret);

  v_state:=v_room.state;
  v_players:=v_state->'players';
  v_idx:=(v_state->>'turn')::integer;
  if v_players->v_idx->>'id'<>p_player_id::text then raise exception 'It is not your turn'; end if;
  v_hand:=v_players->v_idx->'hand';
  v_board:=v_state->'board';
  v_legal:=jsonb_array_length(public.satti_legal_cards(v_state,v_hand))>0;
  if v_legal then raise exception 'You have a legal card and must play it'; end if;

  v_next:=(v_idx+1)%jsonb_array_length(v_players);
  v_revision:=v_room.revision+1;
  update public.satti_rooms
    set state=jsonb_set(state,'{turn}',to_jsonb(v_next)),revision=v_revision
    where id=p_room_id returning * into v_room;
  perform public.satti_refresh_public(v_room.id);
  return public.satti_get_room(v_room.id,p_player_id,p_player_secret);
end $$;

-- Populate sanitized rows for rooms created by an earlier schema version.
select public.satti_refresh_public(id) from public.satti_rooms;

-- Only sanitized public state is published over Realtime.
do $$ begin
  if exists(
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='satti_rooms'
  ) then
    alter publication supabase_realtime drop table public.satti_rooms;
  end if;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.satti_room_public;
exception when duplicate_object then null;
end $$;

-- Helpers cannot be called directly by browser roles.
revoke all on function public.satti_clear_count(jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.satti_playable_cards(jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.satti_public_state(jsonb) from public, anon, authenticated;
revoke all on function public.satti_assert_player(uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.satti_with_announcements(jsonb,bigint) from public, anon, authenticated;
revoke all on function public.satti_refresh_public(uuid) from public, anon, authenticated;
revoke all on function public.satti_hand_score(jsonb) from public, anon, authenticated;
revoke all on function public.satti_legal_cards(jsonb,jsonb) from public, anon, authenticated;
revoke all on function public.satti_deal(jsonb) from public, anon, authenticated;
revoke all on function public.satti_next_hand(uuid,uuid,uuid) from public, anon, authenticated;

revoke all on function public.satti_get_room(uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.satti_create_room(text,uuid,uuid) from public, anon, authenticated;
revoke all on function public.satti_join_room(text,text,uuid,uuid) from public, anon, authenticated;
revoke all on function public.satti_start_game(uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.satti_play_card(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
revoke all on function public.satti_pass_turn(uuid,uuid,uuid) from public, anon, authenticated;

grant execute on function public.satti_get_room(uuid,uuid,uuid) to anon, authenticated;
grant execute on function public.satti_create_room(text,uuid,uuid) to anon, authenticated;
grant execute on function public.satti_join_room(text,text,uuid,uuid) to anon, authenticated;
grant execute on function public.satti_start_game(uuid,uuid,uuid) to anon, authenticated;
grant execute on function public.satti_play_card(uuid,uuid,uuid,jsonb) to anon, authenticated;
grant execute on function public.satti_pass_turn(uuid,uuid,uuid) to anon, authenticated;
grant execute on function public.satti_next_hand(uuid,uuid,uuid) to anon, authenticated;
