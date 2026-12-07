// Lectura directa de las API (solo en servidor). Las claves salen de las variables de
// entorno de Vercel y nunca se mandan al navegador ni aparecen en los errores.
import "server-only";
import { cached } from "./cache";
import { madridDay } from "./tz";

export type Order = {
  id: number;
  name: string;
  createdMs: number;
  day: string;
  total: number; // con IVA, después de reembolsos
  country: string;
  items: { title: string; qty: number; amount: number; productId: number | null }[];
  customerId?: number | null;
  customerSinceMs?: number | null; // cuándo se creó el cliente en Shopify
  source?: string; // de dónde llegó: meta, google, instagram, tiktok, directo, otros
};

/** Canal de llegada a partir de la página de entrada y la web de origen del pedido. */
export function orderSource(landing: string, referrer: string, sourceName: string): string {
  const l = (landing || "").toLowerCase();
  const r = (referrer || "").toLowerCase();
  if (/fbclid|utm_source=(facebook|fb|ig|instagram|meta)/.test(l)) return "meta";
  if (/gclid|gbraid|wbraid|utm_source=google/.test(l)) return "google";
  if (/ttclid|utm_source=tiktok/.test(l) || r.includes("tiktok")) return "tiktok";
  if (r.includes("instagram")) return "instagram";
  if (r.includes("facebook") || r.includes("fb.")) return "meta";
  if (r.includes("google")) return "google";
  if (sourceName && !["web", "shopify_draft_order", ""].includes(sourceName)) return "otros";
  if (!r) return "directo";
  return "otros";
}

export type CampaignDay = { channel: "meta" | "google"; id: string; name: string; day: string; spend: number; purchases: number; value: number };

export type PrintfulOrder = {
  id: number;
  externalId: string;
  createdMs: number;
  day: string;
  gross: number; // lo que cobra Printful (IVA incl.)
  vat: number;
  status: string;
};

export type AdDay = { day: string; spend: number; purchases: number; value: number; clicks: number };

const UA = "MCD-Ganancias/1.0";

function safeError(source: string, status?: number): Error {
  return new Error(status ? `${source}: error HTTP ${status}` : `${source}: no responde`);
}

// ---------- Shopify ----------
const SHOP = () => process.env.SHOPIFY_STORE_DOMAIN || "me-cago-en-el-diablo.myshopify.com";
const SHOPIFY_API = "2025-01";
let shopToken: { token: string; exp: number } | null = null;

