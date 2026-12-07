// Pasa al libro (tabla apuntes) todo lo que se puede leer solo:
// ventas de Shopify, cobros de Printful, Meta, Google y la cuota de autónomos.
// Es idempotente: (origen, ref) es único, así que volver a sincronizar actualiza y no duplica.
import "server-only";
import { migrate, sql } from "./db";
import { fetchGoogleDays, fetchMetaDays, fetchPrintfulOrders, fetchShopifyLedgerOrders } from "./sources";
import { madridDay, madridMidnight, addDays } from "./tz";

const r2 = (n: number) => Math.round(n * 100) / 100;

export type SyncResult = { ventas: number; compras: number; gastos: number; errores: string[] };

type Row = {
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
};

const COLS = ["fecha", "tipo", "origen", "ref", "contraparte", "nif", "pais", "concepto", "base", "tipo_iva", "cuota_iva", "total", "regimen", "deducible", "estimado"] as const;

/** Inserta o actualiza muchos apuntes de una vez (por bloques). Los apuntes a mano nunca se pisan. */
async function upsertMany(rows: Row[]) {
  const db = sql();
  const clean = rows.map((a) => ({
    fecha: a.fecha,
    tipo: a.tipo,
    origen: a.origen,
    ref: a.ref,
    contraparte: a.contraparte ?? null,
    nif: a.nif ?? null,
    pais: a.pais ?? null,
    concepto: a.concepto ?? null,
    base: r2(a.base),
    tipo_iva: a.tipo_iva,
    cuota_iva: r2(a.cuota_iva),
    total: r2(a.total),
    regimen: a.regimen,
    deducible: a.deducible ?? true,
    estimado: a.estimado ?? false,
  }));
  for (let i = 0; i < clean.length; i += 400) {
    const chunk = clean.slice(i, i + 400);
    await db`
      insert into apuntes ${db(chunk, ...COLS)}
      on conflict (origen, ref) do update set
        fecha = excluded.fecha, contraparte = excluded.contraparte, pais = excluded.pais, concepto = excluded.concepto,
        base = excluded.base, tipo_iva = excluded.tipo_iva, cuota_iva = excluded.cuota_iva, total = excluded.total,
        regimen = excluded.regimen, estimado = excluded.estimado, actualizado = now()
      where apuntes.origen <> 'manual'`;
  }
}

/** Numera las facturas de venta (serie por año) por orden de fecha, sin huecos. Las ya numeradas no cambian. */
async function numberSales() {
  const db = sql();
  const years = await db`select distinct extract(year from fecha)::int as y from apuntes where tipo = 'venta' and numero is null`;
  for (const { y } of years) {
    const serie = `MCD-${y}`;
    await db.begin(async (tx) => {
      await tx`insert into contadores (serie, ultimo) values (${serie}, 0) on conflict (serie) do nothing`;
      const [{ ultimo }] = await tx`select ultimo from contadores where serie = ${serie} for update`;
      const [{ n }] = await tx`
        with p as (
          select id, row_number() over (order by fecha, id) as rn
          from apuntes where tipo = 'venta' and numero is null and extract(year from fecha) = ${y}
        )
        update apuntes a set numero = ${serie} || '-' || lpad((${ultimo}::int + p.rn)::text, 5, '0')
        from p where a.id = p.id
        returning (select count(*) from p)::int as n`.then((r) => (r.length ? r : [{ n: 0 }]));
      await tx`update contadores set ultimo = ${ultimo}::int + ${n}::int where serie = ${serie}`;
    });
  }
}

export async function syncLedger(from: string, to: string, opts: { ivaPct: number; autonomosMes: number; feePct: number; feeFixed: number }): Promise<SyncResult> {
  await migrate();
  // Siempre meses completos: los apuntes mensuales (publicidad, comisiones) se recalculan enteros
  from = `${from.slice(0, 7)}-01`;
  const res: SyncResult = { ventas: 0, compras: 0, gastos: 0, errores: [] };
  const batch: Row[] = [];
  const flush = async () => {
    await upsertMany(batch);
    batch.length = 0;
  };
  const startMs = madridMidnight(from).getTime();
  const endMs = madridMidnight(addDays(to, 1)).getTime();

  // Ventas (Shopify): una factura simplificada por pedido
  try {
    const orders = await fetchShopifyLedgerOrders(startMs, endMs);
    for (const o of orders) {
      const tax = o.tax > 0 ? o.tax : o.total - o.total / (1 + opts.ivaPct / 100);
      batch.push({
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
    await flush();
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
      batch.push({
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
    await flush();
  } catch (e) {
    batch.length = 0;
    res.errores.push(e instanceof Error ? e.message : "Shopify: error");
  }

  // Compras (Printful)
  try {
    const pf = await fetchPrintfulOrders(startMs);
    for (const p of pf) {
      if (p.createdMs < startMs || p.createdMs >= endMs || !p.id) continue;
      batch.push({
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
    await flush();
  } catch (e) {
    batch.length = 0;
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
        batch.push({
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
      await flush();
    } catch (e) {
      batch.length = 0;
      res.errores.push(e instanceof Error ? e.message : `${origen}: error`);
    }
  }

  // Cuota de autónomos: un apunte por mes, sin IVA
  if (opts.autonomosMes > 0) {
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addDays(m + "-28", 4).slice(0, 7)) {
      batch.push({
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

  // Gastos fijos que Pipa da de alta: un apunte por mes desde su fecha de inicio
  try {
    const fijos = await sql()`select * from recurrentes where activo`;
    for (const f of fijos) {
      const desde = f.desde instanceof Date ? f.desde.toISOString().slice(0, 10) : String(f.desde).slice(0, 10);
      for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addDays(m + "-28", 4).slice(0, 7)) {
        const nextFirst = addDays(`${m}-28`, 4).slice(0, 7) + "-01";
        const last = Number(addDays(nextFirst, -1).slice(8));
        const fecha = `${m}-${String(Math.min(Number(f.dia) || 1, last)).padStart(2, "0")}`;
        if (fecha < desde || fecha > to) continue;
        const base = Number(f.base);
        const tipoIva = Number(f.tipo_iva);
        const isp = f.regimen === "isp";
        batch.push({
          fecha,
          tipo: "gasto",
          origen: "fijo",
          ref: `${f.id}-${m}`,
          contraparte: f.proveedor,
          nif: f.nif,
          concepto: `${f.concepto || f.proveedor} ${m}`,
          base,
          tipo_iva: f.regimen === "sin_iva" ? 0 : tipoIva,
          cuota_iva: f.regimen === "sin_iva" ? 0 : (base * tipoIva) / 100,
          total: isp || f.regimen === "sin_iva" ? base : base * (1 + tipoIva / 100),
          regimen: f.regimen,
          estimado: true,
        });
        res.gastos++;
      }
    }
  } catch (e) {
    batch.length = 0;
    res.errores.push(e instanceof Error ? e.message : "Gastos fijos: error");
  }

  await flush();
  await sql()`insert into sincronizaciones (desde, hasta, resultado) values (${from}, ${to}, ${sql().json(res)})`;
  return res;
}

export function todayDay() {
  return madridDay(new Date());
}
