import { migrate, rowToApunte, sql } from "@/lib/db";
import { isIsoDay } from "@/lib/tz";
import { needDb, bad } from "@/lib/guard";
import { libroCsv } from "@/lib/export";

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
  return new Response(libroCsv(rows), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="libro-mcd-${from}-${to}.csv"`, "cache-control": "no-store" },
  });
}
