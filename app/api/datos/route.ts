import { NextResponse } from "next/server";
import { resolvePeriod, windowBounds, type PeriodKey } from "@/lib/periods";
import { parseSettings } from "@/lib/settings";
import { fetchGoogleDays, fetchMetaDays, fetchPrintfulOrders, fetchProductImages, fetchShopifyOrders } from "@/lib/sources";
import { adsSummary, computeMoney, dailySeries, shopView, type Inputs } from "@/lib/finance";
import { clearCache } from "@/lib/cache";
import { demoInputs } from "@/lib/demo";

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
  const startMs = windowBounds(spec.previous).startMs;
  const endMs = windowBounds(spec.current).endMs;

  const errors: string[] = [];
  let inputs: Inputs;
  if (process.env.DEMO === "1") {
    inputs = demoInputs(now);
  } else {
    const [shop, pf, meta, google] = await Promise.allSettled([
      fetchShopifyOrders(startMs, endMs),
      fetchPrintfulOrders(startMs),
      fetchMetaDays(spec.previous.from, spec.current.to),
      fetchGoogleDays(spec.previous.from, spec.current.to),
    ]);
    const val = <T,>(r: PromiseSettledResult<T>, fallback: T) => {
      if (r.status === "fulfilled") return r.value;
      errors.push(r.reason instanceof Error ? r.reason.message : "Error desconocido");
      return fallback;
    };
    inputs = { orders: val(shop, []), printful: val(pf, []), meta: val(meta, []), google: val(google, []) };
  }

  const shop = shopView(inputs, spec.current, settings);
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
    money: computeMoney(inputs, spec.current, settings, now),
    previous: computeMoney(inputs, spec.previous, settings, now),
    daily: dailySeries(inputs, spec.current, settings, now),
    ads: {
      meta: adsSummary(inputs.meta, "meta", spec.current),
      google: adsSummary(inputs.google, "google", spec.current),
      metaPrev: adsSummary(inputs.meta, "meta", spec.previous),
      googlePrev: adsSummary(inputs.google, "google", spec.previous),
    },
    shop,
    errors,
    demo: process.env.DEMO === "1",
  };
  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
}
