"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import type { AdsSummary, CampaignView, DayPoint, Money, ShopView } from "@/lib/finance";
import Contabilidad from "@/components/Contabilidad";

type Data = {
  ok: boolean;
  generatedAt: string;
  period: { key: string; label: string; compareLabel: string; current: { from: string; to: string } };
  money: Money;
  previous: Money;
  daily: DayPoint[];
  ads: { meta: AdsSummary; google: AdsSummary; metaPrev: AdsSummary; googlePrev: AdsSummary };
  shop: ShopView;
  campaigns: CampaignView[];
  realFees: boolean;
  forecast: { daysInMonth: number; elapsedDays: number; profit: number; revenue: number } | null;
  monthSoFar?: { profit: number; revenue: number; orders: number };
  errors: string[];
  demo: boolean;
};

type Tab = "dinero" | "resumen" | "tienda" | "marketing" | "ideas" | "contabilidad" | "ajustes";
type PKey = "today" | "week" | "month" | "quarter" | "range";

const TABS: [Tab, string][] = [
  ["dinero", "Dinero"],
  ["resumen", "Resumen"],
  ["tienda", "Tienda"],
  ["marketing", "Marketing"],
  ["ideas", "Ideas"],
  ["contabilidad", "Contabilidad"],
  ["ajustes", "Ajustes"],
];
const PERIODS: [PKey, string][] = [
  ["today", "Hoy"],
  ["week", "Semana"],
  ["month", "Mes"],
  ["quarter", "Trimestre"],
  ["range", "Fechas"],
];
const VS: Record<PKey, string> = {
  today: "vs ayer a esta hora",
  week: "vs semana pasada",
  month: "vs mes pasado",
  quarter: "vs trimestre pasado",
  range: "vs periodo anterior",
};

