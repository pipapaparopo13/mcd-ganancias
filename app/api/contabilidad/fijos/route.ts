import { NextResponse } from "next/server";
import { migrate, sql } from "@/lib/db";
import { syncLedger, todayDay } from "@/lib/ledger";
import { parseSettings } from "@/lib/settings";
import { isIsoDay } from "@/lib/tz";
import { needDb, bad } from "@/lib/guard";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET() {
  const miss = needDb();
  if (miss) return miss;
  await migrate();
  const rows = await sql()`select * from recurrentes order by activo desc, proveedor`;
  return NextResponse.json({
    ok: true,
    rows: rows.map((r) => ({ ...r, id: Number(r.id), base: Number(r.base), tipo_iva: Number(r.tipo_iva), desde: r.desde instanceof Date ? r.desde.toISOString().slice(0, 10) : String(r.desde).slice(0, 10) })),
  });
}

export async function POST(req: Request) {
  const miss = needDb();
  if (miss) return miss;
  await migrate();
  const b = await req.json().catch(() => ({}));
  const proveedor = String(b.proveedor || "").trim().slice(0, 120);
  const base = Number(String(b.base || "").replace(",", "."));
  const tipoIva = Number(String(b.tipo_iva ?? "21").replace(",", "."));
  const dia = Math.min(31, Math.max(1, Math.round(Number(b.dia) || 1)));
  const regimen = ["general", "isp", "sin_iva"].includes(b.regimen) ? b.regimen : "general";
  if (!proveedor || !(base > 0) || !(tipoIva >= 0 && tipoIva <= 21) || !isIsoDay(b.desde)) return bad("Revisa proveedor, base, IVA y fecha");
  await sql()`insert into recurrentes (proveedor, nif, concepto, base, tipo_iva, regimen, dia, desde)
    values (${proveedor}, ${String(b.nif || "").slice(0, 20) || null}, ${String(b.concepto || "").slice(0, 200) || null}, ${base}, ${tipoIva}, ${regimen}, ${dia}, ${b.desde})`;
  // Apunta ya los meses desde su inicio (del año en curso)
  const to = todayDay();
  const from = b.desde > `${to.slice(0, 4)}-01-01` ? b.desde : `${to.slice(0, 4)}-01-01`;
  if (from <= to) await syncLedger(from, to, parseSettings(null)).catch(() => {});
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const miss = needDb();
  if (miss) return miss;
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return bad("Falta el id");
  await migrate();
  await sql()`update recurrentes set activo = false where id = ${id}`;
  return NextResponse.json({ ok: true });
}
