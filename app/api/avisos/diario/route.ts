import { NextResponse } from "next/server";
import { computeMoney, campaignsView, type Inputs } from "@/lib/finance";
import { fetchGoogleCampaigns, fetchGoogleDays, fetchMetaCampaigns, fetchMetaDays, fetchPrintfulOrders, fetchShopifyOrders } from "@/lib/sources";
import { parseSettings } from "@/lib/settings";
import { addDays, madridDay, madridMidnight } from "@/lib/tz";
import { sendTelegram, telegramReady } from "@/lib/telegram";
import { hasDb, migrate, rowToApunte, sql } from "@/lib/db";
import { f69, m130, quarterRange } from "@/lib/taxes";
import { bad } from "@/lib/guard";
import { ideasNow } from "@/lib/ideas-data";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const h = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

// Cada mañana (cron de Vercel): resumen de ayer, campañas que gastan sin vender y plazos de Hacienda.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return bad("No autorizado", 401);
  if (!telegramReady()) return NextResponse.json({ ok: true, skipped: "sin bot" });

  const now = new Date();
  const today = madridDay(now);
  const ayer = addDays(today, -1);
  const settings = parseSettings(null);
  const lines: string[] = [];

  const startMs = madridMidnight(addDays(today, -2)).getTime();
  const endMs = madridMidnight(today).getTime();
  const [shop, pf, meta, google, mc, gc] = await Promise.allSettled([
    fetchShopifyOrders(startMs, endMs),
    fetchPrintfulOrders(startMs),
    fetchMetaDays(addDays(today, -3), ayer),
    fetchGoogleDays(addDays(today, -3), ayer),
    fetchMetaCampaigns(addDays(today, -3), ayer),
    fetchGoogleCampaigns(addDays(today, -3), ayer),
  ]);
  const v = <T,>(r: PromiseSettledResult<T>, f: T) => (r.status === "fulfilled" ? r.value : f);
  const inputs: Inputs = { orders: v(shop, []), printful: v(pf, []), meta: v(meta, []), google: v(google, []) };
  const m = computeMoney(inputs, { from: ayer, to: ayer }, settings, now);
  lines.push(`<b>Ayer (${Number(ayer.slice(8))}/${Number(ayer.slice(5, 7))})</b>`);
  lines.push(`${m.orders} pedidos · ventas ${eur.format(m.revenue)}`);
  lines.push(`Beneficio estimado: <b>${eur.format(m.profit)}</b> (publi ${eur.format(m.ads)})`);
  if (shop.status === "rejected") lines.push("⚠️ No se pudo leer Shopify");

  const camps = campaignsView([...v(mc, []), ...v(gc, [])], { from: addDays(today, -3), to: ayer }, m, ayer).filter((c) => c.alert);
  if (camps.length) {
    lines.push("");
    lines.push("<b>Gastando sin vender (3 días)</b>");
    for (const c of camps) lines.push(`• ${h(c.name)}: ${eur.format(c.last3Spend)}`);
  }

  // Plazos: del 1 al 20 del mes siguiente a cada trimestre (4T hasta el 30 de enero)
  const month = Number(today.slice(5, 7));
  const day = Number(today.slice(8));
  if ([1, 4, 7, 10].includes(month) && day <= 30) {
    const year = month === 1 ? Number(today.slice(0, 4)) - 1 : Number(today.slice(0, 4));
    const tri = month === 1 ? 4 : (month - 1) / 3;
    const limit = tri === 4 ? 30 : 20;
    if (day <= limit) {
      lines.push("");
      lines.push(`<b>Hacienda: ${tri}.º trimestre ${year}</b> · quedan ${limit - day} días`);
      if (hasDb()) {
        await migrate();
        const { from, to } = quarterRange(year, tri);
        const all = (await sql()`select * from apuntes where fecha between ${`${year}-01-01`} and ${to}`).map(rowToApunte);
        const f = f69(all.filter((a) => a.fecha >= from));
        const p = m130(all, tri, year, settings.pct130);
        lines.push(`F69 (IVA): ${eur.format(f.resultado)} · 130 (IRPF): ${eur.format(p.aIngresar)}`);
        lines.push("El ZIP del cierre está en Contabilidad.");
      }
    }
  }

  // La idea más urgente del día
  const top = (await ideasNow(settings, now).catch(() => [])).find((i) => !i.id.startsWith("para-"));
  if (top) {
    lines.push("");
    lines.push(`<b>💡 Idea del día: ${h(top.titulo)}</b>`);
    lines.push(h(top.porque));
    lines.push(`→ ${h(top.accion)}`);
  }

  const ok = await sendTelegram(lines.join("\n"));
  return NextResponse.json({ ok });
}
