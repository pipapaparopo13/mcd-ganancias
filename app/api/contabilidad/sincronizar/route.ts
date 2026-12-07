import { NextResponse } from "next/server";
import { syncLedger, todayDay } from "@/lib/ledger";
import { parseSettings } from "@/lib/settings";
import { isIsoDay, addDays } from "@/lib/tz";
import { needDb, bad } from "@/lib/guard";
import { clearCache } from "@/lib/cache";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// POST desde el panel (con sesión). GET para el cron diario de Vercel (con CRON_SECRET).
export async function POST(req: Request) {
  const miss = needDb();
  if (miss) return miss;
  const b = await req.json().catch(() => ({}));
  const from = isIsoDay(b.desde) ? b.desde : `${todayDay().slice(0, 4)}-01-01`;
  const to = isIsoDay(b.hasta) ? b.hasta : todayDay();
  if (from > to) return bad("Fechas al revés");
  clearCache();
  const s = parseSettings(b.ajustes);
  const res = await syncLedger(from, to, s);
  return NextResponse.json({ ok: true, ...res });
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return bad("No autorizado", 401);
  const miss = needDb();
  if (miss) return miss;
  const to = todayDay();
  // Cada noche repasa los últimos 45 días (pedidos que se cancelan o devuelven tarde)
  const res = await syncLedger(addDays(to, -45), to, parseSettings(null));
  return NextResponse.json({ ok: true, ...res });
}
