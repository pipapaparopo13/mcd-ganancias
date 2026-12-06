// Cuenta de resultados. Funciones puras: no llaman a ninguna API (se prueban sin red).
import type { AdDay, Order, PrintfulOrder } from "./sources";
import type { Settings } from "./settings";
import { addDays, dayList, madridDay, madridMidnight } from "./tz";
import type { Window } from "./periods";
import { windowBounds } from "./periods";

export type Money = {
  revenue: number; // ventas con IVA
  vat: number;
  netRevenue: number;
  orders: number;
  aov: number;
  cogs: number; // Printful sin IVA
  printfulGross: number;
  printfulVat: number;
  fees: number;
  adsMeta: number;
  adsGoogle: number;
  ads: number;
  fixedAutonomos: number;
  fixedShopify: number;
  fixedOther: number;
  fixed: number;
  profit: number;
  cash: number;
  marginPct: number | null;
  breakEvenRevenue: number | null;
};

export type Inputs = {
  orders: Order[];
  printful: PrintfulOrder[];
  meta: AdDay[];
  google: AdDay[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Parte de un día de anuncios que cae en la ventana (el día de hoy cuenta entero: es lo gastado hasta ahora). */
function dayWeight(day: string, startMs: number, endMs: number, todayKey: string): number {
  if (day === todayKey) return endMs > madridMidnight(day).getTime() ? 1 : 0;
  const a = madridMidnight(day).getTime();
  const b = madridMidnight(addDays(day, 1)).getTime();
  const overlap = Math.min(b, endMs) - Math.max(a, startMs);
  return overlap <= 0 ? 0 : overlap / (b - a);
}

export function computeMoney(inp: Inputs, w: Window, s: Settings, now: Date): Money {
  const { startMs, endMs } = windowBounds(w);
  const todayKey = madridDay(now);
  const inWin = (ms: number) => ms >= startMs && ms < endMs;

  const ords = inp.orders.filter((o) => inWin(o.createdMs));
  const revenue = ords.reduce((a, o) => a + o.total, 0);
  const vat = revenue - revenue / (1 + s.ivaPct / 100);
  const netRevenue = revenue - vat;

  const pf = inp.printful.filter((p) => inWin(p.createdMs));
  const printfulGross = pf.reduce((a, p) => a + p.gross, 0);
  const printfulVat = pf.reduce((a, p) => a + p.vat, 0);
  const cogs = printfulGross - printfulVat;

  const fees = revenue * (s.feePct / 100) + ords.length * s.feeFixed;

  const adSum = (days: AdDay[]) =>
    days.reduce((a, d) => (d.day >= w.from && d.day <= w.to ? a + d.spend * dayWeight(d.day, startMs, endMs, todayKey) : a), 0);
  const adsMeta = adSum(inp.meta);
  const adsGoogle = adSum(inp.google);
  const ads = adsMeta + adsGoogle;

  const days = Math.max(0, endMs - startMs) / 86400000;
  const perDay = (monthly: number) => (monthly * 12) / 365;
  const fixedAutonomos = perDay(s.autonomosMes) * days;
  const fixedShopify = perDay(s.shopifyMes) * days;
  const fixedOther = perDay(s.otrosMes) * days;
  const fixed = fixedAutonomos + fixedShopify + fixedOther;

  const profit = netRevenue - cogs - fees - ads - fixed;
  const cash = revenue - printfulGross - ads - fees - fixed;
  const marginPct = netRevenue > 0 ? (profit / netRevenue) * 100 : null;

  // Ventas (IVA incl.) necesarias para no perder dinero con estos costes
  const cogsRatio = revenue > 0 ? cogs / revenue : 0;
  const denom = 1 / (1 + s.ivaPct / 100) - s.feePct / 100 - cogsRatio;
  const breakEvenRevenue = denom > 0 && revenue > 0 ? (ads + fixed + ords.length * s.feeFixed) / denom : null;

  return {
    revenue: r2(revenue),
    vat: r2(vat),
    netRevenue: r2(netRevenue),
    orders: ords.length,
    aov: ords.length ? r2(revenue / ords.length) : 0,
    cogs: r2(cogs),
    printfulGross: r2(printfulGross),
    printfulVat: r2(printfulVat),
    fees: r2(fees),
    adsMeta: r2(adsMeta),
    adsGoogle: r2(adsGoogle),
    ads: r2(ads),
    fixedAutonomos: r2(fixedAutonomos),
    fixedShopify: r2(fixedShopify),
    fixedOther: r2(fixedOther),
    fixed: r2(fixed),
    profit: r2(profit),
    cash: r2(cash),
    marginPct: marginPct === null ? null : Math.round(marginPct * 10) / 10,
    breakEvenRevenue: breakEvenRevenue === null ? null : r2(breakEvenRevenue),
  };
}

export type DayPoint = { day: string; revenue: number; profit: number; orders: number; ads: number; cogs: number };

/** Serie diaria del periodo (máx. 120 puntos; si es más largo, los últimos 120 días). */
export function dailySeries(inp: Inputs, w: Window, s: Settings, now: Date): DayPoint[] {
  let from = w.from;
  const all = dayList(w.from, w.to);
  if (all.length > 120) from = all[all.length - 120];
  return dayList(from, w.to).map((day) => {
    const m = computeMoney(inp, { from: day, to: day, untilMs: day === w.to ? w.untilMs : undefined }, s, now);
    return { day, revenue: m.revenue, profit: m.profit, orders: m.orders, ads: m.ads, cogs: m.cogs };
  });
}

export type AdsSummary = {
  channel: "meta" | "google";
  spend: number;
  purchases: number;
  value: number;
  clicks: number;
  roas: number | null;
  costPerPurchase: number | null;
};

export function adsSummary(days: AdDay[], channel: "meta" | "google", w: Window): AdsSummary {
  const d = days.filter((x) => x.day >= w.from && x.day <= w.to);
  const spend = d.reduce((a, x) => a + x.spend, 0);
  const purchases = d.reduce((a, x) => a + x.purchases, 0);
  const value = d.reduce((a, x) => a + x.value, 0);
  const clicks = d.reduce((a, x) => a + x.clicks, 0);
  return {
    channel,
    spend: r2(spend),
    purchases: Math.round(purchases * 10) / 10,
    value: r2(value),
    clicks,
    roas: spend > 0 ? Math.round((value / spend) * 100) / 100 : null,
    costPerPurchase: purchases > 0 ? r2(spend / purchases) : null,
  };
}

export type ShopView = {
  recent: { name: string; when: string; total: number; printful: number | null; margin: number | null; country: string }[];
  topProducts: { title: string; qty: number; revenue: number; productId: number | null; image?: string }[];
  countries: { code: string; orders: number }[];
  unmatchedPrintful: number;
};

export function shopView(inp: Inputs, w: Window, s: Settings): ShopView {
  const { startMs, endMs } = windowBounds(w);
  const ords = inp.orders.filter((o) => o.createdMs >= startMs && o.createdMs < endMs).sort((a, b) => b.createdMs - a.createdMs);
  const pfById = new Map<string, number>();
  for (const p of inp.printful) {
    if (!p.externalId) continue;
    pfById.set(p.externalId, (pfById.get(p.externalId) || 0) + (p.gross - p.vat));
  }
  const timeFmt = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const recent = ords.slice(0, 60).map((o) => {
    const pf = pfById.get(String(o.id)) ?? null;
    const net = o.total / (1 + s.ivaPct / 100);
    const fee = o.total * (s.feePct / 100) + s.feeFixed;
    return {
      name: o.name,
      when: timeFmt.format(new Date(o.createdMs)),
      total: r2(o.total),
      printful: pf === null ? null : r2(pf),
      margin: pf === null ? null : r2(net - pf - fee),
      country: o.country,
    };
  });
  const prod = new Map<string, { qty: number; revenue: number; productId: number | null }>();
  const ctry = new Map<string, number>();
  for (const o of ords) {
    ctry.set(o.country || "?", (ctry.get(o.country || "?") || 0) + 1);
    for (const it of o.items) {
      const cur = prod.get(it.title) || { qty: 0, revenue: 0, productId: it.productId ?? null };
      cur.qty += it.qty;
      cur.revenue += it.amount;
      prod.set(it.title, cur);
    }
  }
  const pfInWin = inp.printful.filter((p) => p.createdMs >= startMs && p.createdMs < endMs);
  const shopIds = new Set(inp.orders.map((o) => String(o.id)));
  return {
    recent,
    topProducts: [...prod.entries()]
      .map(([title, v]) => ({ title, qty: v.qty, revenue: r2(v.revenue), productId: v.productId }))
      .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
      .slice(0, 12),
    countries: [...ctry.entries()].map(([code, orders]) => ({ code, orders })).sort((a, b) => b.orders - a.orders),
    unmatchedPrintful: pfInWin.filter((p) => !shopIds.has(p.externalId)).length,
  };
}
