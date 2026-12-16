import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Deps, PState, Row, Store } from "./service";

const T = "platform_games";
function env() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Server is missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (add them in Vercel → Settings → Environment Variables).");
  return { url, key };
}
let admin: SupabaseClient | null = null;
const db = () => admin ??= createClient(env().url, env().key, { auth: { persistSession: false, autoRefreshToken: false } });
type R = { id: string; code: string; version: number; state: PState };
const row = (r: R): Row => ({ id: r.id, code: r.code, version: r.version, state: r.state });
const COLS = "id,code,version,state";

const store: Store = {
  async getById(id) { const { data, error } = await db().from(T).select(COLS).eq("id", id).maybeSingle(); if (error) throw error; return data ? row(data as R) : null; },
  async getByCode(code) { const { data, error } = await db().from(T).select(COLS).eq("code", code).maybeSingle(); if (error) throw error; return data ? row(data as R) : null; },
  async insert(code, state) {
    const { data, error } = await db().from(T).insert({ code, state, status: state.status, version: 1 }).select(COLS).single();
    if (error) { if (error.code === "23505") return null; throw error; }
    return row(data as R);
  },
  async update(id, expected, state) {
    const { data, error } = await db().from(T).update({ state, status: state.status, version: expected + 1, updated_at: new Date().toISOString() })
      .eq("id", id).eq("version", expected).select(COLS).maybeSingle();
    if (error) throw error; return data ? row(data as R) : null;
  },
};
/** Supabase Realtime Broadcast (REST). Payload is just a version nudge; every client then fetches its own private view. */
async function broadcast(roomId: string, version: number) {
  const { url, key } = env();
  await fetch(`${url}/realtime/v1/api/broadcast`, { method: "POST", signal: AbortSignal.timeout(3000),
    headers: { "content-type": "application/json", apikey: key, authorization: `Bearer ${key}` },
    body: JSON.stringify({ messages: [{ topic: `room-${roomId}`, event: "v", payload: { version }, private: false }] }) });
}
export const supabaseDeps = (): Deps => ({ store, broadcast });
