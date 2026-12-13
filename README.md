# Satti Online

Private-room Satti (Next.js + Supabase + Framer Motion). Round "poker table" layout, fanned hand, move suggestions, live CLEAR counters.

## Deploy (one-time setup, then every `git push` deploys)
1. **Supabase** → SQL Editor → paste and run `supabase/schema.sql` (safe to re-run; **re-run it whenever it changes**).
2. Supabase → Authentication → Providers → enable **Anonymous sign-ins** (needed for Realtime; without it the game still works via 2.5 s polling).
3. **Vercel** → import the GitHub repo → Environment Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
4. Push. Vercel runs `npm ci` + `npm run build`; no server needed. `.env.local` is git-ignored — never commit it.

## Rules
Suits open with their 7, then grow one rank down or up. First move of a game is the 7♥. A legal move is mandatory; pass only with none. First to empty their hand wins the hand; one hand per player; score = ranks left in hand; lowest total wins.
CLEAR = most cards of your hand you could place back-to-back (cards unlocked by your own earlier cards count).

## Security model
Hands live only in `satti_rooms` (no browser access). Browsers get their own hand through `satti_get_room(room, player, secret)`; Realtime carries only `satti_room_public` (names, card counts, CLEAR, board, turn, scores, announcements). All validation, CLEAR and legal-move lists are computed in PostgreSQL.

## Tests
- `npm test` — TypeScript reference logic (CLEAR, announcements).
- `tests/sql/` — run against a scratch Postgres to play full 3-hand games through the real RPCs (see header comments in the files).
- `npm run typecheck && npm run build`
