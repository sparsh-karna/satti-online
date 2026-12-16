import type { Deps, PState, Row, Store } from "./service";
// In-memory store for local testing: `MOCK_STORE=1 npm run dev` runs the whole game with no Supabase. Never used in production.
type G = typeof globalThis & { __cardroom?: Map<string, Row> };
const rows = ((globalThis as G).__cardroom ??= new Map<string, Row>());
let n = 0;
const store: Store = {
  async getById(id) { const r = rows.get(id); return r ? structuredClone(r) : null; },
  async getByCode(c) { const r = [...rows.values()].find(x => x.code === c); return r ? structuredClone(r) : null; },
  async insert(code: string, state: PState) { if ([...rows.values()].some(x => x.code === code)) return null; const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`; const r = { id, code, version: 1, state: structuredClone(state) }; rows.set(id, r); return structuredClone(r); },
  async update(id, v, state) { const r = rows.get(id); if (!r || r.version !== v) return null; const x = { ...r, version: v + 1, state: structuredClone(state) }; rows.set(id, x); return structuredClone(x); },
};
export const memDeps = (): Deps => ({ store, broadcast: async () => {} });
