import "server-only";
import { campaignsView, computeMoney, type Inputs } from "./finance";
import { buildIdeas, type Idea } from "./ideas";
import { fetchGoogleCampaigns, fetchGoogleDays, fetchMetaCampaigns, fetchMetaDays, fetchPrintfulOrders, fetchShopifyOrders, type CampaignDay } from "./sources";
import { demoCampaigns, demoInputs } from "./demo";
import type { Settings } from "./settings";
import { addDays, madridDay, madridMidnight } from "./tz";

/** Lee 60 días de datos y saca las ideas. */
export async function ideasNow(settings: Settings, now = new Date()): Promise<Idea[]> {
  const today = madridDay(now);
  const from = addDays(today, -59);
  let inputs: Inputs;
  let camps: CampaignDay[];
  if (process.env.DEMO === "1") {
    inputs = demoInputs(now);
    camps = demoCampaigns(now);
  } else {
    const startMs = madridMidnight(from).getTime();
    const endMs = madridMidnight(addDays(today, 1)).getTime();
    const [shop, pf, meta, google, mc, gc] = await Promise.allSettled([
      fetchShopifyOrders(startMs, endMs),
      fetchPrintfulOrders(startMs),
      fetchMetaDays(from, today),
      fetchGoogleDays(from, today),
      fetchMetaCampaigns(addDays(today, -29), today),
      fetchGoogleCampaigns(addDays(today, -29), today),
    ]);
    const v = <T,>(r: PromiseSettledResult<T>, f: T) => (r.status === "fulfilled" ? r.value : f);
    inputs = { orders: v(shop, []), printful: v(pf, []), meta: v(meta, []), google: v(google, []) };
    camps = [...v(mc, []), ...v(gc, [])];
  }
  const w = { from: addDays(today, -29), to: today };
  const m = computeMoney(inputs, w, settings, now);
  return buildIdeas(inputs, campaignsView(camps, w, m, today), settings, now);
}
