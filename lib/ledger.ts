// Pasa al libro (tabla apuntes) todo lo que se puede leer solo:
// ventas de Shopify, cobros de Printful, Meta, Google y la cuota de autónomos.
// Es idempotente: (origen, ref) es único, así que volver a sincronizar actualiza y no duplica.
import "server-only";
import { migrate, sql } from "./db";
import { fetchGoogleDays, fetchMetaDays, fetchPrintfulOrders, fetchShopifyLedgerOrders } from "./sources";
import { madridDay, madridMidnight, addDays } from "./tz";

const r2 = (n: number) => Math.round(n * 100) / 100;

export type SyncResult = { ventas: number; compras: number; gastos: number; errores: string[] };

async function upsert(a: {
  fecha: string;
  tipo: "venta" | "compra" | "gasto";
  origen: string;
  ref: string;
  contraparte?: string | null;
  nif?: string | null;
  pais?: string | null;
  concepto?: string | null;
  base: number;
  tipo_iva: number;
  cuota_iva: number;
  total: number;
  regimen: "general" | "isp" | "sin_iva";
  deducible?: boolean;
  estimado?: boolean;
}) {
  const db = sql();
  await db`
    insert into apuntes (fecha, tipo, origen, ref, contraparte, nif, pais, concepto, base, tipo_iva, cuota_iva, total, regimen, deducible, estimado)
    values (${a.fecha}, ${a.tipo}, ${a.origen}, ${a.ref}, ${a.contraparte ?? null}, ${a.nif ?? null}, ${a.pais ?? null}, ${a.concepto ?? null},
            ${r2(a.base)}, ${a.tipo_iva}, ${r2(a.cuota_iva)}, ${r2(a.total)}, ${a.regimen}, ${a.deducible ?? true}, ${a.estimado ?? false})
    on conflict (origen, ref) do update set
      fecha = excluded.fecha, contraparte = excluded.contraparte, pais = excluded.pais, concepto = excluded.concepto,
      base = excluded.base, tipo_iva = excluded.tipo_iva, cuota_iva = excluded.cuota_iva, total = excluded.total,
      regimen = excluded.regimen, estimado = excluded.estimado, actualizado = now()
    where apuntes.origen <> 'manual'`;
}

/** Numera las facturas de venta (serie por año) por orden de fecha, sin huecos. Las ya numeradas no cambian. */
async function numberSales() {
  const db = sql();
  const pending = await db`select id, fecha from apuntes where tipo = 'venta' and numero is null order by fecha, id`;
  for (const p of pending) {
    const year = String(p.fecha instanceof Date ? p.fecha.toISOString() : p.fecha).slice(0, 4);
    const serie = `MCD-${year}`;
    const [c] = await db`
      insert into contadores (serie, ultimo) values (${serie}, 1)
      on conflict (serie) do update set ultimo = contadores.ultimo + 1
      returning ultimo`;
    await db`update apuntes set numero = ${`${serie}-${String(c.ultimo).padStart(5, "0")}`} where id = ${p.id}`;
  }
}