async function shopifyToken(force = false): Promise<string> {
  if (!force && shopToken && Date.now() < shopToken.exp) return shopToken.token;
  const id = process.env.SHOPIFY_CLIENT_ID;
  const secret = process.env.SHOPIFY_CLIENT_SECRET;
  if (id && secret) {
    try {
      const r = await fetch(`https://${SHOP()}/admin/oauth/access_token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_id: id, client_secret: secret, grant_type: "client_credentials" }),
        cache: "no-store",
      });
      if (r.ok) {
        const d = await r.json();
        if (d.access_token) {
          shopToken = { token: d.access_token, exp: Date.now() + ((d.expires_in || 86400) - 600) * 1000 };
          return shopToken.token;
        }
      }
    } catch {
      /* se usa el token fijo */
    }
  }
  const fixed = process.env.SHOPIFY_ACCESS_TOKEN || "";
  if (!fixed) throw new Error("Shopify: faltan las claves");
  shopToken = { token: fixed, exp: Date.now() + 3600 * 1000 };
  return fixed;
}

export function fetchShopifyOrders(startMs: number, endMs: number): Promise<Order[]> {
  return cached(`shopify:${startMs}:${endMs}`, async () => {
    const fields = "id,name,created_at,current_total_price,cancelled_at,financial_status,test,line_items,shipping_address,billing_address,customer,landing_site,referring_site,source_name";
    let url: string | null =
      `https://${SHOP()}/admin/api/${SHOPIFY_API}/orders.json?status=any&limit=250` +
      `&created_at_min=${new Date(startMs).toISOString()}&created_at_max=${new Date(endMs).toISOString()}&fields=${fields}`;
    const out: Order[] = [];
    let token = await shopifyToken();
    let retried = false;
    for (let page = 0; url && page < 40; page++) {
      const r: Response = await fetch(url, { headers: { "x-shopify-access-token": token, "user-agent": UA }, cache: "no-store" });
      if (r.status === 401 && !retried) {
        retried = true;
        token = await shopifyToken(true);
        page--;
        continue;
      }
      if (!r.ok) throw safeError("Shopify", r.status);
      const d = await r.json();
      for (const o of d.orders || []) {
        if (o.test || o.cancelled_at) continue;
        if (o.financial_status === "refunded" || o.financial_status === "voided") continue;
        const createdMs = Date.parse(o.created_at);
        const total = Number(o.current_total_price) || 0;
        if (total <= 0) continue;
        out.push({
          id: o.id,
          name: o.name,
          createdMs,
          day: madridDay(new Date(createdMs)),
          total,
          country: (o.shipping_address || o.billing_address || {}).country_code || "",
          items: (o.line_items || []).map((li: any) => ({
            title: String(li.title || ""),
            qty: Number(li.quantity) || 0,
            amount: (Number(li.price) || 0) * (Number(li.quantity) || 0) - (Number(li.total_discount) || 0),
            productId: li.product_id ? Number(li.product_id) : null,
          })),
          customerId: o.customer?.id ? Number(o.customer.id) : null,
          customerSinceMs: o.customer?.created_at ? Date.parse(o.customer.created_at) : null,
          source: orderSource(o.landing_site || "", o.referring_site || "", o.source_name || ""),
        });
      }
      const link = r.headers.get("link") || "";
      const next = link.split(",").find((p) => p.includes('rel="next"'));
      url = next ? (next.match(/<([^>]+)>/)?.[1] ?? null) : null;
    }
    return out;
  });
}

/** Pedidos con lo necesario para el libro de facturas (sin caché: es para contabilidad). */
export type LedgerOrder = { id: number; name: string; day: string; total: number; tax: number; customer: string; country: string };

export async function fetchShopifyLedgerOrders(startMs: number, endMs: number): Promise<LedgerOrder[]> {
  const fields = "id,name,created_at,current_total_price,current_total_tax,cancelled_at,financial_status,test,billing_address,shipping_address,customer";
  let url: string | null =
    `https://${SHOP()}/admin/api/${SHOPIFY_API}/orders.json?status=any&limit=250` +
    `&created_at_min=${new Date(startMs).toISOString()}&created_at_max=${new Date(endMs).toISOString()}&fields=${fields}`;
  const out: LedgerOrder[] = [];
  let token = await shopifyToken();
  let retried = false;
  for (let page = 0; url && page < 80; page++) {
    const r: Response = await fetch(url, { headers: { "x-shopify-access-token": token, "user-agent": UA }, cache: "no-store" });
    if (r.status === 401 && !retried) {
      retried = true;
      token = await shopifyToken(true);
      page--;
      continue;
    }
    if (!r.ok) throw safeError("Shopify", r.status);
    const d = await r.json();
    for (const o of d.orders || []) {
      if (o.test || o.cancelled_at) continue;
      if (o.financial_status === "refunded" || o.financial_status === "voided") continue;
      const total = Number(o.current_total_price) || 0;
      if (total <= 0) continue;
      const addr = o.billing_address || o.shipping_address || {};
      const name = [addr.first_name || o.customer?.first_name, addr.last_name || o.customer?.last_name].filter(Boolean).join(" ");
      out.push({
        id: o.id,
        name: o.name,
        day: madridDay(new Date(Date.parse(o.created_at))),
        total,
        tax: Number(o.current_total_tax) || 0,
        customer: addr.company || name,
        country: addr.country_code || "",
      });
    }
    const link = r.headers.get("link") || "";
    const next = link.split(",").find((p) => p.includes('rel="next"'));
    url = next ? (next.match(/<([^>]+)>/)?.[1] ?? null) : null;
  }
  return out;
}

// ---------- Printful ----------
const SKIP_PRINTFUL = new Set(["draft", "canceled", "cancelled", "failed"]);

export function fetchPrintfulOrders(startMs: number): Promise<PrintfulOrder[]> {
  // La caché se agrupa por día de inicio para reutilizarla entre peticiones
  const startDay = madridDay(new Date(startMs));
  return cached(`printful:${startDay}`, async () => {
    const token = process.env.PRINTFUL_API_KEY;
    if (!token) throw new Error("Printful: falta la clave");
    const out: PrintfulOrder[] = [];
    const page = async (offset: number) => {
      const r = await fetch(`https://api.printful.com/orders?limit=100&offset=${offset}`, {
        headers: { authorization: `Bearer ${token}`, "user-agent": UA },
        cache: "no-store",
      });
      if (!r.ok) throw safeError("Printful", r.status);
      const d = await r.json();
      return (d.result || []) as any[];
    };
    // Se piden 5 páginas a la vez (de más nuevo a más viejo) hasta llegar a pedidos anteriores al inicio
    let done = false;
    for (let base = 0; base < 10000 && !done; base += 500) {
      const pages = await Promise.all([0, 1, 2, 3, 4].map((k) => page(base + k * 100)));
      for (const batch of pages) {
        if (done) break;
        let older = 0;
        for (const o of batch) {
          const createdMs = Number(o.created) * 1000; // Printful da segundos UTC
          if (createdMs < startMs - 86400000) {
            older++;
            continue;
          }
          if (SKIP_PRINTFUL.has(String(o.status))) continue;
          out.push({
            id: Number(o.id) || 0,
            externalId: String(o.external_id || ""),
            createdMs,
            day: madridDay(new Date(createdMs)),
            gross: Number(o.costs?.total) || 0,
            vat: Number(o.costs?.vat) || 0,
            status: String(o.status),
          });
        }
        if (batch.length < 100 || older === batch.length) done = true;
      }
    }
    return out;
  });
}

// ---------- Meta Ads ----------
export function fetchMetaDays(from: string, to: string): Promise<AdDay[]> {
  return cached(`meta:${from}:${to}`, async () => {
    const token = process.env.META_USER_ACCESS_TOKEN || process.env.META_ADS_TOKEN;
    const raw = process.env.META_AD_ACCOUNT_ID;
    if (!token || !raw) throw new Error("Meta: faltan las claves");
    const acc = raw.startsWith("act_") ? raw : `act_${raw}`;
    const range = encodeURIComponent(JSON.stringify({ since: from, until: to }));
    let url: string | null =
      `https://graph.facebook.com/v19.0/${acc}/insights?level=account&time_increment=1` +
      `&fields=spend,clicks,actions,action_values&time_range=${range}&limit=500&access_token=${encodeURIComponent(token)}`;
    const out: AdDay[] = [];
    for (let i = 0; url && i < 20; i++) {
      const r: Response = await fetch(url, { headers: { "user-agent": UA }, cache: "no-store" });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        const code = e?.error?.code;
        throw new Error(code === 190 ? "Meta: el token ha caducado" : `Meta: error HTTP ${r.status}`);
      }
      const d = await r.json();
      for (const row of d.data || []) {
        const pick = (arr: any[] | undefined) => {
          const list = arr || [];
          const hit = list.find((a) => a.action_type === "omni_purchase") || list.find((a) => a.action_type === "purchase");
          return hit ? Number(hit.value) || 0 : 0;
        };
        out.push({
          day: row.date_start,
          spend: Number(row.spend) || 0,
          clicks: Number(row.clicks) || 0,
          purchases: pick(row.actions),
          value: pick(row.action_values),
        });
      }
      url = d.paging?.next || null;
    }
    return out;
  });
}

