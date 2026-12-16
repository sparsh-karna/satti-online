import { NextResponse } from "next/server";
import { handle } from "@/lib/engine/service";
import { supabaseDeps } from "@/lib/engine/store";
import { memDeps } from "@/lib/engine/memstore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const h = { "Cache-Control": "no-store" };
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: h }); }
  try {
    const r = await handle(process.env.MOCK_STORE === "1" ? memDeps() : supabaseDeps(), body);
    return NextResponse.json(r.body, { status: r.status, headers: h });
  } catch (e) {
    console.error("game api error", e);
    const m = e instanceof Error && e.message.startsWith("Server is missing") ? e.message : "Server error. Please try again.";
    return NextResponse.json({ error: m }, { status: 500, headers: h });
  }
}