export async function syncLedger(from: string, to: string, opts: { ivaPct: number; autonomosMes: number; feePct: number; feeFixed: number }): Promise<SyncResult> {
  await migrate();
  // Siempre meses completos: los apuntes mensuales (publicidad, comisiones) se recalculan enteros
  from = `${from.slice(0, 7)}-01`;
  const res: SyncResult = { ventas: 0, compras: 0, gastos: 0, errores: [] };
  const startMs = madridMidnight(from).getTime();
  const endMs = madridMidnight(addDays(to, 1)).getTime();

  // Ventas (Shopify): una factura simplificada por pedido
  try {
    const orders = await fetchShopifyLedgerOrders(startMs, endMs);
    for (const o of orders) {
      const tax = o.tax > 0 ? o.tax : o.total - o.total / (1 + opts.ivaPct / 100);
      await upsert({
        fecha: o.day,
        tipo: "venta",
        origen: "shopify",
        ref: String(o.id),
        contraparte: o.customer || "Cliente final",
        pais: o.country,
        concepto: `Pedido ${o.name}`,
        base: o.total - tax,
        tipo_iva: opts.ivaPct,
        cuota_iva: tax,
        total: o.total,
        regimen: "general",
      });
      res.ventas++;
    }
    // Pedidos cancelados o devueltos después: se quitan del libro si aún no tienen número
    const live = new Set(orders.map((o) => String(o.id)));
    const db = sql();
    const inRange = await db`select id, ref, numero from apuntes where origen = 'shopify' and fecha between ${from} and ${to}`;
    for (const r of inRange) {
      if (live.has(r.ref)) continue;
      if (r.numero) await db`update apuntes set base = 0, cuota_iva = 0, total = 0, notas = 'Anulado (pedido cancelado o devuelto)', actualizado = now() where id = ${r.id}`;
      else await db`delete from apuntes where id = ${r.id}`;
    }
    await numberSales();

    // Comisiones de cobro (Shopify Payments / Bizum): estimadas por mes, sin IVA
    const fees = new Map<string, number>();
    for (const o of orders) fees.set(o.day.slice(0, 7), (fees.get(o.day.slice(0, 7)) || 0) + o.total * (opts.feePct / 100) + opts.feeFixed);
    for (const [month, fee] of fees) {
      const nextFirst = addDays(`${month}-28`, 4).slice(0, 7) + "-01";
      const monthEnd = addDays(nextFirst, -1);
      await upsert({
        fecha: monthEnd > to ? to : monthEnd,
        tipo: "gasto",
        origen: "comisiones",
        ref: month,
        contraparte: "Shopify Payments",
        concepto: `Comisiones de cobro ${month} (estimadas)`,
        base: fee,
        tipo_iva: 0,
        cuota_iva: 0,
        total: fee,
        regimen: "sin_iva",
        estimado: true,
      });
      res.gastos++;
    }
  } catch (e) {
    res.errores.push(e instanceof Error ? e.message : "Shopify: error");
  }

  // Compras (Printful)
  try {
    const pf = await fetchPrintfulOrders(startMs);
    for (const p of pf) {
      if (p.createdMs < startMs || p.createdMs >= endMs || !p.id) continue;
      await upsert({
        fecha: p.day,
        tipo: "compra",
        origen: "printful",
        ref: String(p.id),
        contraparte: "Printful",
        concepto: `Pedido Printful ${p.id}${p.externalId ? ` (Shopify ${p.externalId})` : ""}`,
        base: p.gross - p.vat,
        tipo_iva: p.gross - p.vat > 0 ? Math.round((p.vat / (p.gross - p.vat)) * 100) : 0,
        cuota_iva: p.vat,
        total: p.gross,
        regimen: p.vat > 0 ? "general" : "sin_iva",
      });
      res.compras++;
    }
  } catch (e) {
    res.errores.push(e instanceof Error ? e.message : "Printful: error");
  }

  // Publicidad: Meta y Google facturan desde Irlanda (inversión del sujeto pasivo). Un apunte por mes.
  for (const [origen, name, fetcher] of [
    ["meta", "Meta Platforms Ireland Ltd.", fetchMetaDays],
    ["google", "Google Ireland Ltd.", fetchGoogleDays],
  ] as const) {
    try {
      const days = await fetcher(from, to);
      const byMonth = new Map<string, number>();
      for (const d of days) byMonth.set(d.day.slice(0, 7), (byMonth.get(d.day.slice(0, 7)) || 0) + d.spend);
      for (const [month, spend] of byMonth) {
        if (spend <= 0) continue;
        const nextFirst = addDays(`${month}-28`, 4).slice(0, 7) + "-01";
        const monthEnd = addDays(nextFirst, -1);
        const fecha = monthEnd > to ? to : monthEnd;
        await upsert({
          fecha,
          tipo: "gasto",
          origen,
          ref: month,
          contraparte: name,
          nif: origen === "google" ? "IE6388047V" : null,
          pais: "IE",
          concepto: `Publicidad ${origen === "meta" ? "Meta" : "Google"} ${month}`,
          base: spend,
          tipo_iva: 21,
          cuota_iva: spend * 0.21, // autorrepercutido y deducido a la vez: no cambia lo que pagas
          total: spend,
          regimen: "isp",
          estimado: true,
        });
        res.gastos++;
      }
    } catch (e) {
      res.errores.push(e instanceof Error ? e.message : `${origen}: error`);
    }
  }

  // Cuota de autónomos: un apunte por mes, sin IVA
  if (opts.autonomosMes > 0) {
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addDays(m + "-28", 4).slice(0, 7)) {
      await upsert({
        fecha: `${m}-01` < from ? from : `${m}-01`,
        tipo: "gasto",
        origen: "autonomos",
        ref: m,
        contraparte: "Seguridad Social (RETA)",
        concepto: `Cuota de autónomos ${m}`,
        base: opts.autonomosMes,
        tipo_iva: 0,
        cuota_iva: 0,
        total: opts.autonomosMes,
        regimen: "sin_iva",
        estimado: true,
      });
      res.gastos++;
    }
  }

  await sql()`insert into sincronizaciones (desde, hasta, resultado) values (${from}, ${to}, ${sql().json(res)})`;
  return res;
}

export function todayDay() {
  return madridDay(new Date());
}
