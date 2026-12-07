// Fuentes falsas para probar el libro contra un Postgres local.
export const state = { cancelled: false };
export async function fetchShopifyLedgerOrders() {
  const o = [
    { id: 1, name: "#1001", day: "2026-10-05", total: 31.99, tax: 5.55, customer: "Ane", country: "ES" },
    { id: 2, name: "#1002", day: "2026-11-20", total: 17.99, tax: 3.12, customer: "Mikel", country: "ES" },
    { id: 3, name: "#1003", day: "2026-12-03", total: 34.99, tax: 0, customer: "Laia", country: "ES" },
  ];
  return state.cancelled ? o.filter((x) => x.id !== 2) : o;
}
export async function fetchPrintfulOrders() {
  const ms = (d: string) => new Date(d + "T12:00:00Z").getTime();
  return [
    { id: 501, day: "2026-10-05", createdMs: ms("2026-10-05"), gross: 25.1, vat: 4.36, externalId: "1" },
    { id: 502, day: "2026-11-21", createdMs: ms("2026-11-21"), gross: 12.5, vat: 0, externalId: "2" },
  ];
}
export async function fetchMetaDays() {
  return [
    { day: "2026-10-10", spend: 100, purchases: 1, value: 0, clicks: 0 },
    { day: "2026-11-10", spend: 200, purchases: 1, value: 0, clicks: 0 },
  ];
}
export async function fetchGoogleDays() {
  return [{ day: "2026-12-01", spend: 10, purchases: 0, value: 0, clicks: 0 }];
}