/** Gasto y compras por campaña y día (Meta). */
export function fetchMetaCampaigns(from: string, to: string): Promise<CampaignDay[]> {
  return cached(`metac:${from}:${to}`, async () => {
    const token = process.env.META_USER_ACCESS_TOKEN || process.env.META_ADS_TOKEN;
    const raw = process.env.META_AD_ACCOUNT_ID;
    if (!token || !raw) throw new Error("Meta: faltan las claves");
    const acc = raw.startsWith("act_") ? raw : `act_${raw}`;
    const range = encodeURIComponent(JSON.stringify({ since: from, until: to }));
    let url: string | null =
      `https://graph.facebook.com/v19.0/${acc}/insights?level=campaign&time_increment=1` +
      `&fields=campaign_id,campaign_name,spend,actions,action_values&time_range=${range}&limit=500&access_token=${encodeURIComponent(token)}`;
    const out: CampaignDay[] = [];
    for (let i = 0; url && i < 30; i++) {
      const r: Response = await fetch(url, { headers: { "user-agent": UA }, cache: "no-store" });
      if (!r.ok) throw new Error(`Meta: error HTTP ${r.status}`);
      const d = await r.json();
      for (const row of d.data || []) {
        const pick = (arr: any[] | undefined) => {
          const list = arr || [];
          const hit = list.find((a) => a.action_type === "omni_purchase") || list.find((a) => a.action_type === "purchase");
          return hit ? Number(hit.value) || 0 : 0;
        };
        out.push({
          channel: "meta",
          id: String(row.campaign_id),
          name: String(row.campaign_name || "Campaña"),
          day: row.date_start,
          spend: Number(row.spend) || 0,
          purchases: pick(row.actions),
          value: pick(row.action_values),
        });
      }
      url = d.paging?.next || null;
    }
    return out;
  });
}

