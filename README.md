# Cardroom — card games with friends (Satti + 3-2-5)

Next.js 15 + Supabase. Game logic runs server-side in `/api/game` (`lib/engine/*`); players only ever receive their own hand.

## Setup
1. Supabase SQL editor: run `supabase/platform.sql` (creates the private `platform_games` table).
2. Env vars (Vercel + `.env.local`):
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server only, never `NEXT_PUBLIC_`)
3. `git push` → Vercel deploys.

## Features
Games: Satti, 3-2-5, Texas Hold'em, Pineapple, Fruit (poker tables seat 2-8; Fruit 2-7; host picks blinds and buy-in in the lobby).
Bots (easy/medium/hard) in any game, optional turn timer (host sets it in the lobby; on timeout the server auto-plays), dealing animation, scoreboard, how-to guides.

## Dev
`npm run dev` · `npm test` · `MOCK_STORE=1 npm run dev` (in-memory, no Supabase) · `N=100 npx tsx scripts/bot-tournament.ts`
