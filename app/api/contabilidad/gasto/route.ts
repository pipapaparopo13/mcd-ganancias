import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { migrate, sql } from "@/lib/db";
import { isIsoDay } from "@/lib/tz";
import { needDb, bad } from "@/lib/guard";

export const dynamic = "force-dynamic";

const r2 = (n: number) => Math.round(n * 100) / 100;

// Añadir un gasto con su factura (PDF o foto), o adjuntar la factura a un apunte que ya existe.
export async function POST(req: Request) {
  const miss = needDb();
  if (miss) return miss;
  await migrate();
  const f = await req.formData();
  const file = f.get("archivo");
  let url: string | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > 10 * 1024 * 1024) return bad("La factura pesa más de 10 MB");
    if (!/^(application\/pdf|image\/(jpeg|png|webp|heic))$/.test(file.type)) return bad("Sube un PDF o una foto");
    if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) return bad("Falta crear el Blob en Vercel (Storage → Blob)", 503);
    const safe = file.name.replace(/[^\w.\-]+/g, "_").slice(-80);
    const blob = await put(`facturas/${new Date().toISOString().slice(0, 7)}/${safe}`, file, { access: "private", addRandomSuffix: true, contentType: file.type });
    url = blob.url;
  }
  const db = sql();
  const attachTo = Number(f.get("id"));
  if (attachTo) {
    if (!url) return bad("Falta el archivo");
    await db`update apuntes set archivo_url = ${url}, numero = coalesce(${String(f.get("numero") || "") || null}, numero), actualizado = now() where id = ${attachTo} and tipo <> 'venta'`;
    return NextResponse.json({ ok: true });
  }
  const fecha = String(f.get("fecha") || "");
  const base = Number(String(f.get("base") || "").replace(",", "."));
  const tipoIva = Number(String(f.get("tipo_iva") || "0").replace(",", "."));
  if (!isIsoDay(fecha) || !(base > 0) || !(tipoIva >= 0 && tipoIva <= 21)) return bad("Revisa fecha, base e IVA");
  const cuota = r2((base * tipoIva) / 100);
  const ref = `manual-${Date.now()}`;
  await db`
    insert into apuntes (fecha, tipo, origen, ref, numero, contraparte, nif, concepto, base, tipo_iva, cuota_iva, total, regimen, deducible, archivo_url, notas)
    values (${fecha}, 'gasto', 'manual', ${ref}, ${String(f.get("numero") || "") || null}, ${String(f.get("proveedor") || "").slice(0, 120) || null},
            ${String(f.get("nif") || "").slice(0, 20) || null}, ${String(f.get("concepto") || "").slice(0, 200) || null},
            ${r2(base)}, ${tipoIva}, ${cuota}, ${r2(base + cuota)}, ${tipoIva > 0 ? "general" : "sin_iva"}, ${f.get("deducible") !== "no"}, ${url}, null)`;
  return NextResponse.json({ ok: true });
}

// Solo se pueden borrar gastos añadidos a mano.
export async function DELETE(req: Request) {
  const miss = needDb();
  if (miss) return miss;
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return bad("Falta el id");
  await sql()`delete from apuntes where id = ${id} and origen = 'manual'`;
  return NextResponse.json({ ok: true });
}
