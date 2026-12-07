import { NextResponse } from "next/server";
import { migrate, rowToApunte, sql } from "@/lib/db";
import { isIsoDay } from "@/lib/tz";
import { needDb, bad } from "@/lib/guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const miss = needDb();
  if (miss) return miss;
  const q = new URL(req.url).searchParams;
  const from = q.get("desde"), to = q.get("hasta");
  if (!isIsoDay(from) || !isIsoDay(to)) return bad("Fechas no válidas");
  const tipo = q.get("tipo");
  await migrate();
  const db = sql();
  const rows = tipo && ["venta", "compra", "gasto"].includes(tipo)
    ? await db`select * from apuntes where fecha between ${from} and ${to} and tipo = ${tipo} order by fecha desc, id desc limit 5000`
    : await db`select * from apuntes where fecha between ${from} and ${to} order by fecha desc, id desc limit 5000`;
  const [last] = await db`select cuando, resultado from sincronizaciones order by id desc limit 1`;
  return NextResponse.json({ ok: true, rows: rows.map(rowToApunte), lastSync: last ?? null });
}
