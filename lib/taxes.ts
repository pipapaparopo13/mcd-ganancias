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

export type M130 = {
  ingresos: number;
  gastos: number;
  rendimiento: number;
  reduccion: number; // 5 % en estimación directa simplificada (EDS)
  reducido: number;
  anualizado: number;
  pct: number;
  cuota: number;
  pagosAnteriores: number;
  aIngresar: number;
};

/** Tramos de Navarra (guía del modelo 130, Hacienda Foral) sobre el rendimiento elevado al año. */
export function tramo130(anual: number): number {
  if (anual > 36000) return 24;
  if (anual > 24000) return 18;
  if (anual > 12000) return 12;
  if (anual >= 6500) return 6;
  return 0; // la guía no da % por debajo de 6.500 €: se toma 0 y se avisa
}

/**
 * Modelo 130 de Navarra, modalidad segunda: rendimiento acumulado del año hasta el trimestre,
 * menos la reducción del 5 % de EDS, elevado al año para elegir el tramo; se resta lo ya pagado este año.
 * pctFijo > 0 fuerza un porcentaje (la casilla 6 se puede subir a mano).
 */
export function m130(yearRows: Apunte[], q: number, year: number, pctFijo = 0): M130 {
  const calc = (qq: number) => {
    const { to } = quarterRange(year, qq);
    const xs = yearRows.filter((a) => a.fecha <= to);
    const ingresos = xs.filter((a) => a.tipo === "venta").reduce((s, a) => s + a.base, 0);
    // Gastos deducibles sin IVA (el IVA deducible no es gasto)
    const gastos = xs.filter((a) => a.tipo !== "venta" && a.deducible).reduce((s, a) => s + a.base, 0);
    const rend = ingresos - gastos;
    const reduccion = rend > 0 ? rend * 0.05 : 0;
    const reducido = rend - reduccion;
    const anualizado = (reducido * 4) / qq;
    const pct = pctFijo > 0 ? pctFijo : tramo130(anualizado);
    return { ingresos, gastos, rend, reduccion, reducido, anualizado, pct, cuota: Math.max(0, (reducido * pct) / 100) };
  };
  let paid = 0;
  for (let k = 1; k < q; k++) paid += Math.max(0, r2(calc(k).cuota) - paid);
  const c = calc(q);
  return {
    ingresos: r2(c.ingresos),
    gastos: r2(c.gastos),
    rendimiento: r2(c.rend),
    reduccion: r2(c.reduccion),
    reducido: r2(c.reducido),
    anualizado: r2(c.anualizado),
    pct: c.pct,
    cuota: r2(c.cuota),
    pagosAnteriores: r2(paid),
    aIngresar: r2(Math.max(0, c.cuota - paid)),
  };
}