const fmt = (o: Intl.NumberFormatOptions) => new Intl.NumberFormat("es-ES", { useGrouping: "always", ...o } as Intl.NumberFormatOptions);
const eur = fmt({ style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur0 = fmt({ style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const n1 = fmt({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
const money = (v: number) => eur.format(Math.abs(v) < 0.005 ? 0 : v);
const pct = (a: number, b: number) => (b ? `${n1.format((a / b) * 100)} %` : "–");
const dd = (day: string) => `${Number(day.slice(8))}/${Number(day.slice(5, 7))}`;
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const dayName = (day: string) => `${DIAS[new Date(day + "T12:00:00Z").getUTCDay()]} ${dd(day)}`;

function load<T>(k: string, fallback: T): T {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
const todayMadrid = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());

function Refresh() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.6-5.9" />
      <path d="M20 4v5h-5" />
    </svg>
  );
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

  useEffect(() => {
    setPeriod(load<PKey>("mcd.periodo", "today"));
    const t0 = load<Tab>("mcd.pestana", "dinero");
    setTab(TABS.some(([k]) => k === t0) ? t0 : "dinero");
    const t = todayMadrid();
    setFrom(load("mcd.desde", t.slice(0, 8) + "01")); // taste-skill-ignore: fecha
    setTo(load("mcd.hasta", t));
    setSettings({ ...DEFAULT_SETTINGS, ...load<Partial<Settings>>("mcd.ajustes", {}) });
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem("mcd.periodo", JSON.stringify(period));
    localStorage.setItem("mcd.pestana", JSON.stringify(tab));
    localStorage.setItem("mcd.desde", JSON.stringify(from));
    localStorage.setItem("mcd.hasta", JSON.stringify(to));
  }, [ready, period, tab, from, to]);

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
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && fetchData(), 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [fetchData]);

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    window.location.href = "/login";
  }

  const time = data ? new Date(data.generatedAt).toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" }) : "";
  const showPeriod = tab !== "ajustes" && tab !== "contabilidad" && tab !== "ideas";

  return (
    <div className={`wrap ${loading ? "loading" : ""}`}>
      <header className="head">
        <div className="logo" aria-hidden="true">MCD</div>
        <div className="title">
          <h1>Centro de mando</h1>
          <p>Me Cago en el Diablo · Shopify + Printful</p>
        </div>
        <div className="head-r">
          {time && <span className="upd">Actualizado {time}</span>}
          <button className={`btn ${loading ? "spin" : ""}`} onClick={() => fetchData(true)} disabled={loading}>
            <Refresh /> Actualizar datos
          </button>
        </div>
      </header>

      <nav className="tabs" role="tablist" aria-label="Secciones">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className="tab" onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </nav>

      {showPeriod && (
        <>
          <div className="pbar">
            <div>
              <h2>{tab === "dinero" ? "¿Cuánto estoy ganando?" : tab === "resumen" ? "Resumen del periodo" : tab === "tienda" ? "Tienda" : "Marketing"}</h2>
              <p>{data ? `${data.period.label}${data.demo ? " · datos de prueba" : ""}` : "Cargando…"}</p>
            </div>
            <div className="seg" role="group" aria-label="Periodo">
              {PERIODS.map(([k, l]) => (
                <button key={k} aria-pressed={period === k} onClick={() => setPeriod(k)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          {period === "range" && (
            <div className="range">
              <label>
                Desde <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label>
                Hasta <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
              </label>
            </div>
          )}
        </>
      )}
      {!showPeriod && <div style={{ height: 26 }} />}

      {fail && <p className="alert" role="alert">{fail}</p>}
      {data && data.errors.length > 0 && showPeriod && (
        <p className="alert" role="status">
          Faltan datos de {data.errors.join(" · ")}. El resto está al día.
        </p>
      )}

      <main aria-busy={loading}>
        {tab === "dinero" && data && <Dinero d={data} pkey={period} objetivo={settings.objetivoMes} />}
        {tab === "resumen" && data && <Resumen d={data} />}
        {tab === "tienda" && data && <Tienda d={data} />}
        {tab === "marketing" && data && <Marketing d={data} />}
        {tab === "ideas" && <Ideas settings={settings} />}
        {tab === "contabilidad" && <Contabilidad settings={settings} />}
        {tab === "ajustes" && (
          <Ajustes
            settings={settings}
            onSave={(s) => {
              setSettings(s);
              localStorage.setItem("mcd.ajustes", JSON.stringify(s));
            }}
            onLogout={logout}
          />
        )}
      </main>
      <p className="note">
        Ventas de Shopify sin cancelados ni devueltos. Printful sin IVA (deducible) por fecha de pedido. Publicidad sin IVA. Hora de Madrid.
      </p>
    </div>
  );
}

/* ---------- Dinero ---------- */

function Delta({ cur, prev, label, invert = false }: { cur: number; prev: number; label: string; invert?: boolean }) {
  const diff = cur - prev;
  if (Math.abs(diff) < 0.005) return <span className="muted">{label}: igual</span>;
  const good = invert ? diff < 0 : diff > 0;
  const p = Math.abs(prev) >= 1 ? ` (${n1.format(Math.abs(diff / prev) * 100)} %)` : "";
  return (
    <span>
      {label}:{" "}
      <strong className={good ? "good" : "bad"}>
        {diff > 0 ? "+" : "−"}
        {money(Math.abs(diff))}
        {p} {diff > 0 ? "↑" : "↓"}
      </strong>
    </span>
  );
}

function Dinero({ d, pkey, objetivo }: { d: Data; pkey: PKey; objetivo: number }) {
  const m = d.money;
  const gastos = m.cogs + m.fees + m.ads + m.fixed;
  const win = m.profit >= 0;
  const open = pkey !== "range";
  const time = new Date(d.generatedAt).toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="stack">
      {d.forecast && d.monthSoFar && <MesStrip so={d.monthSoFar} f={d.forecast} />}
      <section className="card in">
        <div className="hero-top">
          <p className="lbl">
            Beneficio estimado (sin IVA) · {d.period.label}
            {open ? " (en curso)" : ""}
          </p>
          <span className={`badge ${win ? "good" : "bad"}`}>{win ? "Estás ganando" : "Estás perdiendo"}</span>
        </div>
        <div className={`big num ${win ? "good" : "bad"}`}>{money(m.profit)}</div>
        <div className="hero-lines">
          <span>Ingresos netos − gastos · margen {m.marginPct === null ? "–" : `${n1.format(m.marginPct)} %`}</span>
          {open && <span>Actualizado {time} · el periodo sigue abierto: los datos crecen hasta que termine.</span>}
          <span>
            Caja del periodo (IVA incl.) · <strong>{money(m.cash)}</strong>
            {"   "}Printful facturado (IVA incl.) · <strong>{money(m.printfulGross)}</strong>
          </span>
          <Delta cur={m.profit} prev={d.previous.profit} label={VS[pkey]} />
        </div>
        <div className="hero-foot">
          <span>
            Punto de equilibrio · <strong>{m.breakEvenRevenue === null ? "–" : money(m.breakEvenRevenue)}</strong> de ventas
          </span>
          <span>
            IVA a pagar del periodo · <strong>{money(m.vat - m.printfulVat)}</strong>
          </span>
        </div>
      </section>

      <div className="grid two">
        <Hucha />
        {d.forecast && <Objetivo profit={d.monthSoFar?.profit ?? m.profit} f={d.forecast} objetivo={objetivo} />}
      </div>

      <section className="card in in-1 eq" aria-label="Cuenta">
        <span>
          <span className="t">Ingresos netos</span>
          <span className="v num">{money(m.netRevenue)}</span>
        </span>
        <span className="op">−</span>
        <span>
          <span className="t">Gastos</span>
          <span className="v num">{money(gastos)}</span>
        </span>
        <span className="op">=</span>
        <span>
          <span className="t">Beneficio</span>
          <span className={`v num ${win ? "good" : "bad"}`}>{money(m.profit)}</span>
        </span>
      </section>

      <div className="grid two">
        <section className="card in in-2">
          <p className="lbl">Ingresos · Shopify</p>
          <p className="sub">Lo que entra por la tienda, antes y después de IVA</p>
          <div className="rows">
            <div className="row">
              <span className="l">Ingresos brutos (IVA incl.)</span>
              <span className="p" />
              <span className="v">{money(m.revenue)}</span>
            </div>
            <div className="row">
              <span className="l">− IVA repercutido</span>
              <span className="p">{pct(m.vat, m.revenue)}</span>
              <span className="v">{money(m.vat)}</span>
            </div>
            <div className="row total">
              <span className="l">= Ingresos netos</span>
              <span className="p" />
              <span className="v">{money(m.netRevenue)}</span>
            </div>
            <div className="row">
              <span className="l">Pedidos</span>
              <span className="p">{d.previous.orders} antes</span>
              <span className="v">{m.orders}</span>
            </div>
            <div className="row">
              <span className="l">Ticket medio</span>
              <span className="p" />
              <span className="v">{money(m.aov)}</span>
            </div>
          </div>
          <div className="split">
            <p className="lbl">Reparto de los ingresos brutos</p>
            <Split
              parts={[
                { l: "Beneficio", v: Math.max(0, m.profit), c: "var(--green)" },
                { l: "Printful", v: m.cogs, c: "#6b8afd" },
                { l: "Publi", v: m.ads, c: "#e8b04a" },
                { l: "IVA", v: m.vat, c: "#7a7a7a" },
                { l: "Otros", v: m.fees + m.fixed, c: "#4a4a4a" },
              ]}
              total={m.revenue}
            />
          </div>
        </section>

        <section className="card in in-3">
          <p className="lbl">Gastos</p>
          <p className="sub">Printful, publicidad, comisiones y costes fijos</p>
          <div className="inner">
            <div className="hero-top">
              <p className="lbl">Total gastos</p>
              <span className={`badge ${win ? "good" : "bad"}`}>Beneficio {money(m.profit)}</span>
            </div>
            <div className="big2 num">{money(gastos)}</div>
            <span className="sub">{pct(gastos, m.netRevenue)} sobre ingresos netos</span>
          </div>
          <div className="rows">
            <Cost l="− Coste producto (sin IVA, deducible)" v={m.cogs} base={m.netRevenue} d={`Printful · facturado ${money(m.printfulGross)} IVA incl.`} />
            <Cost l="− Comisiones de pago" v={m.fees} base={m.netRevenue} d={d.realFees ? "reales de Shopify Payments" : `${m.orders} pedidos · estimadas`} />
            <Cost l="− Publicidad" v={m.ads} base={m.netRevenue} d={`Meta ${money(m.adsMeta)} · Google ${money(m.adsGoogle)}`} />
            <Cost
              l="− Costes fijos"
              v={m.fixed}
              base={m.netRevenue}
              d={`Autónomos ${money(m.fixedAutonomos)}${m.fixedShopify ? ` · Shopify ${money(m.fixedShopify)}` : ""}${m.fixedOther ? ` · otros ${money(m.fixedOther)}` : ""}`}
            />
          </div>
        </section>
      </div>

      {d.daily.length > 1 && (
        <section className="card in in-4">
          <p className="lbl">Día a día</p>
          <DailyChart points={d.daily} />
        </section>
      )}
    </div>
  );
}

type Imp = { ok: boolean; periodo: { year: number; tri: number }; f69: { resultado: number }; m130: { aIngresar: number } };

/** Plazo de presentación en Navarra: día 20 del mes siguiente; el 4.º trimestre, hasta el 30 de enero (F69) y 31 (130). */
function plazo(year: number, tri: number) {
  if (tri === 4) return `${year + 1}-01-30`;
  return `${year}-${String(tri * 3 + 1).padStart(2, "0")}-20`;
}

function Hucha() {
  const [imp, setImp] = useState<Imp | null>(null);
  const [off, setOff] = useState(false);
  useEffect(() => {
    const t = todayMadrid();
    const year = Number(t.slice(0, 4));
    const tri = Math.floor((Number(t.slice(5, 7)) - 1) / 3) + 1;
    fetch(`/api/contabilidad/impuestos?anio=${year}&trimestre=${tri}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j?.ok ? setImp(j) : setOff(true)))
      .catch(() => setOff(true));
  }, []);
  if (off) return null;
  if (!imp) return <section className="card in"><p className="lbl">Hucha de Hacienda</p><p className="sub">Calculando…</p></section>;
  const iva = Math.max(0, imp.f69.resultado);
  const irpf = Math.max(0, imp.m130.aIngresar);
  const total = iva + irpf;
  const limite = plazo(imp.periodo.year, imp.periodo.tri);
  const dias = Math.max(0, Math.round((Date.parse(limite + "T12:00:00Z") - Date.parse(todayMadrid() + "T12:00:00Z")) / 86400000));
  return (
    <section className="card in">
      <div className="hero-top">
        <p className="lbl">Hucha de Hacienda · {imp.periodo.tri}.º trimestre</p>
        <span className="badge">{dias} días</span>
      </div>
      <div className="big2 num" style={{ fontSize: 40, fontWeight: 700, margin: "8px 0 2px" }}>{money(total)}</div>
      <span className="sub">Apártalo: no es tuyo. Plazo hasta el {dd(limite)}.</span>
      <div className="rows">
        <div className="row"><span className="l">IVA (F69) hasta hoy</span><span className="p" /><span className="v">{money(iva)}</span></div>
        <div className="row"><span className="l">IRPF (130) hasta hoy</span><span className="p" /><span className="v">{money(irpf)}</span></div>
      </div>
      <p className="note" style={{ marginTop: 10 }}>Sale del libro de Contabilidad. Pulsa Sincronizar allí si falta algo reciente.</p>
    </section>
  );
}

function MesStrip({ so, f }: { so: { profit: number; revenue: number; orders: number }; f: { daysInMonth: number; elapsedDays: number; profit: number; revenue: number } }) {
  const mes = new Date().toLocaleDateString("es-ES", { timeZone: "Europe/Madrid", month: "long" });
  return (
    <section className="card in mes" aria-label="Este mes">
      <div>
        <p className="lbl">Llevas en {mes}</p>
        <div className={`num v ${so.profit >= 0 ? "good" : "bad"}`}>{money(so.profit)}</div>
        <span className="sub">de beneficio · {money(so.revenue)} de ventas · {so.orders} pedidos</span>
      </div>
      <span className="op" aria-hidden="true">→</span>
      <div>
        <p className="lbl">Esperado a fin de mes</p>
        <div className={`num v ${f.profit >= 0 ? "good" : "bad"}`}>{money(f.profit)}</div>
        <span className="sub">a este ritmo · {money(f.revenue)} de ventas · día {Math.ceil(f.elapsedDays)} de {f.daysInMonth}</span>
      </div>
    </section>
  );
}

function Objetivo({ profit, f, objetivo }: { profit: number; f: { daysInMonth: number; elapsedDays: number; profit: number; revenue: number }; objetivo: number }) {
  const pctDone = objetivo > 0 ? Math.min(100, Math.max(0, (profit / objetivo) * 100)) : 0;
  const ok = objetivo > 0 ? f.profit >= objetivo : f.profit >= 0;
  return (
    <section className="card in">
      <div className="hero-top">
        <p className="lbl">¿Cómo voy este mes?</p>
        <span className={`badge ${ok ? "good" : "bad"}`}>{objetivo > 0 ? (ok ? "Vas a llegar" : "No llegas a este ritmo") : ok ? "En positivo" : "En negativo"}</span>
      </div>
      <div className={`big2 num ${f.profit >= 0 ? "good" : "bad"}`} style={{ fontSize: 40, fontWeight: 700, margin: "8px 0 2px" }}>{money(f.profit)}</div>
      <span className="sub">beneficio previsto a final de mes a este ritmo (día {Math.ceil(f.elapsedDays)} de {f.daysInMonth})</span>
      {objetivo > 0 ? (
        <>
          <div className="bar" style={{ marginTop: 14 }} aria-hidden="true">
            <span style={{ width: `${pctDone}%`, background: "var(--green)" }} />
          </div>
          <div className="rows">
            <div className="row"><span className="l">Llevas</span><span className="p">{n1.format(pctDone)} %</span><span className="v">{money(profit)}</span></div>
            <div className="row"><span className="l">Objetivo</span><span className="p" /><span className="v">{money(objetivo)}</span></div>
            <div className="row"><span className="l">Te falta</span><span className="p" /><span className="v">{money(Math.max(0, objetivo - profit))}</span></div>
          </div>
        </>
      ) : (
        <p className="note" style={{ marginTop: 10 }}>Pon un objetivo de beneficio mensual en Ajustes y verás la barra de progreso.</p>
      )}
      <p className="note" style={{ marginTop: 6 }}>Ventas previstas: {money(f.revenue)}</p>
    </section>
  );
}

function Cost({ l, v, base, d }: { l: string; v: number; base: number; d?: string }) {
  return (
    <div className="row">
      <span className="l">{l}</span>
      <span className="p">{pct(v, base)}</span>
      <span className="v">{money(v)}</span>
      {d && <span className="d">{d}</span>}
    </div>
  );
}

function Split({ parts, total }: { parts: { l: string; v: number; c: string }[]; total: number }) {
  const t = Math.max(total, 0.01);
  return (
    <>
      <div className="bar" aria-hidden="true">
        {parts.map((p, i) => (
          <span key={p.l} style={{ width: `${Math.max(0, (p.v / t) * 100)}%`, background: p.c, animationDelay: `${i * 80}ms` }} />
        ))}
      </div>
      <div className="legend">
        {parts.map((p) => (
          <span key={p.l}>
            <i style={{ background: p.c }} />
            {p.l}
            <b>{pct(p.v, t)}</b>
          </span>
        ))}
      </div>
    </>
  );
}

function DailyChart({ points }: { points: DayPoint[] }) {
  const W = 1000;
  const H = 260;
  const padB = 28;
  const best = points.reduce((a, p, i) => (p.profit > points[a].profit ? i : a), 0);
  const [sel, setSel] = useState(best);
  useEffect(() => setSel(best), [best, points.length]);
  const max = Math.max(1, ...points.map((p) => p.revenue));
  const min = Math.min(0, ...points.map((p) => p.profit));
  const y = (v: number) => 6 + ((max - v) / (max - min)) * (H - 6 - padB);
  const bw = W / points.length;
  const every = Math.ceil(points.length / 8);
  const p = points[Math.min(sel, points.length - 1)];
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - r.left) / r.width) * points.length);
    if (i >= 0 && i < points.length) setSel(i);
  };
  return (
    <>
      <p className="daypick num" aria-live="polite">
        <strong>
          {dayName(p.day)}: <span className={p.profit >= 0 ? "good" : "bad"}>{money(p.profit)}</span>
        </strong>
        Ventas {money(p.revenue)} · {p.orders} pedidos · publi {money(p.ads)}
      </p>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ventas y beneficio por día" onPointerDown={pick} onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons) && pick(e)}>
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--line-2)" />
        {points.map((q, i) => {
          const w = Math.max(2, bw * 0.7);
          const x = i * bw + (bw - w) / 2;
          const on = i === sel;
          return (
            <g key={q.day}>
              <rect className="b" style={{ animationDelay: `${Math.min(i * 10, 400)}ms` }} x={x} y={y(q.revenue)} width={w} height={Math.max(0, y(0) - y(q.revenue))} rx="3" fill={on ? "#3d3d3d" : "#2c2c2c"} />
              <rect
                className="b"
                style={{ animationDelay: `${Math.min(i * 10, 400) + 100}ms` }}
                x={x + w * 0.2}
                y={q.profit >= 0 ? y(q.profit) : y(0)}
                width={w * 0.6}
                height={Math.max(q.profit ? 2 : 0, Math.abs(y(q.profit) - y(0)))}
                rx="2"
                fill={q.profit < 0 ? "var(--red)" : "var(--green)"}
                opacity={on ? 1 : 0.8}
              />
              {i % every === 0 && (
                <text x={i * bw + bw / 2} y={H - 6} textAnchor="middle" fontSize="18" fill="var(--tx-3)">
                  {dd(q.day)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="legend" style={{ marginTop: 8 }}>
        <span><i style={{ background: "#2c2c2c" }} />Ventas</span>
        <span><i style={{ background: "var(--green)" }} />Beneficio</span>
        <span><i style={{ background: "var(--red)" }} />Pérdida</span>
      </div>
    </>
  );
}

/* ---------- Resumen ---------- */

function Kpi({ l, v, d, cls }: { l: string; v: string; d?: string; cls?: string }) {
  return (
    <div className="card kpi in">
      <p className="lbl">{l}</p>
      <div className={`v num ${cls || ""}`}>{v}</div>
      {d && <div className="d">{d}</div>}
    </div>
  );
}

function Resumen({ d }: { d: Data }) {
  const m = d.money;
  const p = d.previous;
  const top = d.shop.topProducts[0];
  return (
    <div className="stack">
      <div className="grid four">
        <Kpi l="Ventas (IVA incl.)" v={money(m.revenue)} d={`antes ${money(p.revenue)}`} />
        <Kpi l="Pedidos" v={String(m.orders)} d={`antes ${p.orders}`} />
        <Kpi l="Beneficio" v={money(m.profit)} d={`antes ${money(p.profit)}`} cls={m.profit >= 0 ? "good" : "bad"} />
        <Kpi l="Margen" v={m.marginPct === null ? "–" : `${n1.format(m.marginPct)} %`} d="sobre ingresos netos" />
      </div>
      <div className="grid four">
        <Kpi l="Caja" v={money(m.cash)} d="lo que queda en la cuenta" />
        <Kpi l="IVA a pagar" v={money(m.vat - m.printfulVat)} d="repercutido − Printful" />
        <Kpi l="Publicidad" v={money(m.ads)} d={`${pct(m.ads, m.revenue)} de las ventas`} />
        <Kpi l="Más vendido" v={top ? `${top.qty} uds` : "–"} d={top ? top.title : "sin ventas"} />
      </div>
      {d.daily.length > 1 && (
        <section className="card">
          <p className="lbl">Ventas y beneficio por día</p>
          <DailyChart points={d.daily} />
        </section>
      )}
    </div>
  );
}

/* ---------- Tienda ---------- */

function Tienda({ d }: { d: Data }) {
  const s = d.shop;
  const [allOrders, setAllOrders] = useState(false);
  const m = d.money;
  const maxQty = Math.max(1, ...s.topProducts.map((p) => p.qty));
  return (
    <div className="stack">
      <div className="grid four">
        <Kpi l="Pedidos" v={String(m.orders)} d={`antes ${d.previous.orders}`} />
        <Kpi l="Ventas" v={money(m.revenue)} d="IVA incl." />
        <Kpi l="Printful" v={money(m.printfulGross)} d={`${money(m.cogs)} sin IVA`} />
        <Kpi l="Coste por pedido" v={m.orders ? money(m.cogs / m.orders) : "–"} d="Printful sin IVA" />
      </div>
      <div className="grid two">
        <section className="card">
          <p className="lbl">Lo que más se vende y lo que deja</p>
          <p className="sub">Deja = venta sin IVA − Printful − comisión − su parte de publicidad. En rojo, los que pierden dinero.</p>
          {s.topProducts.length === 0 ? (
            <p className="sub">Sin ventas en este periodo.</p>
          ) : (
            <ul className="list">
              {s.topProducts.map((p, i) => (
                <li key={p.title}>
                  {p.image ? <img className="thumb" src={p.image} alt="" loading="lazy" /> : <span />}
                  <span>
                    <span className="t">{p.title}</span>
                    <span className="mini" aria-hidden="true">
                      <span style={{ width: `${(p.qty / maxQty) * 100}%`, animationDelay: `${i * 50}ms` }} />
                    </span>
                  </span>
                  <span className="v">
                    <span className="t">{p.qty} uds · {money(p.revenue)}</span>
                    <br />
                    {p.margin !== null ? (
                      <span className={`s ${p.margin < 0 ? "bad" : "good"}`}>
                        deja {money(p.margin)}
                        {p.marginPct !== null ? ` (${n1.format(p.marginPct)} %)` : ""}
                      </span>
                    ) : (
                      <span className="s">sin coste de Printful</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <p className="lbl">Pedidos</p>
          <p className="sub">Margen = venta sin IVA − Printful sin IVA − comisión</p>
          {s.recent.length === 0 ? (
            <p className="sub">Sin pedidos en este periodo.</p>
          ) : (
            <ul className="list">
              {(allOrders ? s.recent : s.recent.slice(0, 15)).map((o) => (
                <li key={o.name} style={{ gridTemplateColumns: "1fr auto" }}>
                  <span>
                    <span className="t">{o.name}</span> <span className="s">{o.country}</span>
                    <br />
                    <span className="s">
                      {o.when}
                      {o.printful !== null ? ` · Printful ${money(o.printful)}` : " · aún sin Printful"}
                    </span>
                  </span>
                  <span className="v">
                    <span className="t">{money(o.total)}</span>
                    <br />
                    {o.margin !== null && <span className={`s ${o.margin < 0 ? "bad" : "good"}`}>{money(o.margin)}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {s.recent.length > 15 && (
            <button className="btn" style={{ marginTop: 12 }} onClick={() => setAllOrders(!allOrders)}>
              {allOrders ? "Ver menos" : `Ver los ${s.recent.length} pedidos`}
            </button>
          )}
        </section>
      </div>
      <Clientes c={s.customers} />
      {(s.countries.length > 1 || s.unmatchedPrintful > 0) && (
        <p className="note">
          {s.countries.length > 1 && `Por país: ${s.countries.map((c) => `${c.code} ${c.orders}`).join(" · ")}. `}
          {s.unmatchedPrintful > 0 && `${s.unmatchedPrintful} pedidos de Printful sin pedido de Shopify (pruebas o manuales); su coste sí cuenta.`}
        </p>
      )}
    </div>
  );
}

const FUENTE: Record<string, string> = { meta: "Anuncios de Meta", google: "Google", instagram: "Instagram (sin anuncio)", tiktok: "TikTok", directo: "Directo o desconocido", otros: "Otros" };

function Clientes({ c }: { c: ShopView["customers"] }) {
  const maxRev = Math.max(1, ...c.sources.map((x) => x.revenue));
  return (
    <div className="grid two">
      <section className="card">
        <p className="lbl">Clientes</p>
        <div className="rows">
          <div className="row"><span className="l">Compradores</span><span className="p" /><span className="v">{c.buyers}</span></div>
          <div className="row"><span className="l">Nuevos</span><span className="p">{pct(c.newBuyers, c.buyers)}</span><span className="v">{c.newBuyers}</span></div>
          <div className="row"><span className="l">Repiten (ya habían comprado o estaban registrados)</span><span className="p">{pct(c.returning, c.buyers)}</span><span className="v">{c.returning}</span></div>
          <div className="row"><span className="l">Compraron 2 o más veces en el periodo</span><span className="p" /><span className="v">{c.repeatInPeriod}</span></div>
          <div className="row total"><span className="l">Gasto medio por cliente</span><span className="p" /><span className="v">{money(c.valuePerBuyer)}</span></div>
        </div>
      </section>
      <section className="card">
        <p className="lbl">De dónde llegan</p>
        <p className="sub">Según el enlace por el que entraron a la tienda</p>
        <ul className="list">
          {c.sources.map((x, i) => (
            <li key={x.key} style={{ gridTemplateColumns: "1fr auto" }}>
              <span>
                <span className="t">{FUENTE[x.key] || x.key}</span>
                <span className="mini" aria-hidden="true">
                  <span style={{ width: `${(x.revenue / maxRev) * 100}%`, animationDelay: `${i * 50}ms` }} />
                </span>
              </span>
              <span className="v">
                <span className="t">{money(x.revenue)}</span>
                <br />
                <span className="s">{x.orders} pedidos</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/* ---------- Marketing ---------- */

function Campanas({ list }: { list: CampaignView[] }) {
  if (!list.length) return null;
  const alerts = list.filter((c) => c.alert);
  return (
    <section className="card">
      <p className="lbl">Campañas</p>
      <p className="sub">Beneficio = lo que dejan sus ventas (margen medio del periodo) menos lo gastado. Ventas según cada plataforma.</p>
      {alerts.length > 0 && (
        <p className="alert" role="status" style={{ marginTop: 12 }}>
          Gastando sin vender en los últimos 3 días: {alerts.map((a) => `${a.name} (${money(a.last3Spend)})`).join(" · ")}
        </p>
      )}
      <ul className="list">
        {list.map((c) => (
          <li key={c.channel + c.id} style={{ gridTemplateColumns: "1fr auto" }}>
            <span>
              <span className="t">{c.name}</span> <span className="s">{c.channel === "meta" ? "Meta" : "Google"}</span>
              {c.alert && <span className="badge bad" style={{ marginLeft: 8 }}>sin ventas 3 días</span>}
              <br />
              <span className="s">
                gastado {money(c.spend)} · {n1.format(c.purchases)} compras · ROAS {c.roas === null ? "–" : n1.format(c.roas)}
              </span>
            </span>
            <span className="v">
              <span className={`t ${c.profit < 0 ? "bad" : "good"}`}>{money(c.profit)}</span>
              <br />
              <span className="s">{c.profitPerEuro === null ? "–" : `${n1.format(c.profitPerEuro)} € por € gastado`}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}


function Marketing({ d }: { d: Data }) {
  const m = d.money;
  const days = Math.max(1, d.daily.length);
  const maxAds = Math.max(1, ...d.daily.map((p) => p.ads));
  return (
    <div className="stack">
      <div className="grid four">
        <Kpi l="Gasto total" v={money(m.ads)} d={`antes ${money(d.previous.ads)}`} />
        <Kpi l="Al día" v={money(m.ads / days)} d="media del periodo" />
        <Kpi l="Publi por pedido" v={m.orders ? money(m.ads / m.orders) : "–"} d="todos los pedidos" />
        <Kpi l="€ vendido por € de publi" v={m.ads > 0 ? n1.format(m.revenue / m.ads) : "–"} d="ventas reales / gasto" />
      </div>
      <div className="grid two">
        <Channel name="Meta Ads" s={d.ads.meta} prev={d.ads.metaPrev} />
        <Channel name="Google Ads" s={d.ads.google} prev={d.ads.googlePrev} />
      </div>
      <Campanas list={d.campaigns || []} />
      <p className="note">Compras y valor según cada plataforma: se solapan entre ellas. El beneficio real está en Dinero.</p>
      {d.daily.length > 1 && (
        <section className="card">
          <p className="lbl">Gasto por día</p>
          <ul className="list">
            {[...d.daily]
              .reverse()
              .slice(0, 31)
              .map((p, i) => (
                <li key={p.day} style={{ gridTemplateColumns: "1fr auto" }}>
                  <span>
                    <span className="t">{dayName(p.day)}</span>
                    <span className="mini" aria-hidden="true">
                      <span style={{ width: `${(p.ads / maxAds) * 100}%`, background: "#e8b04a", animationDelay: `${Math.min(i * 30, 500)}ms` }} />
                    </span>
                  </span>
                  <span className="v">
                    <span className="t">{money(p.ads)}</span>
                    <br />
                    <span className="s">{p.orders} pedidos</span>
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Channel({ name, s, prev }: { name: string; s: AdsSummary; prev: AdsSummary }) {
  return (
    <section className="card">
      <div className="hero-top">
        <p className="lbl">{name}</p>
        {s.roas !== null && <span className={`badge ${s.roas >= 3 ? "good" : "bad"}`}>ROAS {n1.format(s.roas)}</span>}
      </div>
      <div className="big2 num" style={{ fontSize: 40, fontWeight: 700, margin: "8px 0 2px" }}>
        {money(s.spend)}
      </div>
      <span className="sub">gastado · antes {money(prev.spend)}</span>
      <div className="rows">
        <div className="row"><span className="l">Compras</span><span className="p" /><span className="v">{n1.format(s.purchases)}</span></div>
        <div className="row"><span className="l">Valor de compras</span><span className="p" /><span className="v">{money(s.value)}</span></div>
        <div className="row"><span className="l">Coste por compra</span><span className="p" /><span className="v">{s.costPerPurchase === null ? "–" : money(s.costPerPurchase)}</span></div>
        <div className="row"><span className="l">Clics</span><span className="p" /><span className="v">{s.clicks}</span></div>
      </div>
    </section>
  );
}

/* ---------- Ajustes ---------- */

function Ajustes({ settings, onSave, onLogout }: { settings: Settings; onSave: (s: Settings) => void; onLogout: () => void }) {
  const [draft, setDraft] = useState(settings);
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(settings), [settings]);
  const fields: [keyof Settings, string][] = useMemo(
    () => [
      ["ivaPct", "IVA de las ventas (%)"],
      ["feePct", "Comisión de pago (%)"],
      ["feeFixed", "Comisión fija por pedido (€)"],
      ["autonomosMes", "Cuota de autónomos (€ al mes)"],
      ["shopifyMes", "Shopify (€ al mes)"],
      ["otrosMes", "Otros gastos fijos (€ al mes)"],
      ["objetivoMes", "Objetivo de beneficio al mes (€)"],
      ["pct130", "Modelo 130: % fijo (0 = tramos de Navarra)"],
    ],
    []
  );
  return (
    <div className="grid two">
      <section className="card">
        <p className="lbl">Negocio y fiscal</p>
        <p className="sub">Se guardan en este dispositivo. Los fijos se reparten por días (cuota × 12 ÷ 365).</p>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(draft);
            setSaved(true);
            setTimeout(() => setSaved(false), 2000);
          }}
        >
          {fields.map(([k, label]) => (
            <label key={k} className="field">
              <span>{label}</span>
              <input type="number" inputMode="decimal" step="0.01" min="0" value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value === "" ? 0 : Number(e.target.value) })} />
            </label>
          ))}
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button className="solid">Guardar</button>
            <button type="button" className="btn" onClick={() => setDraft(DEFAULT_SETTINGS)}>
              Valores por defecto
            </button>
            {saved && <span role="status" className="good">Guardado</span>}
          </div>
        </form>
      </section>
      <section className="card">
        <p className="lbl">Conexiones</p>
        <p className="sub">Shopify, Printful, Meta Ads y Google Ads se leen en directo con las claves guardadas en Vercel. Si una falla, sale un aviso arriba y el resto sigue funcionando.</p>
        <div style={{ marginTop: 18 }}>
          <button className="btn" onClick={onLogout}>Cerrar sesión</button>
        </div>
      </section>
      <Avisos />
    </div>
  );
}

function Avisos() {
  const [st, setSt] = useState<{ bot: boolean; linked: boolean } | null>(null);
  const [msg, setMsg] = useState("");
  const load = () =>
    fetch("/api/avisos/vincular", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => j.ok && setSt({ bot: j.bot, linked: j.linked }))
      .catch(() => {});
  useEffect(() => {
    load();
  }, []);
  async function link() {
    setMsg("Probando…");
    const r = await fetch("/api/avisos/vincular", { method: "POST" }).then((x) => x.json()).catch(() => ({ ok: false, error: "Sin conexión" }));
    setMsg(r.ok ? "Mensaje de prueba enviado. Mira Telegram." : r.error || "Error");
    load();
  }
  return (
    <section className="card">
      <div className="hero-top">
        <p className="lbl">Avisos al móvil (Telegram)</p>
        {st && <span className={`badge ${st.linked ? "good" : ""}`}>{st.linked ? "Activados" : st.bot ? "Falta vincular" : "Sin configurar"}</span>}
      </div>
      <p className="sub">Cada mañana a las 9: lo que ganaste ayer, campañas que gastan sin vender y, en época de impuestos, cuánto toca pagar y los días que quedan.</p>
      {st && !st.bot && <p className="note" style={{ marginTop: 10 }}>Falta crear el bot. Te lo explico en el chat.</p>}
      {st?.bot && (
        <div style={{ marginTop: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button className="btn" onClick={link}>{st.linked ? "Enviar prueba" : "Vincular mi Telegram"}</button>
          {msg && <span className="sub">{msg}</span>}
        </div>
      )}
    </section>
  );
}

type IdeaT = { id: string; area: string; prioridad: 1 | 2 | 3; titulo: string; porque: string; accion: string };
const PRIO: Record<number, [string, string]> = { 1: ["Hazlo ya", "bad"], 2: ["Esta semana", ""], 3: ["Cuando puedas", "good"] };

function Ideas({ settings }: { settings: Settings }) {
  const [ideas, setIdeas] = useState<IdeaT[] | null>(null);
  const [fail, setFail] = useState(false);
  const [done, setDone] = useState<string[]>([]);
  const [area, setArea] = useState("Todas");
  useEffect(() => {
    setDone(load<string[]>("mcd.ideas.hechas", []));
    fetch(`/api/ideas?ajustes=${encodeURIComponent(JSON.stringify(settings))}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.ok ? setIdeas(j.ideas) : setFail(true)))
      .catch(() => setFail(true));
  }, [settings]);
  const toggle = (id: string) => {
    const next = done.includes(id) ? done.filter((x) => x !== id) : [...done, id];
    setDone(next);
    localStorage.setItem("mcd.ideas.hechas", JSON.stringify(next));
  };
  const areas = ["Todas", ...Array.from(new Set((ideas || []).map((i) => i.area)))];
  const list = (ideas || []).filter((i) => area === "Todas" || i.area === area);
  return (
    <div className="stack">
      <div className="pbar" style={{ marginTop: 0 }}>
        <div>
          <h2>Ideas para vender más</h2>
          <p>Salen de tus datos de los últimos 30 días. Cada una dice de qué dato sale.</p>
        </div>
        {ideas && ideas.length > 0 && (
          <div className="seg" role="group" aria-label="Tipo de idea">
            {areas.map((a) => (
              <button key={a} aria-pressed={area === a} onClick={() => setArea(a)}>{a}</button>
            ))}
          </div>
        )}
      </div>
      {fail && <p className="alert">No se han podido preparar las ideas. Prueba en un momento.</p>}
      {!ideas && !fail && <section className="card"><p className="sub">Estudiando tus ventas, productos y campañas…</p></section>}
      {ideas && ideas.length === 0 && <section className="card"><p className="sub">Nada urgente ahora mismo: todo va en línea con el mes pasado.</p></section>}
      <div className="grid two">
        {list.map((i, k) => {
          const hecho = done.includes(i.id);
          return (
            <section key={i.id} className="card in" style={{ opacity: hecho ? 0.5 : 1, animationDelay: `${Math.min(k * 60, 400)}ms` }}>
              <div className="hero-top">
                <p className="lbl">{i.area}</p>
                <span className={`badge ${PRIO[i.prioridad][1]}`}>{PRIO[i.prioridad][0]}</span>
              </div>
              <h3 style={{ margin: "10px 0 8px", fontSize: 21, lineHeight: 1.25 }}>{i.titulo}</h3>
              <p className="sub" style={{ margin: 0 }}>{i.porque}</p>
              <p style={{ margin: "12px 0 0", fontSize: 16 }}><strong>Qué hacer:</strong> {i.accion}</p>
              <button className="btn" style={{ marginTop: 14 }} onClick={() => toggle(i.id)}>{hecho ? "Desmarcar" : "Hecho"}</button>
            </section>
          );
        })}
      </div>
      <p className="note">Te mando la más urgente cada mañana en el aviso de Telegram.</p>
    </div>
  );
}
