import { test } from "node:test";
import assert from "node:assert/strict";
import { syncLedger } from "../../lib/ledger";
import { sql, rowToApunte } from "../../lib/db";
import { f69, m130 } from "../../lib/taxes";
import { state } from "./mock-sources";

const opts = { ivaPct: 21, autonomosMes: 89, feePct: 2.9, feeFixed: 0.3 };

test("libro: sincroniza, numera, no duplica, anula cancelados", async () => {
  const db = sql();
  await db`drop table if exists apuntes, contadores, sincronizaciones`.catch(() => {});
  const r = await syncLedger("2026-10-15", "2026-12-07", opts);
  assert.deepEqual(r.errores, []);
  let rows = (await db`select * from apuntes order by fecha, id`).map(rowToApunte);
  const ventas = rows.filter((a) => a.tipo === "venta");
  assert.equal(ventas.length, 3);
  assert.deepEqual(ventas.map((v) => v.numero), ["MCD-2026-00001", "MCD-2026-00002", "MCD-2026-00003"]);
  // venta sin tax de Shopify: IVA calculado
  assert.equal(ventas[2].cuota_iva, 6.07);
  // segunda vez: igual
  await syncLedger("2026-10-15", "2026-12-07", opts);
  const n2 = (await db`select count(*)::int c from apuntes`)[0].c;
  assert.equal(n2, rows.length);
  // gasto manual no se pisa
  await db`insert into apuntes (fecha,tipo,origen,ref,base,cuota_iva,total,regimen) values ('2026-11-02','gasto','manual','x1',10,2.1,12.1,'general')`;
  // cancelado -> anulado, numero se conserva
  state.cancelled = true;
  await syncLedger("2026-10-15", "2026-12-07", opts);
  rows = (await db`select * from apuntes order by fecha, id`).map(rowToApunte);
  const v2 = rows.find((a) => a.origen === "shopify" && a.ref === "2")!;
  assert.equal(v2.total, 0);
  assert.equal(v2.numero, "MCD-2026-00002");
  // meta de octubre: mes completo, no parcial
  const metaOct = rows.find((a) => a.origen === "meta" && a.ref === "2026-10")!;
  assert.equal(metaOct.base, 100);
  assert.equal(metaOct.fecha, "2026-10-31");
  const q4 = rows.filter((a) => a.fecha >= "2026-10-01");
  const f = f69(q4);
  console.log(JSON.stringify(f), JSON.stringify(m130(rows, 4, 2026, 20)));
  assert.equal(f.devengadoGeneral.cuota, r2(5.55 + 6.07));
  assert.equal(f.devengadoIsp.base, 310);
  await db.end();
});
const r2 = (n: number) => Math.round(n * 100) / 100;
