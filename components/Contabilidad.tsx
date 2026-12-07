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
const ORIGEN: Record<string, string> = { shopify: "Shopify", printful: "Printful", meta: "Meta", google: "Google", autonomos: "Autónomos", comisiones: "Comisiones", manual: "A mano", fijo: "Fijo" };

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
          <a className="solid" href={`/api/contabilidad/cierre?anio=${year}&trimestre=${tri}&pct130=${settings.pct130}`} style={{ textDecoration: "none" }}>
            Cierre del {tri}T (ZIP)
          </a>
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
                <li>Modelo 130, modalidad segunda (rendimiento del año en curso, tramos 6/12/18/24 % de Hacienda Foral): es la obligatoria en tus dos primeros años de actividad (alta en julio de 2025). Hay que presentarlo aunque salga 0.</li>
                <li>Plazos: día 20 del mes siguiente al trimestre; el 4.º trimestre, hasta el 30 de enero (F69) y el 31 (130).</li>
                <li>Estos son borradores. Los presentas tú o tu gestoría en la sede de Hacienda Foral de Navarra.</li>
              </ul>
            </section>
          )}
        </>
      )}

      <Anual year={year} pct130={settings.pct130} />
      <Fijos onChange={load} />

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
        <LeerTicket formId="form-gasto" />
        <form id="form-gasto" className="form" onSubmit={addGasto} style={{ maxWidth: "none", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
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

type AnualData = {
  ok: boolean;
  year: number;
  trimestres: { tri: number; devengado: number; deducible: number; resultado: number; pago130: number }[];
  iva: { devengado: number; deducible: number; resultado: number };
  renta: { ingresos: number; gastos: number; rendimiento: number; reduccion: number; base: number; cuota: number; pagos130: number; resultado: number };
};

function Anual({ year, pct130 }: { year: number; pct130: number }) {
  const [a, setA] = useState<AnualData | null>(null);
  useEffect(() => {
    fetch(`/api/contabilidad/anual?anio=${year}&pct130=${pct130}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setA(j.ok ? j : null))
      .catch(() => setA(null));
  }, [year, pct130]);
  if (!a) return null;
  return (
    <div className="grid two">
      <section className="card">
        <p className="lbl">Resumen de IVA · año {a.year}</p>
        <div className="rows">
          {a.trimestres.map((t) => (
            <Row key={t.tri} l={`${t.tri}.º trimestre`} v={money(t.resultado)} p={`devengado ${money(t.devengado)}`} />
          ))}
          <Row l="IVA del año (resultado)" v={money(a.iva.resultado)} total />
        </div>
      </section>
      <section className="card">
        <p className="lbl">Renta {a.year} · estimación orientativa</p>
        <p className="sub">Solo la tienda, sin otros ingresos ni deducciones personales. Escala general de Navarra.</p>
        <div className="rows">
          <Row l="Rendimiento neto de la actividad" v={money(a.renta.rendimiento)} />
          <Row l="Reducción 5 % (simplificada)" v={`− ${money(a.renta.reduccion)}`} />
          <Row l="Base aproximada" v={money(a.renta.base)} total />
          <Row l="Cuota según la escala" v={money(a.renta.cuota)} />
          <Row l="Ya adelantado en los 130" v={`− ${money(a.renta.pagos130)}`} />
          <Row l={a.renta.resultado >= 0 ? "Te saldría a pagar (aprox.)" : "Te devolverían (aprox.)"} v={money(Math.abs(a.renta.resultado))} total />
        </div>
        <p className="note" style={{ marginTop: 10 }}>No incluye mínimo personal ni otras deducciones de Navarra, que lo bajan. Úsalo para saber cuánto apartar, no para presentar.</p>
      </section>
    </div>
  );
}

type Fijo = { id: number; proveedor: string; nif: string | null; concepto: string | null; base: number; tipo_iva: number; dia: number; desde: string; activo: boolean; regimen: string };

function Fijos({ onChange }: { onChange: () => void }) {
  const [list, setList] = useState<Fijo[]>([]);
  const [msg, setMsg] = useState("");
  const load = useCallback(() => {
    fetch("/api/contabilidad/fijos", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => j.ok && setList(j.rows))
      .catch(() => {});
  }, []);
  useEffect(load, [load]);
  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = Object.fromEntries(new FormData(form).entries());
    const r = await fetch("/api/contabilidad/fijos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then((x) => x.json())
      .catch(() => ({ ok: false, error: "Sin conexión" }));
    if (r.ok) {
      form.reset();
      setMsg("Guardado. Se apunta solo cada mes al sincronizar.");
      load();
      onChange();
    } else setMsg(r.error || "Error");
  }
  async function stop(id: number) {
    if (!window.confirm("¿Dejar de apuntar este gasto cada mes? Lo ya apuntado se queda.")) return;
    await fetch(`/api/contabilidad/fijos?id=${id}`, { method: "DELETE" });
    load();
  }
  return (
    <section className="card">
      <p className="lbl">Gastos fijos de cada mes</p>
      <p className="sub">Shopify, apps, dominio, móvil… Se apuntan solos el día que digas. Luego puedes adjuntar la factura real.</p>
      {list.filter((x) => x.activo).length > 0 && (
        <ul className="list">
          {list
            .filter((x) => x.activo)
            .map((x) => (
              <li key={x.id} style={{ gridTemplateColumns: "1fr auto" }}>
                <span>
                  <span className="t">{x.proveedor}</span> <span className="s">{x.concepto}</span>
                  <br />
                  <span className="s">
                    día {x.dia} de cada mes desde {x.desde} · {x.regimen === "isp" ? "UE, sujeto pasivo" : x.regimen === "sin_iva" ? "sin IVA" : `IVA ${x.tipo_iva} %`} ·{" "}
                    <button className="link bad" onClick={() => stop(x.id)}>Quitar</button>
                  </span>
                </span>
                <span className="v"><span className="t">{money(x.regimen === "general" ? x.base * (1 + x.tipo_iva / 100) : x.base)}</span><br /><span className="s">base {money(x.base)}</span></span>
              </li>
            ))}
        </ul>
      )}
      <form className="form" onSubmit={add} style={{ maxWidth: "none", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
        <label className="field"><span>Proveedor</span><input name="proveedor" required placeholder="Shopify" /></label>
        <label className="field"><span>Concepto</span><input name="concepto" placeholder="Plan Basic" /></label>
        <label className="field"><span>NIF</span><input name="nif" /></label>
        <label className="field"><span>Base al mes (sin IVA, €)</span><input name="base" inputMode="decimal" required /></label>
        <label className="field"><span>IVA (%)</span><input name="tipo_iva" inputMode="decimal" defaultValue="21" /></label>
        <label className="field"><span>Día del mes</span><input name="dia" inputMode="numeric" defaultValue="1" /></label>
        <label className="field"><span>Desde</span><input name="desde" type="date" required /></label>
        <label className="field"><span>Régimen</span>
          <select name="regimen" defaultValue="general">
            <option value="general">IVA español</option>
            <option value="isp">Empresa de la UE (sujeto pasivo)</option>
            <option value="sin_iva">Sin IVA</option>
          </select>
        </label>
        <div style={{ alignSelf: "end" }}><button className="solid">Añadir</button></div>
      </form>
      {msg && <p className="note" style={{ marginTop: 8 }}>{msg}</p>}
    </section>
  );
}

/** Botón para hacer una foto del ticket (o subir el PDF) y rellenar el formulario solo. */
function LeerTicket({ formId }: { formId: string }) {
  const [on, setOn] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/contabilidad/leer-ticket", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setOn(!!j.enabled))
      .catch(() => {});
  }, []);
  if (!on) return null;
  async function read(file: File) {
    setBusy(true);
    setMsg("Leyendo el ticket…");
    const fd = new FormData();
    fd.set("archivo", file);
    const r = await fetch("/api/contabilidad/leer-ticket", { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: "Sin conexión" }));
    setBusy(false);
    if (!r.ok) return setMsg(r.error || "No se ha podido leer");
    const form = document.getElementById(formId) as HTMLFormElement | null;
    if (!form) return;
    const t = r.ticket;
    const set = (name: string, v: string) => {
      const el = form.elements.namedItem(name) as HTMLInputElement | null;
      if (el && v) el.value = v;
    };
    set("fecha", /^\d{4}-\d{2}-\d{2}$/.test(t.fecha) ? t.fecha : "");
    set("proveedor", t.proveedor);
    set("nif", t.nif);
    set("numero", t.numero);
    set("concepto", t.concepto);
    set("base", t.base ? String(t.base) : "");
    set("tipo_iva", String(t.tipo_iva ?? ""));
    // La misma foto queda adjunta como factura
    const fileInput = form.elements.namedItem("archivo") as HTMLInputElement | null;
    if (fileInput) {
      const dt = new DataTransfer();
      dt.items.add(file);
      fileInput.files = dt.files;
    }
    setMsg(`Leído: total ${t.total} €. Revisa los datos y pulsa «Guardar gasto».`);
  }
  return (
    <div style={{ marginTop: 14, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
      <label className="solid" style={{ cursor: "pointer" }}>
        {busy ? "Leyendo…" : "Hacer foto del ticket"}
        <input type="file" accept="image/*,application/pdf" hidden disabled={busy} onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
      </label>
      {msg && <span className="sub">{msg}</span>}
    </div>
  );
}
