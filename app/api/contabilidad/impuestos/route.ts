import { NextResponse } from "next/server";
import { migrate, rowToApunte, sql } from "@/lib/db";
import { f69, m130, quarterRange } from "@/lib/taxes";
import { needDb, bad } from "@/lib/guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const miss = needDb();
  if (miss) return miss;
  const q = new URL(req.url).searchParams;
  const year = Number(q.get("anio"));
  const tri = Number(q.get("trimestre"));
  const pct = Math.min(30, Math.max(0, Number(q.get("pct130") ?? 20) || 20));
  if (!(year > 2000 && year < 2100) || ![1, 2, 3, 4].includes(tri)) return bad("Año o trimestre no válido");
  await migrate();
  const { from, to } = quarterRange(year, tri);
  const all = (await sql()`select * from apuntes where fecha between ${`${year}-01-01`} and ${to}`).map(rowToApunte);
  const quarter = all.filter((a) => a.fecha >= from);
  return NextResponse.json({
    ok: true,
    periodo: { year, tri, from, to },
    f69: f69(quarter),
    m130: m130(all, tri, year, pct),
    cuentas: {
      ventas: quarter.filter((a) => a.tipo === "venta").length,
      compras: quarter.filter((a) => a.tipo === "compra").length,
      gastos: quarter.filter((a) => a.tipo === "gasto").length,
      sinFactura: quarter.filter((a) => a.tipo !== "venta" && !a.archivo_url && a.origen !== "autonomos").length,
    },
  });
}