// ---------- Google Ads ----------
let gToken: { token: string; exp: number } | null = null;

async function googleToken(): Promise<string> {
  if (gToken && Date.now() < gToken.exp) return gToken.token;
  const refresh = process.env.GOOGLE_ADS_REFRESH_TOKEN;
  const pairs = [
    [process.env.GOOGLE_ADS_CLIENT_ID, process.env.GOOGLE_ADS_CLIENT_SECRET],
    [process.env.GOOGLE_ADS_FALLBACK_CLIENT_ID, process.env.GOOGLE_ADS_FALLBACK_CLIENT_SECRET],
  ].filter(([a, b]) => a && b) as [string, string][];
  if (!refresh || !pairs.length) throw new Error("Google: faltan las claves");
  for (const [id, secret] of pairs) {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: refresh, grant_type: "refresh_token" }),
      cache: "no-store",
    });
    if (r.ok) {
      const d = await r.json();
      gToken = { token: d.access_token, exp: Date.now() + ((d.expires_in || 3600) - 120) * 1000 };
      return gToken.token;
    }
  }
  throw new Error("Google: no se pudo renovar el acceso");
}

export function fetchGoogleDays(from: string, to: string): Promise<AdDay[]> {
  return cached(`google:${from}:${to}`, async () => {
    const cid = (process.env.GOOGLE_ADS_CUSTOMER_ID || "").replace(/\D/g, "");
    const dev = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    if (!cid) throw new Error("Google: faltan las claves");
    const token = await googleToken();
    const query =
      "SELECT segments.date, metrics.cost_micros, metrics.clicks, metrics.conversions, metrics.conversions_value " +
      `FROM customer WHERE segments.date BETWEEN '${from}' AND '${to}'`;
    const r = await fetch(`https://googleads.googleapis.com/v23/customers/${cid}/googleAds:searchStream`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        ...(dev ? { "developer-token": dev } : {}),
        "login-customer-id": process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/\D/g, "") || cid,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query }),
      cache: "no-store",
    });
    if (!r.ok) throw new Error(dev ? `Google: error HTTP ${r.status}` : "Google: falta el developer token de Google Ads");
    const d = await r.json();
    const byDay = new Map<string, AdDay>();
    for (const batch of d || []) {
      for (const row of batch.results || []) {
        const day = row.segments?.date;
        if (!day) continue;
        const cur = byDay.get(day) || { day, spend: 0, purchases: 0, value: 0, clicks: 0 };
        cur.spend += Number(row.metrics?.costMicros || 0) / 1e6;
        cur.clicks += Number(row.metrics?.clicks || 0);
        cur.purchases += Number(row.metrics?.conversions || 0);
        cur.value += Number(row.metrics?.conversionsValue || 0);
        byDay.set(day, cur);
      }
    }
    return [...byDay.values()];
  });
}

