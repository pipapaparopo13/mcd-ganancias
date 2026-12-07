import { migrate, rowToApunte, sql } from "@/lib/db";
import { isIsoDay } from "@/lib/tz";
import { needDb, bad } from "@/lib/guard";

export const dynamic = "force-dynamic";

// Libro registro en CSV (abre en Excel), con punto y coma y coma decimal.
export async function GET(req: Request) {
  const miss = needDb();
  if (miss) return miss;
  const q = new URL(req.url).searchParams;
  const from = q.get("desde"), to = q.get("hasta");
  if (!isIsoDay(from) || !isIsoDay(to)) return bad("Fechas no válidas");
  await migrate();
  const rows = (await sql()`select * from apuntes where fecha between ${from} and ${to} order by tipo, fecha, id`).map(rowToApunte);
  const n = (v: number) => v.toFixed(2).replace(".", ",");
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Tipo", "Fecha", "Número", "Contraparte", "NIF", "País", "Concepto", "Base", "% IVA", "Cuota IVA", "Total", "Régimen", "Deducible", "Estimado", "Factura (PDF)", "Origen", "Referencia"];
  const lines = rows.map((a) =>
    [a.tipo, a.fecha, a.numero, a.contraparte, a.nif, a.pais, a.concepto, n(a.base), n(a.tipo_iva), n(a.cuota_iva), n(a.total), a.regimen, a.deducible ? "sí" : "no", a.estimado ? "sí" : "no", a.archivo_url, a.origen, a.ref].map(esc).join(";")
  );
  const csv = "﻿" + [head.map(esc).join(";"), ...lines].join("\r\n");
  return new Response(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="libro-mcd-${from}-${to}.csv"`, "cache-control": "no-store" },
  });
}
