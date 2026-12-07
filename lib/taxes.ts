// Borradores de impuestos de Navarra a partir del libro. Son cálculos para revisar:
// los presenta Pipa (o su gestoría) en la sede de Hacienda Foral de Navarra.
import type { Apunte } from "./db";

const r2 = (n: number) => Math.round(n * 100) / 100;

export function quarterRange(year: number, q: number) {
  const m1 = (q - 1) * 3 + 1;
  const from = `${year}-${String(m1).padStart(2, "0")}-01`;
  const endMonth = m1 + 2;
  const to = new Date(Date.UTC(year, endMonth, 0)).toISOString().slice(0, 10);
  return { from, to };
}

export type F69 = {
  devengadoGeneral: { base: number; cuota: number };
  devengadoIsp: { base: number; cuota: number };
  totalDevengado: number;
  deducibleInterior: { base: number; cuota: number };
  deducibleIsp: { base: number; cuota: number };
  totalDeducible: number;
  resultado: number;
  avisos: string[];
};

export function f69(rows: Apunte[]): F69 {
  const sum = (f: (a: Apunte) => boolean) => {
    const xs = rows.filter(f);
    return { base: r2(xs.reduce((a, x) => a + x.base, 0)), cuota: r2(xs.reduce((a, x) => a + x.cuota_iva, 0)) };
  };
  const devengadoGeneral = sum((a) => a.tipo === "venta" && a.regimen === "general");
  const devengadoIsp = sum((a) => a.tipo !== "venta" && a.regimen === "isp");
  const deducibleInterior = sum((a) => a.tipo !== "venta" && a.regimen === "general" && a.deducible && a.cuota_iva > 0);
  const deducibleIsp = sum((a) => a.tipo !== "venta" && a.regimen === "isp" && a.deducible);
  const totalDevengado = r2(devengadoGeneral.cuota + devengadoIsp.cuota);
  const totalDeducible = r2(deducibleInterior.cuota + deducibleIsp.cuota);
  const avisos: string[] = [];
  if (rows.some((a) => a.origen === "printful" && a.cuota_iva > 0))
    avisos.push("El IVA de Printful solo se deduce si su factura lleva IVA español a tu NIF. Revisa una factura de Printful antes de presentar.");
  if (devengadoIsp.base > 0)
    avisos.push("Meta y Google: inversión del sujeto pasivo (servicios desde Irlanda). Va en devengado y en deducible a la vez, y también en la declaración de operaciones intracomunitarias.");
  if (rows.some((a) => a.estimado)) avisos.push("Hay importes estimados (publicidad, comisiones, autónomos). Cámbialos por los de la factura real cuando la tengas.");
  return { devengadoGeneral, devengadoIsp, totalDevengado, deducibleInterior, deducibleIsp, totalDeducible, resultado: r2(totalDevengado - totalDeducible), avisos };
}

export type M130 = { ingresos: number; gastos: number; rendimiento: number; pct: number; cuota: number; pagosAnteriores: number; aIngresar: number };

/** Pago fraccionado del IRPF: % del rendimiento acumulado del año, menos lo ya pagado en trimestres anteriores. */
export function m130(yearRows: Apunte[], q: number, year: number, pct: number): M130 {
  const upto = (qq: number) => {
    const { to } = quarterRange(year, qq);
    const xs = yearRows.filter((a) => a.fecha <= to);
    const ingresos = xs.filter((a) => a.tipo === "venta").reduce((s, a) => s + a.base, 0);
    // Gastos deducibles sin IVA (el IVA deducible no es gasto)
    const gastos = xs.filter((a) => a.tipo !== "venta" && a.deducible).reduce((s, a) => s + a.base, 0);
    const rend = ingresos - gastos;
    return { ingresos, gastos, rend, cuota: Math.max(0, (rend * pct) / 100) };
  };
  const cur = upto(q);
  let paid = 0;
  for (let k = 1; k < q; k++) paid = Math.max(paid, upto(k).cuota); // lo pagado hasta el trimestre anterior (acumulado)
  return {
    ingresos: r2(cur.ingresos),
    gastos: r2(cur.gastos),
    rendimiento: r2(cur.rend),
    pct,
    cuota: r2(cur.cuota),
    pagosAnteriores: r2(paid),
    aIngresar: r2(Math.max(0, cur.cuota - paid)),
  };
}
