"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import type { AdsSummary, DayPoint, Money, ShopView } from "@/lib/finance";

type Data = {
  ok: boolean;
  generatedAt: string;
  period: { key: string; label: string; compareLabel: string; current: { from: string; to: string } };
  money: Money;
  previous: Money;
  daily: DayPoint[];
  ads: { meta: AdsSummary; google: AdsSummary; metaPrev: AdsSummary; googlePrev: AdsSummary };
  shop: ShopView;
  errors: string[];
  demo: boolean;
};

type Tab = "dinero" | "tienda" | "publi" | "ajustes";
type PKey = "today" | "week" | "month" | "quarter" | "range";

const PERIODS: [PKey, string][] = [
  ["today", "Hoy"],
  ["week", "Semana"],
  ["month", "Mes"],
  ["quarter", "Trimestre"],
  ["range", "Fechas"],
];

const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" } as Intl.NumberFormatOptions);
const eur0 = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" } as Intl.NumberFormatOptions);
const n0 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
const money = (v: number) => eur.format(Math.abs(v) < 0.005 ? 0 : v);

function load<T>(k: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

function todayMadrid() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
}

export default function Panel() {
  const [tab, setTab] = useState<Tab>("dinero");
  const [period, setPeriod] = useState<PKey>("today");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [fail, setFail] = useState("");
  const [ready, setReady] = useState(false);

  // Recupera lo elegido la última vez (periodo, fechas y ajustes)
  useEffect(() => {
    setPeriod(load<PKey>("mcd.periodo", "today"));
    const t = todayMadrid();
    setFrom(load("mcd.desde", t.slice(0, 8) + "01"));
    setTo(load("mcd.hasta", t));
    setSettings({ ...DEFAULT_SETTINGS, ...load<Partial<Settings>>("mcd.ajustes", {}) });
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem("mcd.periodo", JSON.stringify(period));
    localStorage.setItem("mcd.desde", JSON.stringify(from));
    localStorage.setItem("mcd.hasta", JSON.stringify(to));
  }, [ready, period, from, to]);

  const fetchData = useCallback(
    async (fresh = false) => {
      if (!ready) return;
      if (period === "range" && (!from || !to)) return;
      setLoading(true);
      setFail("");
      const qs = new URLSearchParams({ periodo: period, ajustes: JSON.stringify(settings) });
      if (period === "range") {
        qs.set("desde", from);
        qs.set("hasta", to);
      }
      if (fresh) qs.set("fresco", "1");
      try {
        const r = await fetch(`/api/datos?${qs}`, { cache: "no-store" });
        if (r.status === 401) {
          window.location.href = "/login";
          return;
        }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        setData(await r.json());
      } catch {
        setFail("No se han podido cargar los datos. Prueba otra vez en un momento.");
      } finally {
        setLoading(false);
      }
    },
    [ready, period, from, to, settings]
  );

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Se actualiza solo cada 5 minutos mientras la pestaña está abierta
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && fetchData(), 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [fetchData]);

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    window.location.href = "/login";
  }

  return (
    <div className="wrap">
      <header className="top">
        <div className="brand">
          MCD <span>·</span> Ganancias
        </div>
        <div className="top-actions">
          <button className="btn" onClick={() => fetchData(true)} disabled={loading} aria-label="Actualizar datos">
            {loading ? "…" : "Actualizar"}
          </button>
        </div>
      </header>

      <nav className="tabs" role="tablist" aria-label="Secciones">
        {(
          [
            ["dinero", "Dinero"],
            ["tienda", "Tienda"],
            ["publi", "Publicidad"],
            ["ajustes", "Ajustes"],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className="tab" onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </nav>

      {tab !== "ajustes" && (
        <>
          <div className="periods" role="group" aria-label="Periodo">
            {PERIODS.map(([k, l]) => (
              <button key={k} className="chip" aria-pressed={period === k} onClick={() => setPeriod(k)}>
                {l}
              </button>
            ))}
          </div>
          {period === "range" && (
            <div className="range">
              <label>
                Desde
                <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label>
                Hasta
                <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
              </label>
            </div>
          )}
          {data && (
            <p className="meta-line">
              {data.period.label} · actualizado a las{" "}
              {new Date(data.generatedAt).toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" })}
              {data.demo && " · DATOS DE PRUEBA"}
            </p>
          )}
        </>
      )}

      {fail && <div className="alert" role="alert">{fail}</div>}
      {data && data.errors.length > 0 && tab !== "ajustes" && (
        <div className="alert" role="status">
          Faltan datos de: {data.errors.join(" · ")}. Lo demás está al día.
        </div>
      )}

      <main className={loading ? "loading" : undefined} aria-busy={loading}>
        {tab === "dinero" && data && <Dinero d={data} />}
        {tab === "tienda" && data && <Tienda d={data} />}
        {tab === "publi" && data && <Publi d={data} />}
        {tab === "ajustes" && <Ajustes settings={settings} onSave={(s) => { setSettings(s); localStorage.setItem("mcd.ajustes", JSON.stringify(s)); }} onLogout={logout} />}
        {!data && !fail && tab !== "ajustes" && <p className="note" style={{ marginTop: 24 }}>Cargando…</p>}
      </main>
    </div>
  );
}

/* ---------------- Dinero ---------------- */

function Delta({ cur, prev, label, invert = false }: { cur: number; prev: number; label: string; invert?: boolean }) {
  const diff = cur - prev;
  if (Math.abs(diff) < 0.005) return <span className="delta">= <span className="vs">{label}</span></span>;
  const pct = Math.abs(prev) >= 1 && Math.abs(diff / prev) < 10 ? (diff / Math.abs(prev)) * 100 : null;
  const good = invert ? diff < 0 : diff > 0;
  return (
    <span className={`delta ${good ? "up" : "down"}`}>
      {diff > 0 ? "▲" : "▼"} {money(Math.abs(diff))}
      {pct !== null && ` (${diff > 0 ? "+" : "−"}${n0.format(Math.abs(pct))} %)`} <span className="vs">{label}: {money(prev)}</span>
    </span>
  );
}

function Dinero({ d }: { d: Data }) {
  const m = d.money;
  const p = d.previous;
  return (
    <>
      <section className="hero" aria-label="Beneficio">
        <p className="eyebrow">Beneficio · {d.period.label}</p>
        <div className={`hero-num num ${m.profit < 0 ? "neg" : ""}`}>{money(m.profit)}</div>
        <Delta cur={m.profit} prev={p.profit} label={d.period.compareLabel} />
      </section>

      <section className="stats" aria-label="Cifras">
        <Stat label="Ventas" value={money(m.revenue)} sub="con IVA" />
        <Stat label="Pedidos" value={String(m.orders)} sub={`antes ${p.orders}`} />
        <Stat label="Ticket medio" value={money(m.aov)} sub={`antes ${money(p.aov)}`} />
        <Stat label="Margen" value={m.marginPct === null ? "—" : `${n0.format(m.marginPct)} %`} sub="sobre ventas sin IVA" />
      </section>

      <h2 className="sec">De dónde sale</h2>
      <table className="ledger">
        <tbody>
          <Line label="Ventas (con IVA)" v={m.revenue} />
          <Line label={`IVA ventas`} v={-m.vat} />
          <Line label="Ventas sin IVA" v={m.netRevenue} strong />
          <Line label="Printful (sin IVA)" v={-m.cogs} />
          <Line label="Comisiones de pago" v={-m.fees} />
          <Line label="Publicidad" v={-m.ads} />
          <Sub label="Meta" v={-m.adsMeta} />
          <Sub label="Google" v={-m.adsGoogle} />
          <Line label="Gastos fijos" v={-m.fixed} />
          <Sub label="Autónomos" v={-m.fixedAutonomos} />
          {m.fixedShopify > 0 && <Sub label="Shopify" v={-m.fixedShopify} />}
          {m.fixedOther > 0 && <Sub label="Otros" v={-m.fixedOther} />}
          <tr className="total">
            <td>Beneficio</td>
            <td className="r" style={{ color: m.profit < 0 ? "var(--rojo)" : undefined }}>{money(m.profit)}</td>
          </tr>
        </tbody>
      </table>

      <div className="stats" style={{ marginTop: 18 }}>
        <Stat label="Caja" value={money(m.cash)} sub="lo que entra en la cuenta" />
        <Stat label="IVA a pagar" value={money(m.vat - m.printfulVat)} sub="ventas − Printful" />
        <Stat label="Publi / ventas" value={m.revenue ? `${n0.format((m.ads / m.revenue) * 100)} %` : "—"} sub={money(m.ads)} />
        <Stat label="Sin pérdidas desde" value={m.breakEvenRevenue === null ? "—" : eur0.format(m.breakEvenRevenue)} sub="de ventas" />
      </div>

      {d.daily.length > 1 && (
        <>
          <h2 className="sec">Día a día</h2>
          <DailyChart points={d.daily} />
        </>
      )}
      <p className="note" style={{ marginTop: 18 }}>
        Ventas sin pedidos cancelados ni reembolsados. Printful por fecha de pedido en Printful. Publicidad sin IVA. Todo en hora de Madrid.
      </p>
    </>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-val num">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

function Line({ label, v, strong }: { label: string; v: number; strong?: boolean }) {
  return (
    <tr>
      <td style={strong ? { fontWeight: 700 } : undefined}>{label}</td>
      <td className={`r ${v < 0 ? "minus" : ""}`} style={strong ? { fontWeight: 700 } : undefined}>
        {v < -0.004 ? "− " + money(-v) : money(Math.abs(v))}
      </td>
    </tr>
  );
}

function Sub({ label, v }: { label: string; v: number }) {
  return (
    <tr className="sub">
      <td>{label}</td>
      <td className="r">{v < -0.004 ? "− " + money(-v) : money(Math.abs(v))}</td>
    </tr>
  );
}

function DailyChart({ points }: { points: DayPoint[] }) {
  const W = 720;
  const H = 300;
  const padL = 86;
  const padB = 34;
  const padT = 10;
  const max = Math.max(1, ...points.map((p) => p.revenue));
  const min = Math.min(0, ...points.map((p) => p.profit));
  const span = max - min;
  const y = (v: number) => padT + ((max - v) / span) * (H - padT - padB);
  const bw = (W - padL) / points.length;
  const ticks = niceTicks(min, max);
  const labelEvery = Math.ceil(points.length / 6);
  const [hover, setHover] = useState<number | null>(null);
  const h = hover === null ? null : points[hover];

  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ventas y beneficio por día" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--tinta)" : "var(--linea)"} strokeWidth={t === 0 ? 1.5 : 1} />
            <text x={padL - 8} y={y(t) + 7} textAnchor="end" fontSize="20" fill="var(--gris)">
              {eur0.format(t === 0 ? 0 : t)}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const x = padL + i * bw;
          const w = Math.max(1, bw * 0.72);
          const off = (bw - w) / 2;
          return (
            <g key={p.day} onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)}>
              <rect x={x} y={padT} width={bw} height={H - padT - padB} fill="transparent" />
              <rect x={x + off} y={y(p.revenue)} width={w} height={Math.max(0, y(0) - y(p.revenue))} fill="var(--papel-2)" stroke="var(--linea)" />
              <rect
                x={x + off + w * 0.2}
                y={p.profit >= 0 ? y(p.profit) : y(0)}
                width={w * 0.6}
                height={Math.abs(y(p.profit) - y(0))}
                fill={p.profit >= 0 ? "var(--tinta)" : "var(--rojo)"}
              />
              {i % labelEvery === 0 && (
                <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize="20" fill="var(--gris)">
                  {Number(p.day.slice(8))}/{Number(p.day.slice(5, 7))}
                </text>
              )}
              {hover === i && <rect x={x} y={padT} width={bw} height={H - padT - padB} fill="none" stroke="var(--rojo)" strokeWidth={1.5} />}
            </g>
          );
        })}
      </svg>
      <div className="legend">
        <span><i className="sw" style={{ background: "var(--papel-2)", border: "1px solid var(--linea)" }} />Ventas</span>
        <span><i className="sw" style={{ background: "var(--tinta)" }} />Beneficio</span>
        <span><i className="sw" style={{ background: "var(--rojo)" }} />Pérdida</span>
      </div>
      <p className="note num" aria-live="polite" style={{ minHeight: 20 }}>
        {h
          ? `${Number(h.day.slice(8))}/${Number(h.day.slice(5, 7))}: ventas ${money(h.revenue)} · ${h.orders} pedidos · beneficio ${money(h.profit)} · publi ${money(h.ads)}`
          : "Toca una barra para ver el día."}
      </p>
    </figure>
  );
}

