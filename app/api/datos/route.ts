import { NextResponse } from "next/server";
import { resolvePeriod, windowBounds, type PeriodKey } from "@/lib/periods";
import { parseSettings } from "@/lib/settings";
import { fetchGoogleCampaigns, fetchGoogleDays, fetchMetaCampaigns, fetchMetaDays, fetchPaymentFees, fetchPrintfulOrders, fetchProductImages, fetchShopifyOrders, type CampaignDay } from "@/lib/sources";
import { addDays, madridDay, madridMidnight } from "@/lib/tz";
import { adsSummary, campaignsView, computeMoney, dailySeries, monthForecast, shopView, type Inputs } from "@/lib/finance";
import { clearCache } from "@/lib/cache";
import { demoCampaigns, demoInputs } from "@/lib/demo";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const KEYS: PeriodKey[] = ["today", "week", "month", "quarter", "range"];

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const key = (KEYS.includes(q.get("periodo") as PeriodKey) ? q.get("periodo") : "today") as PeriodKey;
  const settings = parseSettings(q.get("ajustes"));
  if (q.get("fresco") === "1") clearCache();

  const now = new Date();
  const spec = resolvePeriod(key, now, q.get("desde") ?? undefined, q.get("hasta") ?? undefined);
  const todayKey = madridDay(now);
  // Siempre cargamos el mes en curso para la previsión de fin de mes
  const monthStart = `${todayKey.slice(0, 7)}-01`;
  const startMs = Math.min(windowBounds(spec.previous).startMs, madridMidnight(monthStart).getTime());
  const endMs = Math.max(windowBounds(spec.current).endMs, windowBounds({ from: monthStart, to: todayKey }).endMs);
  const adsFrom = [spec.previous.from, monthStart].sort()[0];
  const adsTo = [spec.current.to, todayKey].sort()[1];

  const errors: string[] = [];
  // Campañas: el periodo y además los 3 últimos días (para avisar de las que gastan sin vender)
  const cFrom = [spec.current.from, addDays(todayKey, -2)].sort()[0];
  const cTo = [spec.current.to, todayKey].sort()[1];
  let inputs: Inputs;
  let campaigns: CampaignDay[] = [];
  let realFees = false;
  if (process.env.DEMO === "1") {
    inputs = demoInputs(now);
    campaigns = demoCampaigns(now);
  } else {
    const [shop, pf, meta, google, mc, gc, fees] = await Promise.allSettled([
      fetchShopifyOrders(startMs, endMs),
      fetchPrintfulOrders(startMs),
      fetchMetaDays(adsFrom, adsTo),
      fetchGoogleDays(adsFrom, adsTo),
      fetchMetaCampaigns(cFrom, cTo),
      fetchGoogleCampaigns(cFrom, cTo),
      fetchPaymentFees(startMs, endMs),
    ]);
    if (mc.status === "fulfilled") campaigns.push(...mc.value);
    if (gc.status === "fulfilled") campaigns.push(...gc.value);
    const val = <T,>(r: PromiseSettledResult<T>, fallback: T) => {
      if (r.status === "fulfilled") return r.value;
      errors.push(r.reason instanceof Error ? r.reason.message : "Error desconocido");
      return fallback;
    };
    inputs = { orders: val(shop, []), printful: val(pf, []), meta: val(meta, []), google: val(google, []) };
    // Comisiones reales solo si Shopify da permiso y hay transacciones
    if (fees.status === "fulfilled" && fees.value.length > 0) {
      inputs.realFees = fees.value;
      realFees = true;
    }
  }
  const money = computeMoney(inputs, spec.current, settings, now);
  const monthMoney = computeMoney(inputs, { from: monthStart, to: todayKey }, settings, now);

  const shop = shopView(inputs, spec.current, settings, money.ads);
  if (process.env.DEMO === "1") {
    shop.topProducts.forEach((p, i) => (p.image = `/demo/${i % 4}.jpg`));
  } else {
    const ids = shop.topProducts.map((p) => p.productId).filter((x): x is number => !!x);
    const imgs = await fetchProductImages(ids).catch(() => ({}) as Record<string, string>);
    shop.topProducts.forEach((p) => {
      if (p.productId && imgs[String(p.productId)]) p.image = imgs[String(p.productId)];
    });
  }

  const body = {
    ok: true,
    generatedAt: now.toISOString(),
    period: { key: spec.key, label: spec.label, compareLabel: spec.compareLabel, current: spec.current, previous: spec.previous },
    settings,
    money,
    previous: computeMoney(inputs, spec.previous, settings, now),
    daily: dailySeries(inputs, spec.current, settings, now),
    ads: {
      meta: adsSummary(inputs.meta, "meta", spec.current),
      google: adsSummary(inputs.google, "google", spec.current),
      metaPrev: adsSummary(inputs.meta, "meta", spec.previous),
      googlePrev: adsSummary(inputs.google, "google", spec.previous),
    },
    shop,
    campaigns: campaignsView(campaigns, spec.current, money, todayKey),
    realFees,
    forecast: monthForecast(monthMoney.profit, monthMoney.revenue, todayKey, now),
    monthSoFar: { profit: monthMoney.profit, revenue: monthMoney.revenue, orders: monthMoney.orders },
    errors,
    demo: process.env.DEMO === "1",
  };
  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
}
