import { test } from "node:test";
import assert from "node:assert/strict";
import { madridDay, madridMidnight, addDays } from "../lib/tz.ts";
import { resolvePeriod } from "../lib/periods.ts";
import { computeMoney } from "../lib/finance.ts";
import { DEFAULT_SETTINGS, parseSettings } from "../lib/settings.ts";

test("día de Madrid: 23:52 UTC de noviembre ya es el día siguiente", () => {
  assert.equal(madridDay(new Date("2026-11-12T23:52:03Z")), "2026-11-13");
  assert.equal(madridDay(new Date("2026-07-12T21:59:00Z")), "2026-07-12");
  assert.equal(madridDay(new Date("2026-07-12T22:00:00Z")), "2026-07-13");
});

test("medianoche de Madrid con y sin horario de verano", () => {
  assert.equal(madridMidnight("2026-12-06").toISOString(), "2026-12-05T23:00:00.000Z");
  assert.equal(madridMidnight("2026-07-01").toISOString(), "2026-06-30T22:00:00.000Z");
  // día del cambio de hora (29 mar 2026): empieza en invierno
  assert.equal(madridMidnight("2026-03-29").toISOString(), "2026-03-28T23:00:00.000Z");
  assert.equal(madridMidnight("2026-03-30").toISOString(), "2026-03-29T22:00:00.000Z");
});

test("periodos", () => {
  const now = new Date("2026-12-06T17:30:00Z"); // 18:30 en Madrid, domingo
  const t = resolvePeriod("today", now);
  assert.equal(t.current.from, "2026-12-06");
  assert.equal(t.previous.from, "2026-12-05");
  const w = resolvePeriod("week", now);
  assert.equal(w.current.from, "2026-11-30");
  assert.equal(w.previous.from, "2026-11-23");
  assert.equal(w.previous.to, "2026-11-29");
  const m = resolvePeriod("month", now);
  assert.equal(m.current.from, "2026-12-01");
  assert.equal(m.previous.from, "2026-11-01");
  assert.equal(m.previous.to, "2026-11-06");
  const q = resolvePeriod("quarter", now);
  assert.equal(q.current.from, "2026-10-01");
  assert.equal(q.previous.from, "2026-07-01");
  const r = resolvePeriod("range", now, "2026-11-01", "2026-11-10");
  assert.equal(r.previous.to, "2026-10-31");
  assert.equal(r.previous.from, "2026-10-22");
  const marchEnd = resolvePeriod("month", new Date("2026-03-31T10:00:00Z"));
  assert.equal(marchEnd.previous.to, "2026-02-28");
});

test("cuenta de resultados", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const day = "2026-12-06";
  const start = madridMidnight(day).getTime();
  const inputs = {
    orders: [
      { id: 1, name: "#1", createdMs: start + 3600e3, day, total: 121, country: "ES", items: [] },
      { id: 2, name: "#2", createdMs: start - 1000, day: "2026-12-05", total: 999, country: "ES", items: [] },
    ],
    printful: [{ id: 9, externalId: "1", createdMs: start + 7200e3, day, gross: 24.2, vat: 4.2, status: "fulfilled" }],
    meta: [{ day, spend: 10, purchases: 1, value: 121, clicks: 5 }],
    google: [{ day, spend: 2, purchases: 0, value: 0, clicks: 1 }],
  };
  const m = computeMoney(inputs, { from: day, to: day }, DEFAULT_SETTINGS, now);
  assert.equal(m.orders, 1);
  assert.equal(m.revenue, 121);
  assert.equal(m.vat, 21);
  assert.equal(m.netRevenue, 100);
  assert.equal(m.cogs, 20);
  assert.equal(m.fees, 3.81); // 121 × 2,9 % + 0,30
  assert.equal(m.ads, 12);
  assert.equal(m.fixed, 2.93); // 89 × 12 / 365
  assert.equal(m.profit, 61.26);
  assert.equal(m.cash, 78.06);
});

test("publi del periodo anterior a medias se reparte por horas", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const day = "2026-12-06";
  const start = madridMidnight(day).getTime();
  const inputs = { orders: [], printful: [], meta: [{ day, spend: 24, purchases: 0, value: 0, clicks: 0 }], google: [] };
  const m = computeMoney(inputs, { from: day, to: day, untilMs: start + 6 * 3600e3 }, DEFAULT_SETTINGS, now);
  assert.equal(m.ads, 6);
});

test("ajustes raros se ignoran", () => {
  assert.deepEqual(parseSettings('{"ivaPct":-5,"feePct":"x","autonomosMes":300}'), { ...DEFAULT_SETTINGS, autonomosMes: 300 });
  assert.deepEqual(parseSettings("no-json"), DEFAULT_SETTINGS);
  void addDays;
});
