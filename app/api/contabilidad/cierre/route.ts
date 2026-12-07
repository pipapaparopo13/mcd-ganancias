import { zipSync, strToU8 } from "fflate";
import { get } from "@vercel/blob";
import { migrate, rowToApunte, sql } from "@/lib/db";
import { f69, m130, quarterRange } from "@/lib/taxes";
import { facturasHtml, libroCsv, texto130, textoF69 } from "@/lib/export";
import { needDb, bad } from "@/lib/guard";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Cierre del trimestre: un ZIP con el libro, los borradores, las facturas emitidas y las recibidas adjuntas.
export async function GET(req: Request) {
  const miss = needDb();
  if (miss) return miss;
  const q = new URL(req.url).searchParams;
  const year = Number(q.get("anio"));
  const tri = Number(q.get("trimestre"));
  const pct = Math.min(30, Math.max(0, Number(q.get("pct130") ?? 0) || 0));
  if (!(year > 2000 && year < 2100) || ![1, 2, 3, 4].includes(tri)) return bad("Año o trimestre no válido");
  await migrate();
  const { from, to } = quarterRange(year, tri);
  const all = (await sql()`select * from apuntes where fecha between ${`${year}-01-01`} and ${to} order by fecha, id`).map(rowToApunte);
  const qr = all.filter((a) => a.fecha >= from);
  const files: Record<string, Uint8Array> = {
    "libro-ventas.csv": strToU8(libroCsv(qr.filter((a) => a.tipo === "venta"))),
    "libro-compras-y-gastos.csv": strToU8(libroCsv(qr.filter((a) => a.tipo !== "venta"))),
    "borrador-F69-IVA.txt": strToU8(textoF69(f69(qr), year, tri)),
    "borrador-130-IRPF.txt": strToU8(texto130(m130(all, tri, year, pct), year, tri)),
    "facturas-emitidas.html": strToU8(
      facturasHtml(qr, { nombre: process.env.EMISOR_NOMBRE || "", nif: process.env.EMISOR_NIF || "", dir: process.env.EMISOR_DIRECCION || "" })
    ),
  };
  const faltan: string[] = [];
  for (const a of qr.filter((x) => x.archivo_url)) {
    try {
      const r = await get(a.archivo_url!, { access: "private" });
      if (!r) throw new Error();
      const buf = new Uint8Array(await new Response(r.stream as unknown as ReadableStream).arrayBuffer());
      const ext = (a.archivo_url!.split("?")[0].match(/\.(\w{2,5})$/)?.[1] || "pdf").toLowerCase();
      const name = `${a.fecha}-${(a.contraparte || a.origen).replace(/[^\wáéíóúñ\- ]+/gi, "").slice(0, 40)}-${a.id}.${ext}`;
      files[`facturas-recibidas/${name}`] = buf;
    } catch {
      faltan.push(`${a.fecha} ${a.contraparte || a.origen}`);
    }
  }
  const sinFactura = qr.filter((a) => a.tipo !== "venta" && !a.archivo_url && a.origen !== "autonomos");
  files["LEEME.txt"] = strToU8(
    [
      `Cierre del ${tri}.º trimestre ${year} · Me Cago en el Diablo`,
      `Plazo en Navarra: ${tri === 4 ? `hasta el 30 de enero de ${year + 1} (F69) y el 31 (130)` : `hasta el día 20 del mes siguiente al trimestre`}.`,
      ``,
      `Gastos sin factura adjunta (${sinFactura.length}):`,
      ...sinFactura.map((a) => `  - ${a.fecha} ${a.contraparte || a.origen} ${a.total.toFixed(2)} €${a.estimado ? " (estimado)" : ""}`),
      ...(faltan.length ? [``, `No se pudieron descargar: ${faltan.join(", ")}`] : []),
    ].join("\r\n")
  );
  const zip = zipSync(files, { level: 6 });
  return new Response(new Blob([zip as BlobPart]), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="cierre-mcd-${year}-${tri}T.zip"`,
      "cache-control": "no-store",
    },
  });
}
