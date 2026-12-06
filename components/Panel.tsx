"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

const TABS: [Tab, string][] = [
  ["dinero", "Dinero"],
  ["tienda", "Tienda"],
  ["publi", "Publi"],
  ["ajustes", "Ajustes"],
];

const PERIODS: [PKey, string][] = [
  ["today", "Hoy"],
  ["week", "Semana"],
  ["month", "Mes"],
  ["quarter", "Trimestre"],
  ["range", "Fechas"],
];

// Cómo se dice cada periodo dentro de una frase
const LEAD: Record<PKey, [string, string]> = {
  today: ["ganados hoy, limpios.", "perdidos hoy de momento."],
  week: ["ganados esta semana, limpios.", "perdidos esta semana de momento."],
  month: ["ganados este mes, limpios.", "perdidos este mes de momento."],
  quarter: ["ganados este trimestre, limpios.", "perdidos este trimestre de momento."],
  range: ["ganados en esas fechas, limpios.", "perdidos en esas fechas."],
};
const VS: Record<PKey, string> = {
  today: "ayer a esta hora",
  week: "la semana pasada a estas alturas",
  month: "el mes pasado a estas alturas",
  quarter: "el trimestre pasado a estas alturas",
  range: "los mismos días justo antes",
};

const fmt = (o: Intl.NumberFormatOptions) => new Intl.NumberFormat("es-ES", { useGrouping: "always", ...o } as Intl.NumberFormatOptions);
const eur = fmt({ style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur0 = fmt({ style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const n1 = fmt({ maximumFractionDigits: 1 });
const money = (v: number) => eur.format(Math.abs(v) < 0.005 ? 0 : v);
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

function todayMadrid() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
}

/** Cuenta el número hacia su valor (quieto si se pide menos movimiento). */
function useCountUp(target: number, key: string) {
  const [v, setV] = useState(target);
  const from = useRef(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setV(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 700);
      const e = 1 - Math.pow(1 - k, 3);
      setV(a + (target - a) * e);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, key]);
  return v;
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
    setTab(load<Tab>("mcd.pestana", "dinero"));
    const t = todayMadrid();
    setFrom(load("mcd.desde", t.slice(0, 8) + "01")); // taste-skill-ignore: fecha, no numeración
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

  return (
    <div className={loading ? "loading" : undefined}>
      <header className="field-ink">
        <div className="inner">
          <div className="bar">
            <div className="wordmark">
              MCD<b>.</b>
            </div>
            <button className="act" onClick={() => fetchData(true)} disabled={loading}>
              {loading ? "Cargando…" : data ? `Actualizar · ${time}` : "Actualizar"}
            </button>
          </div>

          <nav className="tabs" role="tablist" aria-label="Secciones">
            {TABS.map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} className="tab" onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </nav>

          {tab !== "ajustes" && (
            <>
              <div className="periods" role="group" aria-label="Periodo">
                {PERIODS.map(([k, l]) => (
                  <button key={k} className="seg" aria-pressed={period === k} onClick={() => setPeriod(k)}>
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
            </>
          )}

          {tab === "dinero" && data && <Hero d={data} pkey={period} />}
          {tab === "tienda" && data && <ShopHero d={data} />}
          {tab === "publi" && data && <AdsHero d={data} />}
          {tab === "ajustes" && <div style={{ height: 36 }} />}

          {data && tab !== "ajustes" && <div style={{ height: 8 }} />}
          {!data && !fail && tab !== "ajustes" && (
            <p className="stamp" style={{ paddingTop: 40 }}>
              Cargando…
            </p>
          )}
        </div>
      </header>

      {fail && (
        <p className="alert" role="alert">
          {fail}
        </p>
      )}
      {data && data.errors.length > 0 && tab !== "ajustes" && (
        <p className="alert" role="status">
          Faltan datos de {data.errors.join(" · ")}. Lo demás está al día.
        </p>
      )}

      <main className="inner" aria-busy={loading}>
        {tab === "dinero" && data && <Dinero d={data} />}
        {tab === "tienda" && data && <Tienda d={data} />}
        {tab === "publi" && data && <Publi d={data} />}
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

      <footer className="close">
        <div className="inner">
          <p className="name" aria-hidden="true">
            Me cago en el diablo<b>.</b>
          </p>
          <p className="fine">
            {data ? `${data.period.label}, datos de las ${time}${data.demo ? " (datos de prueba)" : ""}. ` : ""}Ventas de Shopify sin cancelados ni devueltos. Coste de Printful sin IVA, por la fecha del pedido en Printful. Publicidad de Meta y Google sin IVA. Todo en hora de Madrid.
          </p>
        </div>
      </footer>
    </div>
  );
}

/* ---------------- Cabeceras (bloque negro) ---------------- */

function Compare({ lead, cur, prev, vs, invert = false }: { lead: string; cur: number; prev: number; vs: string; invert?: boolean }) {
  const diff = cur - prev;
  if (Math.abs(diff) < 0.5) return <p className="hero-cmp">{lead} Igual que {vs}.</p>;
  const better = invert ? diff < 0 : diff > 0;
  return (
    <p className="hero-cmp">
      {lead}{" "}
      <strong className={better ? undefined : "bad"}>
        {money(Math.abs(diff))} {diff > 0 ? "más" : "menos"}
      </strong>{" "}
      que {vs} <span className="prev">({money(prev)})</span>
    </p>
  );
}

function Hero({ d, pkey }: { d: Data; pkey: PKey }) {
  const m = d.money;
  const v = useCountUp(m.profit, d.period.label);
  const neg = m.profit < 0;
  return (
    <>
      <section className="hero" aria-label="Beneficio">
        <h1 className={`hero-num num in ${neg ? "neg" : ""}`}>{money(neg ? -v : v)}</h1>
        <div className="in in-1">
          <Compare lead={LEAD[pkey][neg ? 1 : 0]} cur={m.profit} prev={d.previous.profit} vs={VS[pkey]} />
        </div>
      </section>
      <div className="keys">
        <Key v={money(m.revenue)} l="vendido, con IVA" i={1} />
        <Key v={String(m.orders)} l={`pedidos (antes ${d.previous.orders})`} i={2} />
        <Key v={money(m.aov)} l="por pedido" i={3} />
        <Key v={m.marginPct === null ? "–" : `${n1.format(m.marginPct)} %`} l="te quedas de cada venta" i={4} />
      </div>
    </>
  );
}

function ShopHero({ d }: { d: Data }) {
  const m = d.money;
  return (
    <>
      <section className="hero" aria-label="Pedidos">
        <h1 className="hero-num num in">{m.orders}</h1>
        <div className="in in-1">
          <p className="hero-cmp">
            pedidos: <strong>{money(m.revenue)}</strong> vendidos y <strong>{money(m.printfulGross)}</strong> pagados a Printful.
          </p>
        </div>
      </section>
      <div className="keys">
        <Key v={money(m.cogs)} l="Printful sin IVA" i={1} />
        <Key v={m.orders ? money(m.cogs / m.orders) : "–"} l="coste por pedido" i={2} />
        <Key v={money(m.aov)} l="ticket medio" i={3} />
        <Key v={String(d.previous.orders)} l="pedidos el periodo anterior" i={4} />
      </div>
    </>
  );
}

function AdsHero({ d }: { d: Data }) {
  const m = d.money;
  const days = Math.max(1, d.daily.length);
  return (
    <>
      <section className="hero" aria-label="Publicidad">
        <h1 className="hero-num num in">{money(m.ads)}</h1>
        <div className="in in-1">
          <Compare lead="gastados en publicidad." cur={m.ads} prev={d.previous.ads} vs="el periodo anterior" invert />
        </div>
      </section>
      <div className="keys">
        <Key v={money(m.ads / days)} l="al día de media" i={1} />
        <Key v={m.orders ? money(m.ads / m.orders) : "–"} l="por cada pedido" i={2} />
        <Key v={m.revenue ? `${n1.format((m.ads / m.revenue) * 100)} %` : "–"} l="de lo vendido" i={3} />
        <Key v={m.ads > 0 ? n1.format(m.revenue / m.ads) : "–"} l="€ vendidos por € de publi" i={4} />
      </div>
    </>
  );
}

function Key({ v, l, i }: { v: string; l: string; i: number }) {
  return (
    <div className={`key in in-${i}`}>
      <div className="key-v num">{v}</div>
      <div className="key-l">{l}</div>
    </div>
  );
}

/* ---------------- Dinero ---------------- */

function Dinero({ d }: { d: Data }) {
  const m = d.money;
  const base = Math.max(m.revenue, 0.01);
  // Cascada: cada coste se come un trozo de lo vendido hasta llegar a lo que te queda
  const steps: { l: string; v: number; sub?: string; total?: boolean }[] = [
    { l: "Vendido (con IVA)", v: m.revenue, total: true },
    { l: "IVA de las ventas", v: -m.vat },
    { l: "Printful sin IVA", v: -m.cogs },
    { l: "Comisiones de pago", v: -m.fees, sub: `${m.orders} pedidos` },
    { l: "Publicidad", v: -m.ads, sub: `Meta ${money(m.adsMeta)} · Google ${money(m.adsGoogle)}` },
    { l: m.fixedShopify || m.fixedOther ? "Gastos fijos (autónomos y otros)" : "Autónomos", v: -m.fixed },
  ];
  let run = m.revenue;
  return (
    <>
      <section className="sec">
        <h2 className="in">De dónde sale</h2>
        <p className="lead in in-1">De todo lo que vendes, esto es lo que se va por el camino y lo que te queda.</p>
        <ol className="fall">
          {steps.map((s, i) => {
            const left = s.total ? 0 : Math.max(0, (run + s.v) / base);
            const width = Math.min(1, Math.abs(s.v) / base);
            if (!s.total) run += s.v;
            return (
              <li key={s.l} className={s.total ? "is-total" : undefined}>
                <span className="l">{s.l}</span>
                <span className="v num">{s.v < -0.004 ? `− ${money(-s.v)}` : money(s.v)}</span>
                <span className="track" aria-hidden="true">
                  <span className="fill" style={{ left: `${left * 100}%`, width: `${width * 100}%`, animationDelay: `${i * 70}ms` }} />
                </span>
                {s.sub && <span className="sub">{s.sub}</span>}
              </li>
            );
          })}
          <li className={`is-profit ${m.profit < 0 ? "is-loss" : ""}`}>
            <span className="l">Te queda</span>
            <span className="v num">{money(m.profit)}</span>
            <span className="track" aria-hidden="true">
              <span className="fill" style={{ left: 0, width: `${Math.max(0, Math.min(1, m.profit / base)) * 100}%`, animationDelay: `${steps.length * 70}ms` }} />
            </span>
          </li>
        </ol>
      </section>

      <div className="block">
        <div className="duo">
          <Duo v={money(m.cash)} l="entra en tu cuenta" />
          <Duo v={money(m.vat - m.printfulVat)} l="IVA a pagar (ventas − Printful)" />
          <Duo v={m.revenue ? `${n1.format((m.ads / m.revenue) * 100)} %` : "–"} l="de lo vendido va a publi" />
          <Duo v={m.breakEvenRevenue === null ? "–" : eur0.format(m.breakEvenRevenue)} l="ventas para no perder" />
        </div>
      </div>

      {d.daily.length > 1 && (
        <section className="sec">
          <h2>Día a día</h2>
          <DailyChart points={d.daily} />
        </section>
      )}

      <Pulls products={d.shop.topProducts} />
    </>
  );
}

function Pulls({ products }: { products: ShopView["topProducts"] }) {
  const withImg = products.filter((p) => p.image).slice(0, 3);
  if (!withImg.length) return null;
  const [first, ...rest] = withImg;
  return (
    <section className="sec">
      <h2>Lo que tira</h2>
      <div className="pulls">
        <figure className="pull main in">
          <img src={first.image} alt={first.title} loading="lazy" />
          <figcaption>
            <strong>{first.title}</strong>
            {first.qty} vendidas · {money(first.revenue)}
          </figcaption>
        </figure>
        {rest.map((p, i) => (
          <figure key={p.title} className={`pull in in-${i + 1}`}>
            <img src={p.image} alt={p.title} loading="lazy" />
            <figcaption>
              <strong>{p.title}</strong>
              {p.qty} vendidas · {money(p.revenue)}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

function Duo({ v, l }: { v: string; l: string }) {
  return (
    <div>
      <div className="duo-v num">{v}</div>
      <div className="duo-l">{l}</div>
    </div>
  );
}

function DailyChart({ points }: { points: DayPoint[] }) {
  const W = 720;
  const H = 280;
  const padB = 30;
  const padT = 6;
  const best = points.reduce((a, p, i) => (p.profit > points[a].profit ? i : a), 0);
  const [sel, setSel] = useState<number>(best);
  useEffect(() => setSel(best), [best, points.length]);
  const max = Math.max(1, ...points.map((p) => p.revenue));
  const min = Math.min(0, ...points.map((p) => p.profit));
  const span = max - min;
  const y = (v: number) => padT + ((max - v) / span) * (H - padT - padB);
  const bw = W / points.length;
  const labelEvery = Math.ceil(points.length / 6);
  const p = points[Math.min(sel, points.length - 1)];

  function pick(e: React.PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - r.left) / r.width) * points.length);
    if (i >= 0 && i < points.length) setSel(i);
  }

  return (
    <figure style={{ margin: 0 }}>
      <p className="daypick num" aria-live="polite">
        <strong>
          {dayName(p.day)}: {money(p.profit)}
        </strong>
        vendiste {money(p.revenue)} en {p.orders} pedidos y gastaste {money(p.ads)} en publi
      </p>
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Ventas y beneficio de cada día. Toca un día para ver sus números."
        onPointerDown={pick}
        onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons) && pick(e)}
      >
        {points.map((q, i) => {
          const x = i * bw;
          const w = Math.max(2, bw * 0.78);
          const off = (bw - w) / 2;
          const on = i === sel;
          return (
            <g key={q.day}>
              <rect className="b" style={{ animationDelay: `${Math.min(i * 12, 400)}ms` }} x={x + off} y={y(q.revenue)} width={w} height={Math.max(0, y(0) - y(q.revenue))} fill={on ? "var(--papel-3)" : "var(--papel-2)"} />
              <rect
                className="b"
                style={{ animationDelay: `${Math.min(i * 12, 400) + 120}ms` }}
                x={x + off + w * 0.18}
                y={q.profit >= 0 ? y(q.profit) : y(0)}
                width={w * 0.64}
                height={Math.max(q.profit === 0 ? 0 : 2, Math.abs(y(q.profit) - y(0)))}
                fill={q.profit < 0 || on ? "var(--rojo)" : "var(--tinta)"}
              />
              {i % labelEvery === 0 && (
                <text x={x + bw / 2} y={H - 6} textAnchor="middle" fontSize="20" fill="var(--tinta-suave)">
                  {dd(q.day)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="legend">
        <span>
          <i className="sw" style={{ background: "var(--papel-2)" }} />
          Vendido
        </span>
        <span>
          <i className="sw" style={{ background: "var(--tinta)" }} />
          Te queda
        </span>
        <span>
          <i className="sw" style={{ background: "var(--rojo)" }} />
          Día elegido o pérdida
        </span>
      </div>
    </figure>
  );
}

/* ---------------- Tienda ---------------- */

function Tienda({ d }: { d: Data }) {
  const s = d.shop;
  const maxQty = Math.max(1, ...s.topProducts.map((p) => p.qty));
  return (
    <>
      <section className="sec">
        <h2>Lo que más sale</h2>
        {s.topProducts.length === 0 ? (
          <p className="note">Sin ventas en este periodo.</p>
        ) : (
          <ul className="top">
            {s.topProducts.map((p, i) => (
              <li key={p.title} className={p.image ? "has-img" : undefined}>
                {p.image && <img className="thumb" src={p.image} alt="" loading="lazy" />}
                <span className="t">{p.title}</span>
                <span className="v num">
                  {p.qty} uds<span>{money(p.revenue)}</span>
                </span>
                <span className="track" aria-hidden="true">
                  <span className="fill" style={{ display: "block", width: `${(p.qty / maxQty) * 100}%`, animationDelay: `${i * 60}ms` }} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="sec">
        <h2>Cada pedido</h2>
        <p className="lead">Lo que te deja cada uno: venta sin IVA, menos Printful y comisión. Sin contar publi ni fijos.</p>
        {s.recent.length === 0 ? (
          <p className="note">Sin pedidos en este periodo.</p>
        ) : (
          <ul className="rows">
            {s.recent.map((o) => (
              <li key={o.name}>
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
                  {o.margin !== null && <span className={`s ${o.margin < 0 ? "bad" : ""}`}>te deja {money(o.margin)}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {s.countries.length > 1 && (
          <p className="note" style={{ marginTop: 18 }}>
            Por país: {s.countries.map((c) => `${c.code} ${c.orders}`).join(" · ")}
          </p>
        )}
        {s.unmatchedPrintful > 0 && (
          <p className="note">
            Hay {s.unmatchedPrintful} pedidos de Printful sin pedido de Shopify en este periodo (pruebas o hechos a mano). Su coste sí cuenta en Dinero.
          </p>
        )}
      </section>
    </>
  );
}

/* ---------------- Publicidad ---------------- */

function Publi({ d }: { d: Data }) {
  const { meta, google, metaPrev, googlePrev } = d.ads;
  const maxAds = Math.max(1, ...d.daily.map((p) => p.ads));
  return (
    <>
      <section className="sec">
        <h2>Meta y Google</h2>
        <p className="lead">Compras y valor según cada plataforma. Se pisan entre ellas, así que lo que de verdad ganas está en Dinero.</p>
        <div className="chan">
          <Channel name="Meta" s={meta} prev={metaPrev} tone="ink" />
          <Channel name="Google" s={google} prev={googlePrev} tone="pap" />
        </div>
      </section>

      {d.daily.length > 1 && (
        <section className="sec">
          <h2>Gasto por día</h2>
          <ul className="top">
            {[...d.daily]
              .reverse()
              .slice(0, 31)
              .map((p, i) => (
                <li key={p.day}>
                  <span className="t">{dayName(p.day)}</span>
                  <span className="v num">
                    {money(p.ads)}
                    <span>{p.orders} pedidos</span>
                  </span>
                  <span className="track" aria-hidden="true">
                    <span className="fill" style={{ display: "block", width: `${(p.ads / maxAds) * 100}%`, animationDelay: `${Math.min(i * 40, 600)}ms`, background: "var(--tinta)" }} />
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Channel({ name, s, prev, tone }: { name: string; s: AdsSummary; prev: AdsSummary; tone: "ink" | "pap" }) {
  return (
    <div className={`ch ${tone}`}>
      <h3>{name}</h3>
      <div className="big num">{money(s.spend)}</div>
      <div className="kl">gastado · antes {money(prev.spend)}</div>
      <dl>
        <dt>Compras</dt>
        <dd className="num">{n1.format(s.purchases)}</dd>
        <dt>Valor de esas compras</dt>
        <dd className="num">{money(s.value)}</dd>
        <dt>€ vendidos por € gastado</dt>
        <dd className="num">{s.roas === null ? "–" : n1.format(s.roas)}</dd>
        <dt>Cada compra te cuesta</dt>
        <dd className="num">{s.costPerPurchase === null ? "–" : money(s.costPerPurchase)}</dd>
        <dt>Clics</dt>
        <dd className="num">{s.clicks}</dd>
      </dl>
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
      ["autonomosMes", "Cuota de autónomos", "€ al mes"],
      ["shopifyMes", "Shopify", "€ al mes"],
      ["otrosMes", "Otros gastos fijos", "€ al mes"],
    ],
    []
  );
  return (
    <>
      <section className="sec">
        <h2>Tus números</h2>
        <p className="lead">Se guardan en este móvil u ordenador. Los fijos se reparten por días: cuota × 12 ÷ 365.</p>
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
              <span>
                {label} ({unit})
              </span>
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
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button className="act">Guardar</button>
            <button type="button" className="ghost" onClick={() => setDraft(DEFAULT_SETTINGS)}>
              Volver a los de fábrica
            </button>
            {saved && (
              <span role="status" style={{ fontWeight: 700 }}>
                Guardado
              </span>
            )}
          </div>
        </form>
      </section>

      <section className="sec">
        <h2>Conexiones</h2>
        <p className="lead">
          Shopify, Printful, Meta y Google se leen al momento con las claves guardadas en Vercel. Si una falla, sale una franja roja arriba y lo demás sigue funcionando.
        </p>
        <button className="dark" onClick={onLogout}>
          Cerrar sesión
        </button>
      </section>
    </>
  );
}
