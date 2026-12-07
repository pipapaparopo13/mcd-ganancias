// Cuenta de resultados. Funciones puras: no llaman a ninguna API (se prueban sin red).
import type { AdDay, CampaignDay, Order, PrintfulOrder } from "./sources";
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
  realFees?: { day: string; fee: number }[]; // comisiones reales de Shopify Payments, si hay permiso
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

  const fees = inp.realFees
    ? inp.realFees.reduce((a, f) => (f.day >= w.from && f.day <= w.to ? a + f.fee : a), 0)
    : revenue * (s.feePct / 100) + ords.length * s.feeFixed;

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
  topProducts: {
    title: string;
    qty: number;
    revenue: number;
    productId: number | null;
    image?: string;
    cost: number | null; // Printful sin IVA repartido por importe
    margin: number | null; // ingresos sin IVA − Printful − comisión − su parte de publicidad
    marginPct: number | null;
  }[];
  customers: {
    buyers: number;
    returning: number; // ya eran clientes antes del periodo
    newBuyers: number;
    repeatInPeriod: number; // compraron 2+ veces en el periodo
    valuePerBuyer: number;
    sources: { key: string; orders: number; revenue: number }[];
  };
  countries: { code: string; orders: number }[];
  unmatchedPrintful: number;
};

export function shopView(inp: Inputs, w: Window, s: Settings, adsTotal = 0): ShopView {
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
  const prod = new Map<string, { qty: number; revenue: number; productId: number | null; cost: number; costKnown: number; fee: number }>();
  const ctry = new Map<string, number>();
  const periodRevenue = ords.reduce((a, o) => a + o.total, 0);
  for (const o of ords) {
    ctry.set(o.country || "?", (ctry.get(o.country || "?") || 0) + 1);
    const pf = pfById.get(String(o.id));
    const itemsTotal = o.items.reduce((a, it) => a + Math.max(0, it.amount), 0) || 1;
    const fee = o.total * (s.feePct / 100) + s.feeFixed;
    for (const it of o.items) {
      const share = Math.max(0, it.amount) / itemsTotal;
      const cur = prod.get(it.title) || { qty: 0, revenue: 0, productId: it.productId ?? null, cost: 0, costKnown: 0, fee: 0 };
      cur.qty += it.qty;
      cur.revenue += it.amount;
      cur.fee += fee * share;
      if (pf !== undefined) {
        cur.cost += pf * share;
        cur.costKnown += it.amount;
      }
      prod.set(it.title, cur);
    }
  }
  const topProducts = [...prod.entries()]
    .map(([title, v]) => {
      const net = v.revenue / (1 + s.ivaPct / 100);
      // Si a parte de las ventas no se le encontró pedido de Printful, se extrapola el coste
      const cost = v.costKnown > 0 ? (v.cost * v.revenue) / v.costKnown : null;
      const ads = periodRevenue > 0 ? (adsTotal * v.revenue) / periodRevenue : 0;
      const margin = cost === null ? null : net - cost - v.fee - ads;
      return {
        title,
        qty: v.qty,
        revenue: r2(v.revenue),
        productId: v.productId,
        cost: cost === null ? null : r2(cost),
        margin: margin === null ? null : r2(margin),
        marginPct: margin === null || net <= 0 ? null : Math.round((margin / net) * 1000) / 10,
      };
    })
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
    .slice(0, 30);

  // Clientes
  const byBuyer = new Map<string, { n: number; rev: number; since: number | null }>();
  for (const o of ords) {
    const k = o.customerId ? String(o.customerId) : `o${o.id}`;
    const c = byBuyer.get(k) || { n: 0, rev: 0, since: o.customerSinceMs ?? null };
    c.n++;
    c.rev += o.total;
    byBuyer.set(k, c);
  }
  const buyers = byBuyer.size;
  // "Ya era cliente": su ficha se creó más de un día antes del periodo (o tiene un pedido anterior en los datos)
  const before = new Set(inp.orders.filter((o) => o.createdMs < startMs && o.customerId).map((o) => String(o.customerId)));
  let returning = 0;
  for (const [k, c] of byBuyer) if (before.has(k) || (c.since !== null && c.since < startMs - 86400000)) returning++;
  const src = new Map<string, { orders: number; revenue: number }>();
  for (const o of ords) {
    const k = o.source || "directo";
    const c = src.get(k) || { orders: 0, revenue: 0 };
    c.orders++;
    c.revenue += o.total;
    src.set(k, c);
  }
  const customers = {
    buyers,
    returning,
    newBuyers: buyers - returning,
    repeatInPeriod: [...byBuyer.values()].filter((c) => c.n > 1).length,
    valuePerBuyer: buyers ? r2(periodRevenue / buyers) : 0,
    sources: [...src.entries()].map(([key, v]) => ({ key, orders: v.orders, revenue: r2(v.revenue) })).sort((a, b) => b.revenue - a.revenue),
  };
  const pfInWin = inp.printful.filter((p) => p.createdMs >= startMs && p.createdMs < endMs);
  const shopIds = new Set(inp.orders.map((o) => String(o.id)));
  return {
    recent,
    topProducts,
    customers,
    countries: [...ctry.entries()].map(([code, orders]) => ({ code, orders })).sort((a, b) => b.orders - a.orders),
    unmatchedPrintful: pfInWin.filter((p) => !shopIds.has(p.externalId)).length,
  };
}

