import { NextResponse } from "next/server";
import { migrate, rowToApunte, sql } from "@/lib/db";
import { resumenAnual } from "@/lib/taxes";
import { needDb, bad } from "@/lib/guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const miss = needDb();
  if (miss) return miss;
  const q = new URL(req.url).searchParams;
  const year = Number(q.get("anio"));
  const pct = Math.min(30, Math.max(0, Number(q.get("pct130") ?? 0) || 0));
  if (!(year > 2000 && year < 2100)) return bad("Año no válido");
  await migrate();
  const rows = (await sql()`select * from apuntes where fecha between ${`${year}-01-01`} and ${`${year}-12-31`}`).map(rowToApunte);
  return NextResponse.json({ ok: true, ...resumenAnual(rows, year, pct) });
}
