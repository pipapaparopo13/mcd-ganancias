"use client";
import { useCallback, useEffect, useState } from "react";
import type { Settings } from "@/lib/settings";
import type { Apunte } from "@/lib/db";
import type { F69, M130 } from "@/lib/taxes";

type Imp = {
  ok: boolean;
  error?: string;
  periodo: { year: number; tri: number; from: string; to: string };
  f69: F69;
  m130: M130;
  cuentas: { ventas: number; compras: number; gastos: number; sinFactura: number };
};

const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions);
const money = (v: number) => eur.format(Math.abs(v) < 0.005 ? 0 : v);
const ORIGEN: Record<string, string> = { shopify: "Shopify", printful: "Printful", meta: "Meta", google: "Google", autonomos: "Autónomos", comisiones: "Comisiones", manual: "A mano" };

function currentQuarter() {
  const t = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
  return { year: Number(t.slice(0, 4)), tri: Math.floor((Number(t.slice(5, 7)) - 1) / 3) + 1 };
}

export default function Contabilidad({ settings }: { settings: Settings }) {
  const cq = currentQuarter();
  const [year, setYear] = useState(cq.year);
  const [tri, setTri] = useState(cq.tri);
  const [imp, setImp] = useState<Imp | null>(null);
  const [rows, setRows] = useState<Apunte[]>([]);
  const [tipo, setTipo] = useState<"venta" | "compra" | "gasto">("gasto");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastSync, setLastSync] = useState<string>("");

  const load = useCallback(async () => {
    setMsg("");
    const r = await fetch(`/api/contabilidad/impuestos?anio=${year}&trimestre=${tri}&pct130=${settings.pct130}`, { cache: "no-store" });
    const j = await r.json().catch(() => ({ ok: false, error: "Error" }));
    if (!j.ok) {
      setImp(null);
      setMsg(j.error || "No se ha podido leer la contabilidad");
      return;
    }
    setImp(j);
    const l = await fetch(`/api/contabilidad/libro?desde=${j.periodo.from}&hasta=${j.periodo.to}&tipo=${tipo}`, { cache: "no-store" }).then((x) => x.json());
    if (l.ok) {
      setRows(l.rows);
      setLastSync(l.lastSync ? new Date(l.lastSync.cuando).toLocaleString("es-ES", { timeZone: "Europe/Madrid", dateStyle: "short", timeStyle: "short" }) : "");
    }
  }, [year, tri, tipo, settings.pct130]);

  useEffect(() => {
    load();
  }, [load]);

  async function sync() {
    setBusy(true);
    setMsg("Sincronizando desde el 1 de enero… puede tardar un minuto.");
    const r = await fetch("/api/contabilidad/sincronizar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ desde: `${year}-01-01`, ajustes: JSON.stringify(settings) }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "Sin conexión" }));
    setBusy(false);
    setMsg(r.ok ? `Hecho: ${r.ventas} ventas, ${r.compras} compras, ${r.gastos} gastos.${r.errores?.length ? ` Avisos: ${r.errores.join(" · ")}` : ""}` : r.error || "Error");
    load();
  }

  async function addGasto(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    const r = await fetch("/api/contabilidad/gasto", { method: "POST", body: new FormData(form) }).then((x) => x.json()).catch(() => ({ ok: false, error: "Sin conexión" }));
    setBusy(false);
    if (r.ok) {
      form.reset();
      setMsg("Gasto guardado.");
      load();
    } else setMsg(r.error || "Error");
  }

  async function attach(id: number, file: File) {
    const fd = new FormData();
    fd.set("id", String(id));
    fd.set("archivo", file);
    const r = await fetch("/api/contabilidad/gasto", { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ ok: false }));
    setMsg(r.ok ? "Factura adjuntada." : r.error || "Error al subir");
    load();
  }

  async function remove(id: number) {
    if (!window.confirm("¿Borrar este gasto? No se puede deshacer.")) return;
    await fetch(`/api/contabilidad/gasto?id=${id}`, { method: "DELETE" });
    load();
  }

  const f = imp?.f69;
  const m = imp?.m130;
  return (
    <div className="stack">
      <div className="pbar" style={{ marginTop: 0 }}>
        <div>
          <h2>Contabilidad e impuestos</h2>
          <p>Navarra · {lastSync ? `última sincronización ${lastSync}` : "sin sincronizar todavía"}</p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <div className="seg" role="group" aria-label="Trimestre">
            {[1, 2, 3, 4].map((q) => (
              <button key={q} aria-pressed={tri === q} onClick={() => setTri(q)}>
                {q}T
              </button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Año">
            {[cq.year - 1, cq.year].map((y) => (
              <button key={y} aria-pressed={year === y} onClick={() => setYear(y)}>
                {y}
              </button>
            ))}
          </div>
          <button className="btn" onClick={sync} disabled={busy}>
            Sincronizar
          </button>
        </div>
      </div>

      {msg && <p className="alert" style={{ borderColor: "var(--line-2)", background: "var(--card)", color: "var(--tx)" }}>{msg}</p>}

      {f && m && imp && (
        <>
          <div className="grid two">
            <section className="card">
              <div className="hero-top">
                <p className="lbl">IVA · F69 · {tri}.º trimestre {year}</p>
                <span className={`badge ${f.resultado > 0 ? "bad" : "good"}`}>{f.resultado > 0 ? "A ingresar" : "A compensar"}</span>
              </div>
              <div className="big2 num" style={{ fontSize: 40, fontWeight: 700, margin: "8px 0 2px" }}>{money(Math.abs(f.resultado))}</div>
              <div className="rows">
                <Row l="Ventas al 21 % (base)" v={money(f.devengadoGeneral.base)} p={money(f.devengadoGeneral.cuota)} />
                <Row l="Servicios de la UE, inversión del sujeto pasivo (base)" v={money(f.devengadoIsp.base)} p={money(f.devengadoIsp.cuota)} />
                <Row l="Total IVA devengado" v={money(f.totalDevengado)} total />
                <Row l="IVA soportado deducible (facturas españolas)" v={money(f.deducibleInterior.cuota)} p={`base ${money(f.deducibleInterior.base)}`} />
                <Row l="Deducible por inversión del sujeto pasivo" v={money(f.deducibleIsp.cuota)} />
                <Row l="Total a deducir" v={money(f.totalDeducible)} total />
              </div>
            </section>
            <section className="card">
              <div className="hero-top">
                <p className="lbl">IRPF · 130 · {tri}.º trimestre {year}</p>
                <span className={`badge ${m.aIngresar > 0 ? "bad" : "good"}`}>{m.aIngresar > 0 ? "A ingresar" : "Sin pago"}</span>
              </div>
              <div className="big2 num" style={{ fontSize: 40, fontWeight: 700, margin: "8px 0 2px" }}>{money(m.aIngresar)}</div>
              <div className="rows">
                <Row l="Ingresos del año hasta el trimestre (sin IVA)" v={money(m.ingresos)} />
                <Row l="Gastos deducibles del año" v={money(m.gastos)} />
                <Row l="Rendimiento neto" v={money(m.rendimiento)} total />
                <Row l="Reducción del 5 % (estimación directa simplificada)" v={`− ${money(m.reduccion)}`} />
                <Row l="Rendimiento reducido" v={money(m.reducido)} p={`al año ${money(m.anualizado)}`} />
                <Row l={`${m.pct} % (tramo de Navarra)`} v={money(m.cuota)} />
                <Row l="Pagado en trimestres anteriores" v={`− ${money(m.pagosAnteriores)}`} />
                <Row l="A ingresar este trimestre" v={money(m.aIngresar)} total />
              </div>
            </section>
          </div>
          {f.avisos.length > 0 && (
            <section className="card">
              <p className="lbl">Antes de presentar</p>
              <ul style={{ margin: "10px 0 0", paddingLeft: 18, color: "var(--tx-2)", display: "grid", gap: 6 }}>
                {f.avisos.map((a) => <li key={a}>{a}</li>)}
                {imp.cuentas.sinFactura > 0 && <li>Faltan {imp.cuentas.sinFactura} facturas de compras o gastos por adjuntar (PDF).</li>}
                <li>Modelo 130, modalidad segunda (rendimiento del año en curso, tramos 6/12/18/24 % de Hacienda Foral). Si llevas más de 2 años de alta y no elegiste la segunda en el 1T, se aplica la primera (rendimiento de hace dos años): confírmalo antes de presentar. Plazo del 4T: hasta el 31 de enero.</li>
                <li>Estos son borradores. Los presentas tú o tu gestoría en la sede de Hacienda Foral de Navarra.</li>
              </ul>
            </section>
          )}
        </>
      )}

      <section className="card">
        <div className="hero-top">
          <p className="lbl">Libro de registro</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <div className="seg" role="group" aria-label="Tipo">
              {(["venta", "compra", "gasto"] as const).map((t) => (
                <button key={t} aria-pressed={tipo === t} onClick={() => setTipo(t)}>
                  {t === "venta" ? `Ventas${imp ? ` (${imp.cuentas.ventas})` : ""}` : t === "compra" ? `Compras${imp ? ` (${imp.cuentas.compras})` : ""}` : `Gastos${imp ? ` (${imp.cuentas.gastos})` : ""}`}
                </button>
              ))}
            </div>
            {imp && (
              <a className="btn" href={`/api/contabilidad/exportar?desde=${imp.periodo.from}&hasta=${imp.periodo.to}`}>
                Descargar Excel (CSV)
              </a>
            )}
          </div>
        </div>
        {rows.length === 0 ? (
          <p className="sub" style={{ marginTop: 14 }}>Nada en este trimestre todavía. Pulsa «Sincronizar».</p>
        ) : (
          <ul className="list">
            {rows.slice(0, 300).map((a) => (
              <li key={a.id} style={{ gridTemplateColumns: "1fr auto" }}>
                <span>
                  <span className="t">{a.contraparte || ORIGEN[a.origen]}</span>{" "}
                  <span className="s">
                    {a.numero ? `· ${a.numero} ` : ""}· {ORIGEN[a.origen] || a.origen}
                    {a.estimado ? " · estimado" : ""}
                    {a.regimen === "isp" ? " · ISP" : ""}
                  </span>
                  <br />
                  <span className="s">
                    {a.fecha} · {a.concepto}
                    {a.notas ? ` · ${a.notas}` : ""}
                  </span>
                  <br />
                  <span className="s">
                    {a.tipo === "venta" ? (
                      <a href={`/factura/${a.id}`} target="_blank" rel="noreferrer" style={{ color: "var(--tx)" }}>Ver factura</a>
                    ) : a.archivo_url ? (
                      <a href={`/api/contabilidad/archivo?id=${a.id}`} target="_blank" rel="noreferrer" style={{ color: "var(--green)" }}>Factura adjunta</a>
                    ) : a.origen !== "autonomos" && a.origen !== "comisiones" ? (
                      <label style={{ cursor: "pointer", color: "var(--tx)" }}>
                        Adjuntar factura
                        <input type="file" accept="application/pdf,image/*" hidden onChange={(e) => e.target.files?.[0] && attach(a.id, e.target.files[0])} />
                      </label>
                    ) : null}
                    {a.origen === "manual" && (
                      <button onClick={() => remove(a.id)} style={{ background: "none", border: 0, color: "var(--red)", cursor: "pointer", marginLeft: 12, padding: 0 }}>
                        Borrar
                      </button>
                    )}
                  </span>
                </span>
                <span className="v">
                  <span className="t">{money(a.total)}</span>
                  <br />
                  <span className="s">base {money(a.base)}</span>
                  <br />
                  <span className="s">IVA {money(a.cuota_iva)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <p className="lbl">Añadir un gasto con su factura</p>
        <p className="sub">Para todo lo que no llega solo: material, envíos, gestoría, móvil, software…</p>
        <form className="form" onSubmit={addGasto} style={{ maxWidth: "none", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
          <label className="field"><span>Fecha de la factura</span><input name="fecha" type="date" required /></label>
          <label className="field"><span>Proveedor</span><input name="proveedor" required /></label>
          <label className="field"><span>NIF del proveedor</span><input name="nif" /></label>
          <label className="field"><span>Nº de factura</span><input name="numero" /></label>
          <label className="field"><span>Concepto</span><input name="concepto" /></label>
          <label className="field"><span>Base (sin IVA, €)</span><input name="base" inputMode="decimal" required /></label>
          <label className="field"><span>IVA (%)</span><input name="tipo_iva" inputMode="decimal" defaultValue="21" /></label>
          <label className="field"><span>Factura (PDF o foto)</span><input name="archivo" type="file" accept="application/pdf,image/*" /></label>
          <div style={{ display: "flex", alignItems: "end" }}>
            <button className="solid" disabled={busy}>Guardar gasto</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function Row({ l, v, p, total }: { l: string; v: string; p?: string; total?: boolean }) {
  return (
    <div className={`row ${total ? "total" : ""}`}>
      <span className="l">{l}</span>
      <span className="p">{p || ""}</span>
      <span className="v">{v}</span>
    </div>
  );
}