export type CampaignView = {
  channel: "meta" | "google";
  id: string;
  name: string;
  spend: number;
  purchases: number;
  value: number;
  roas: number | null;
  profit: number; // beneficio estimado de sus ventas menos lo gastado
  profitPerEuro: number | null;
  last3Spend: number;
  last3Purchases: number;
  alert: boolean; // lleva 3 días gastando sin vender
};

/**
 * Campañas del periodo. El beneficio de cada venta atribuida se estima con el margen medio del periodo
 * (ventas sin IVA − Printful − comisiones) y se le resta lo gastado.
 */
export function campaignsView(rows: CampaignDay[], w: Window, m: Money, todayKey: string): CampaignView[] {
  const grossMarginRatio = m.revenue > 0 ? (m.netRevenue - m.cogs - m.fees) / m.revenue : 0.25;
  const last3From = addDays(todayKey, -2);
  const map = new Map<string, CampaignView>();
  for (const r of rows) {
    const k = `${r.channel}:${r.id}`;
    const c =
      map.get(k) ||
      ({ channel: r.channel, id: r.id, name: r.name, spend: 0, purchases: 0, value: 0, roas: null, profit: 0, profitPerEuro: null, last3Spend: 0, last3Purchases: 0, alert: false } as CampaignView);
    if (r.day >= w.from && r.day <= w.to) {
      c.spend += r.spend;
      c.purchases += r.purchases;
      c.value += r.value;
    }
    if (r.day >= last3From && r.day <= todayKey) {
      c.last3Spend += r.spend;
      c.last3Purchases += r.purchases;
    }
    map.set(k, c);
  }
  return [...map.values()]
    .filter((c) => c.spend > 0 || c.last3Spend > 0)
    .map((c) => {
      const profit = c.value * grossMarginRatio - c.spend;
      return {
        ...c,
        spend: r2(c.spend),
        purchases: Math.round(c.purchases * 10) / 10,
        value: r2(c.value),
        roas: c.spend > 0 ? Math.round((c.value / c.spend) * 100) / 100 : null,
        profit: r2(profit),
        profitPerEuro: c.spend > 0 ? Math.round((profit / c.spend) * 100) / 100 : null,
        last3Spend: r2(c.last3Spend),
        alert: c.last3Spend >= 5 && c.last3Purchases < 0.5,
      };
    })
    .sort((a, b) => b.spend - a.spend);
}

/** Previsión de cierre de mes: lo que llevas repartido entre los días transcurridos, por los días del mes. */
export function monthForecast(profitSoFar: number, revenueSoFar: number, todayKey: string, now: Date) {
  const first = `${todayKey.slice(0, 7)}-01`;
  const nextFirst = addDays(`${todayKey.slice(0, 7)}-28`, 4).slice(0, 7) + "-01";
  const daysInMonth = Math.round((madridMidnight(nextFirst).getTime() - madridMidnight(first).getTime()) / 86400000);
  const elapsed = Math.max(0.25, (now.getTime() - madridMidnight(first).getTime()) / 86400000);
  return {
    daysInMonth,
    elapsedDays: Math.round(elapsed * 10) / 10,
    profit: r2((profitSoFar / elapsed) * daysInMonth),
    revenue: r2((revenueSoFar / elapsed) * daysInMonth),
  };
}
