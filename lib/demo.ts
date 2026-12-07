// Datos inventados para probar el panel sin claves (solo con DEMO=1). Nunca se usan en producción.
import type { Inputs } from "./finance";
import type { AdDay, CampaignDay, Order, PrintfulOrder } from "./sources";
import { addDays, madridDay } from "./tz";

const PRODUCTOS = [
  ["Sudadera Euskal Herria", 34.99],
  ["Camiseta El Mejor Puto Pueblo", 17.99],
  ["Camiseta Acción Antifascista", 17.99],
  ["Camiseta Aquí no pasarán", 17.99],
  ["Gorro MCD", 22.99],
] as const;

function rand(seed: number) {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

export function demoInputs(now: Date): Inputs {
  const orders: Order[] = [];
  const printful: PrintfulOrder[] = [];
  const meta: AdDay[] = [];
  const google: AdDay[] = [];
  let id = 7000000000;
  for (let i = 0; i < 200; i++) {
    const ms = now.getTime() - i * 86400000;
    const day = madridDay(new Date(ms));
    const n = Math.floor(rand(i + 1) * 9) + (i < 10 ? 6 : 2);
    for (let k = 0; k < n; k++) {
      const t = ms - Math.floor(rand(i * 31 + k) * 86400000);
      if (t > now.getTime()) continue;
      const p = PRODUCTOS[Math.floor(rand(i * 7 + k) * PRODUCTOS.length)];
      const qty = rand(i * 13 + k) > 0.7 ? 2 : 1;
      const total = p[1] * qty + (rand(k + i) > 0.5 ? 0 : 3.9);
      id++;
      orders.push({ id, name: `#${4000 + id - 7000000000}`, createdMs: t, day: madridDay(new Date(t)), total, country: rand(id) > 0.9 ? "FR" : "ES", customerId: 900 + Math.floor(rand(id * 3) * 260), customerSinceMs: t - Math.floor(rand(id * 5) * 400) * 86400000, source: ["meta", "meta", "instagram", "google", "directo", "tiktok"][Math.floor(rand(id * 7) * 6)], items: [{ title: p[0], qty, amount: p[1] * qty, productId: PRODUCTOS.indexOf(p) + 1 }] });
      const gross = (p[1] > 30 ? 21.5 : 11.2) * qty + 4.49;
      printful.push({ id, externalId: String(id), createdMs: t + 3600000, day: madridDay(new Date(t + 3600000)), gross, vat: gross - gross / 1.21, status: "fulfilled" });
    }
    const d = addDays(madridDay(now), -i);
    meta.push({ day: d, spend: i < 1 ? 14 : 19 + rand(i) * 6, purchases: Math.round(rand(i + 3) * 5), value: rand(i + 4) * 160, clicks: 120 });
    google.push({ day: d, spend: 2 + rand(i + 9), purchases: Math.round(rand(i + 5) * 2), value: rand(i + 6) * 60, clicks: 8 });
  }
  return { orders, printful, meta, google };
}

export function demoCampaigns(now: Date): CampaignDay[] {
  const out: CampaignDay[] = [];
  const camps = [
    ["meta", "1", "CAMPAÑA 2026", 14, 0.9],
    ["meta", "2", "CAMPAÑA 2025", 13, 0.6],
    ["meta", "3", "OLENTZERO euskaraz", 3, 0],
    ["google", "4", "Búsqueda - Marca", 3, 0.8],
  ] as const;
  for (let i = 0; i < 120; i++) {
    const day = addDays(madridDay(now), -i);
    for (const [channel, id, name, spend, conv] of camps) {
      const purchases = Math.round(rand(i * 11 + Number(id)) * 4 * conv);
      out.push({ channel, id, name, day, spend: spend * (0.8 + rand(i + Number(id)) * 0.4), purchases, value: purchases * 33 });
    }
  }
  return out;
}