/** Gasto y conversiones por campaña y día (Google). */
export function fetchGoogleCampaigns(from: string, to: string): Promise<CampaignDay[]> {
  return cached(`googlec:${from}:${to}`, async () => {
    const cid = (process.env.GOOGLE_ADS_CUSTOMER_ID || "").replace(/\D/g, "");
    const dev = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    if (!cid) throw new Error("Google: faltan las claves");
    const token = await googleToken();
    const query =
      "SELECT campaign.id, campaign.name, segments.date, metrics.cost_micros, metrics.conversions, metrics.conversions_value " +
      `FROM campaign WHERE segments.date BETWEEN '${from}' AND '${to}' AND metrics.cost_micros > 0`;
    const r = await fetch(`https://googleads.googleapis.com/v23/customers/${cid}/googleAds:searchStream`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        ...(dev ? { "developer-token": dev } : {}),
        "login-customer-id": process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/\D/g, "") || cid,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query }),
      cache: "no-store",
    });
    if (!r.ok) throw new Error(`Google: error HTTP ${r.status}`);
    const d = await r.json();
    const out: CampaignDay[] = [];
    for (const batch of d || [])
      for (const row of batch.results || [])
        out.push({
          channel: "google",
          id: String(row.campaign?.id),
          name: String(row.campaign?.name || "Campaña"),
          day: row.segments?.date,
          spend: Number(row.metrics?.costMicros || 0) / 1e6,
          purchases: Number(row.metrics?.conversions || 0),
          value: Number(row.metrics?.conversionsValue || 0),
        });
    return out;
  });
}

/** Comisiones reales de Shopify Payments (transacciones del saldo). Necesita el permiso read_shopify_payments_payouts. */
export function fetchPaymentFees(startMs: number, endMs: number): Promise<{ day: string; fee: number }[]> {
  return cached(`fees:${startMs}:${endMs}`, async () => {
    const token = await shopifyToken();
    let url: string | null =
      `https://${SHOP()}/admin/api/${SHOPIFY_API}/shopify_payments/balance/transactions.json?limit=250` +
      `&processed_at_min=${new Date(startMs).toISOString()}&processed_at_max=${new Date(endMs).toISOString()}`;
    const out: { day: string; fee: number }[] = [];
    for (let i = 0; url && i < 80; i++) {
      const r: Response = await fetch(url, { headers: { "x-shopify-access-token": token, "user-agent": UA }, cache: "no-store" });
      if (!r.ok) throw safeError("Shopify Payments", r.status);
      const d = await r.json();
      for (const t of d.transactions || []) {
        const ms = Date.parse(t.processed_at);
        if (!(ms >= startMs && ms < endMs)) continue;
        out.push({ day: madridDay(new Date(ms)), fee: Number(t.fee) || 0 });
      }
      const link = r.headers.get("link") || "";
      const next = link.split(",").find((p) => p.includes('rel="next"'));
      url = next ? (next.match(/<([^>]+)>/)?.[1] ?? null) : null;
    }
    return out;
  });
}

/** Foto principal de cada producto (para enseñar lo que más se vende). */
export function fetchProductImages(ids: number[]): Promise<Record<string, string>> {
  const uniq = [...new Set(ids)].sort((a, b) => a - b).slice(0, 100);
  if (!uniq.length) return Promise.resolve({});
  return cached(`images:${uniq.join(",")}`, async () => {
    const token = await shopifyToken();
    const r = await fetch(`https://${SHOP()}/admin/api/${SHOPIFY_API}/products.json?ids=${uniq.join(",")}&fields=id,image&limit=100`, {
      headers: { "x-shopify-access-token": token, "user-agent": UA },
      cache: "no-store",
    });
    if (!r.ok) return {};
    const d = await r.json();
    const out: Record<string, string> = {};
    for (const p of d.products || []) {
      const src = p.image?.src;
      if (src) out[String(p.id)] = src.includes("?") ? `${src}&width=400` : `${src}?width=400`;
    }
    return out;
  }, 60 * 60 * 1000);
}
