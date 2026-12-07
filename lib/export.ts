// Libro en CSV y textos de borradores, compartidos por la descarga del libro y el cierre del trimestre.
import type { Apunte } from "./db";
import type { F69, M130 } from "./taxes";

const n = (v: number) => v.toFixed(2).replace(".", ",");
const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export function libroCsv(rows: Apunte[]): string {
  const head = ["Tipo", "Fecha", "Número", "Contraparte", "NIF", "País", "Concepto", "Base", "% IVA", "Cuota IVA", "Total", "Régimen", "Deducible", "Estimado", "Factura (PDF)", "Origen", "Referencia"];
  const lines = rows.map((a) =>
    [a.tipo, a.fecha, a.numero, a.contraparte, a.nif, a.pais, a.concepto, n(a.base), n(a.tipo_iva), n(a.cuota_iva), n(a.total), a.regimen, a.deducible ? "sí" : "no", a.estimado ? "sí" : "no", a.archivo_url ? "adjunta" : "", a.origen, a.ref].map(esc).join(";")
  );
  return "﻿" + [head.map(esc).join(";"), ...lines].join("\r\n");
}

const e = (v: number) => `${n(v)} €`;

export function textoF69(f: F69, year: number, tri: number): string {
  return [
    `BORRADOR MODELO F69 (IVA) · ${tri}.º trimestre ${year} · Hacienda Foral de Navarra`,
    `Generado por el panel. Revísalo antes de presentarlo.`,
    ``,
    `IVA DEVENGADO`,
    `  Ventas al 21 %: base ${e(f.devengadoGeneral.base)} · cuota ${e(f.devengadoGeneral.cuota)}`,
    `  Inversión del sujeto pasivo (Meta, Google): base ${e(f.devengadoIsp.base)} · cuota ${e(f.devengadoIsp.cuota)}`,
    `  Total devengado: ${e(f.totalDevengado)}`,
    ``,
    `IVA DEDUCIBLE`,
    `  Facturas con IVA español: base ${e(f.deducibleInterior.base)} · cuota ${e(f.deducibleInterior.cuota)}`,
    `  Inversión del sujeto pasivo: base ${e(f.deducibleIsp.base)} · cuota ${e(f.deducibleIsp.cuota)}`,
    `  Total deducible: ${e(f.totalDeducible)}`,
    ``,
    `RESULTADO: ${e(f.resultado)} ${f.resultado >= 0 ? "a ingresar" : "a compensar"}`,
    ``,
    `AVISOS`,
    ...f.avisos.map((a) => `  - ${a}`),
  ].join("\r\n");
}

export function texto130(m: M130, year: number, tri: number): string {
  return [
    `BORRADOR MODELO 130 (IRPF, pago fraccionado) · ${tri}.º trimestre ${year} · Hacienda Foral de Navarra`,
    `Modalidad segunda (rendimiento del año en curso). Revísalo antes de presentarlo.`,
    ``,
    `Ingresos del año hasta el trimestre (sin IVA): ${e(m.ingresos)}`,
    `Gastos deducibles del año: ${e(m.gastos)}`,
    `Rendimiento neto: ${e(m.rendimiento)}`,
    `Reducción 5 % estimación directa simplificada: ${e(m.reduccion)}`,
    `Rendimiento reducido: ${e(m.reducido)} (elevado al año: ${e(m.anualizado)})`,
    `Porcentaje aplicado (tramo): ${m.pct} %`,
    `Importe: ${e(m.cuota)}`,
    `Pagado en trimestres anteriores: ${e(m.pagosAnteriores)}`,
    `A INGRESAR: ${e(m.aIngresar)}`,
    ``,
    `Aunque salga 0, hay que presentarlo (obligatorio en los dos primeros años de actividad).`,
  ].join("\r\n");
}

const h = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Todas las facturas simplificadas de venta en un HTML para imprimir (una por página). */
export function facturasHtml(rows: Apunte[], emisor: { nombre: string; nif: string; dir: string }): string {
  const fmt = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
  const pages = rows
    .filter((a) => a.tipo === "venta")
    .map(
      (a) => `<section><div class="top"><div><h1>Factura simplificada</h1><p>Nº <b>${h(a.numero)}</b> · ${h(a.fecha)}</p></div>
<div class="em"><b>${h(emisor.nombre)}</b><br>NIF ${h(emisor.nif)}<br>${h(emisor.dir)}</div></div>
<p>Cliente: ${h(a.contraparte || "Cliente final")}${a.pais ? ` (${h(a.pais)})` : ""}</p>
<table><tr><td>${h(a.concepto)}</td><td>${fmt.format(a.base)}</td></tr><tr><td>IVA ${a.tipo_iva} %</td><td>${fmt.format(a.cuota_iva)}</td></tr>
<tr class="t"><td>Total (IVA incluido)</td><td>${fmt.format(a.total)}</td></tr></table>${a.notas ? `<p class="n">${h(a.notas)}</p>` : ""}</section>`
    )
    .join("\n");
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Facturas emitidas</title><style>
body{font-family:Helvetica,Arial,sans-serif;color:#111;margin:0}section{max-width:720px;margin:0 auto;padding:40px 24px;page-break-after:always}
.top{display:flex;justify-content:space-between;gap:24px}.em{text-align:right;line-height:1.5}h1{margin:0;font-size:24px}
table{width:100%;border-collapse:collapse;margin-top:16px}td{padding:8px 0;border-bottom:1px solid #ddd}td+td{text-align:right}.t td{font-weight:700;border-top:2px solid #111}.n{color:#b00}
</style></head><body>${pages}</body></html>`;
}
