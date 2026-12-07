import { get } from "@vercel/blob";
import { migrate, sql } from "@/lib/db";
import { needDb, bad } from "@/lib/guard";

export const dynamic = "force-dynamic";

// Las facturas se guardan privadas: solo se ven entrando al panel.
export async function GET(req: Request) {
  const miss = needDb();
  if (miss) return miss;
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return bad("Falta el id");
  await migrate();
  const [row] = await sql()`select archivo_url from apuntes where id = ${id}`;
  if (!row?.archivo_url) return bad("Sin factura", 404);
  const r = await get(row.archivo_url, { access: "private" });
  if (!r) return bad("No encontrada", 404);
  return new Response(r.stream as unknown as ReadableStream, {
    headers: { "content-type": r.blob.contentType || "application/octet-stream", "content-disposition": "inline", "cache-control": "private, no-store" },
  });
}
