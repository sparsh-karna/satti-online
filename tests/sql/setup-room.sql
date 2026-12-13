\set ON_ERROR_STOP on
set request.uid='aaaaaaaa-0000-4000-8000-000000000001';
create temp table ctx(k text primary key, v jsonb);
-- 3 players
insert into ctx select 'r', public.satti_create_room('Sparsh','11111111-1111-4111-8111-111111111111','a1111111-1111-4111-8111-111111111111');
select public.satti_join_room((select v->'room'->>'code' from ctx where k='r'),'Ann','22222222-2222-4222-8222-222222222222','a2222222-2222-4222-8222-222222222222') is not null as joined2;
select public.satti_join_room((select v->'room'->>'code' from ctx where k='r'),'Bo','33333333-3333-4333-8333-333333333333','a3333333-3333-4333-8333-333333333333') is not null as joined3;
select public.satti_start_game((select (v->'room'->>'id')::uuid from ctx where k='r'),'11111111-1111-4111-8111-111111111111','a1111111-1111-4111-8111-111111111111')->'room'->>'revision' as rev_after_start;
-- privacy: public table must contain no hands; get_room for seat 2 must not contain others' hands
select (select count(*) from public.satti_room_public where state::text like '%"hand"%') as public_rows_with_hand;