function niceTicks(min: number, max: number): number[] {
  const span = max - min || 1;
  const raw = span / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw) || raw;
  const out: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + 1e-9; t += step) out.push(Math.round(t));
  if (!out.includes(0)) out.push(0);
  return out;
}

/* ---------------- Tienda ---------------- */

function Tienda({ d }: { d: Data }) {
  const s = d.shop;
  const maxQty = Math.max(1, ...s.topProducts.map((p) => p.qty));
  return (
    <>
      <section className="stats" aria-label="Tienda">
        <Stat label="Pedidos" value={String(d.money.orders)} />
        <Stat label="Ventas" value={money(d.money.revenue)} />
        <Stat label="Printful" value={money(d.money.printfulGross)} sub={`${money(d.money.cogs)} sin IVA`} />
        <Stat label="Coste / pedido" value={d.money.orders ? money(d.money.cogs / d.money.orders) : "—"} sub="Printful sin IVA" />
      </section>

      <h2 className="sec">Lo que más sale</h2>
      {s.topProducts.length === 0 ? (
        <p className="note">Sin ventas en este periodo.</p>
      ) : (
        <ul className="list">
          {s.topProducts.map((p) => (
            <li key={p.title} className="row">
              <div>
                <div className="t">{p.title}</div>
                <div className="bar-track"><div className="bar-fill" style={{ width: `${(p.qty / maxQty) * 100}%` }} /></div>
              </div>
              <div className="v">
                <div className="t">{p.qty} uds</div>
                <div className="s">{money(p.revenue)}</div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h2 className="sec">Pedidos</h2>
      {s.recent.length === 0 ? (
        <p className="note">Sin pedidos en este periodo.</p>
      ) : (
        <ul className="list">
          {s.recent.map((o) => (
            <li key={o.name} className="row">
              <div>
                <div className="t">{o.name} <span className="s">{o.country}</span></div>
                <div className="s">{o.when}{o.printful !== null ? ` · Printful ${money(o.printful)}` : " · aún sin Printful"}</div>
              </div>
              <div className="v">
                <div className="t">{money(o.total)}</div>
                {o.margin !== null && (
                  <div className="s" style={{ color: o.margin < 0 ? "var(--rojo)" : undefined }}>margen {money(o.margin)}</div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {s.countries.length > 1 && (
        <>
          <h2 className="sec">Países</h2>
          <p className="num">{s.countries.map((c) => `${c.code} ${c.orders}`).join(" · ")}</p>
        </>
      )}
      <p className="note" style={{ marginTop: 14 }}>
        Margen por pedido = venta sin IVA − Printful sin IVA − comisión. No incluye publicidad ni fijos.
        {s.unmatchedPrintful > 0 && ` Hay ${s.unmatchedPrintful} pedidos de Printful sin pedido de Shopify en el periodo (pruebas o hechos a mano).`}
      </p>
    </>
  );
}

/* ---------------- Publicidad ---------------- */

function Publi({ d }: { d: Data }) {
  const { meta, google, metaPrev, googlePrev } = d.ads;
  const adsDaily = d.daily;
  const maxAds = Math.max(1, ...adsDaily.map((p) => p.ads));
  const days = Math.max(1, adsDaily.length);
  return (
    <>
      <section className="stats" aria-label="Publicidad">
        <Stat label="Gasto total" value={money(d.money.ads)} sub={`antes ${money(d.previous.ads)}`} />
        <Stat label="Al día" value={money(d.money.ads / days)} sub="media del periodo" />
        <Stat label="Publi / pedido" value={d.money.orders ? money(d.money.ads / d.money.orders) : "—"} sub="todos los pedidos" />
        <Stat label="Publi / ventas" value={d.money.revenue ? `${n0.format((d.money.ads / d.money.revenue) * 100)} %` : "—"} />
      </section>

      <div className="channels">
        <Channel name="Meta" s={meta} prev={metaPrev} />
        <Channel name="Google" s={google} prev={googlePrev} />
      </div>
      <p className="note" style={{ marginTop: 10 }}>
        Compras y valor según cada plataforma: se solapan entre ellas y con las ventas reales, así que el beneficio de la pestaña Dinero es la cifra buena.
      </p>

      {adsDaily.length > 1 && (
        <>
          <h2 className="sec">Gasto por día</h2>
          <ul className="list">
            {[...adsDaily].reverse().slice(0, 31).map((p) => (
              <li key={p.day} className="row">
                <div>
                  <div className="t">{Number(p.day.slice(8))}/{Number(p.day.slice(5, 7))}</div>
                  <div className="bar-track"><div className="bar-fill" style={{ width: `${(p.ads / maxAds) * 100}%` }} /></div>
                </div>
                <div className="v">
                  <div className="t">{money(p.ads)}</div>
                  <div className="s">{p.orders} pedidos</div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Channel({ name, s, prev }: { name: string; s: AdsSummary; prev: AdsSummary }) {
  return (
    <div className="card">
      <h3>{name}</h3>
      <div className="kv"><span>Gasto</span><span>{money(s.spend)}</span></div>
      <div className="kv"><span>Antes</span><span>{money(prev.spend)}</span></div>
      <div className="kv"><span>Compras</span><span>{n0.format(s.purchases)}</span></div>
      <div className="kv"><span>Valor compras</span><span>{money(s.value)}</span></div>
      <div className="kv"><span>ROAS</span><span>{s.roas === null ? "—" : n0.format(s.roas)}</span></div>
      <div className="kv"><span>Coste por compra</span><span>{s.costPerPurchase === null ? "—" : money(s.costPerPurchase)}</span></div>
      <div className="kv"><span>Clics</span><span>{s.clicks}</span></div>
    </div>
  );
}

/* ---------------- Ajustes ---------------- */

function Ajustes({ settings, onSave, onLogout }: { settings: Settings; onSave: (s: Settings) => void; onLogout: () => void }) {
  const [draft, setDraft] = useState(settings);
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(settings), [settings]);
  const fields: [keyof Settings, string, string][] = useMemo(
    () => [
      ["ivaPct", "IVA de las ventas", "%"],
      ["feePct", "Comisión de pago", "%"],
      ["feeFixed", "Comisión fija por pedido", "€"],
      ["autonomosMes", "Cuota de autónomos", "€/mes"],
      ["shopifyMes", "Shopify", "€/mes"],
      ["otrosMes", "Otros gastos fijos", "€/mes"],
    ],
    []
  );
  return (
    <>
      <h2 className="sec">Negocio</h2>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(draft);
          setSaved(true);
          setTimeout(() => setSaved(false), 2000);
        }}
      >
        {fields.map(([k, label, unit]) => (
          <label key={k} className="field">
            <span>{label} ({unit})</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={draft[k]}
              onChange={(e) => setDraft({ ...draft, [k]: e.target.value === "" ? 0 : Number(e.target.value) })}
            />
          </label>
        ))}
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button className="btn solid">Guardar</button>
          <button type="button" className="btn" onClick={() => setDraft(DEFAULT_SETTINGS)}>Valores de fábrica</button>
          {saved && <span className="note" role="status">Guardado</span>}
        </div>
      </form>
      <p className="note" style={{ marginTop: 14 }}>
        Se guardan en este móvil u ordenador. Los gastos fijos se reparten por días (cuota × 12 ÷ 365 al día).
      </p>

      <h2 className="sec">Conexiones</h2>
      <p className="note">
        Shopify, Printful, Meta y Google se leen directamente con las claves guardadas en Vercel. Si alguna falla, sale un aviso arriba en Dinero y el resto sigue funcionando.
      </p>

      <h2 className="sec">Sesión</h2>
      <button className="btn" onClick={onLogout}>Cerrar sesión</button>
    </>
  );
}
