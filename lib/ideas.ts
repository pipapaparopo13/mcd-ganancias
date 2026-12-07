// Estudio de ideas: reglas sencillas sobre tus propios datos (últimos 30 días frente a los 30 anteriores).
// No inventa cifras: cada idea dice de qué dato sale.
import type { CampaignView, Inputs, ShopView } from "./finance";
import { computeMoney, shopView } from "./finance";
import type { Settings } from "./settings";
import { addDays, madridDay } from "./tz";

export type Idea = {
  id: string;
  area: "Productos" | "Anuncios" | "Clientes" | "Calendario" | "Ventas";
  prioridad: 1 | 2 | 3; // 1 = hazlo ya
  titulo: string;
  porque: string; // el dato que la justifica
  accion: string; // qué hacer, concreto
};

const eur = (v: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" } as Intl.NumberFormatOptions).format(v);
const n1 = (v: number) => v.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** Fechas fuertes para una tienda de camisetas de Euskal Herria / Navarra (mes-día, texto). */
const CALENDARIO: [string, string, string][] = [
  ["12-12", "Último día para pedir a tiempo para Olentzero", "Recuerda en stories y anuncios que el 12 es el último día; después, tarjeta regalo."],
  ["12-24", "Olentzero y Nochebuena", "Ya no llega el envío: empuja la tarjeta regalo por email y stories."],
  ["01-06", "Reyes", "Tarjeta regalo y «llega después de Reyes, pero llega»."],
  ["01-20", "Rebajas de enero / Danborrada (20 ene)", "Promo corta de fin de stock o diseño de Donostia."],
  ["02-14", "San Valentín antifascista", "Pack de 2 camisetas iguales para parejas o kuadrillas."],
  ["03-08", "8M", "Diseño o mensaje feminista; dona parte si encaja con la marca."],
  ["05-01", "1 de mayo", "Diseños obreros y antifascistas al frente."],
  ["07-06", "San Fermín (6-14 jul)", "Lo que más vendió el verano pasado: prepara anuncios desde mediados de junio."],
  ["08-01", "Fiestas de pueblos (agosto)", "«El mejor puto pueblo» personalizado para cada fiesta."],
  ["11-27", "Black Friday", "Si no quieres descuentos de hype, haz «Black Friday antifascista»: precio normal y parte a una causa."],
];

export function buildIdeas(inp: Inputs, campaigns: CampaignView[], s: Settings, now: Date): Idea[] {
  const today = madridDay(now);
  const cur = { from: addDays(today, -29), to: today };
  const prev = { from: addDays(today, -59), to: addDays(today, -30) };
  const m = computeMoney(inp, cur, s, now);
  const p = computeMoney(inp, prev, s, now);
  const shop: ShopView = shopView(inp, cur, s, m.ads);
  const out: Idea[] = [];

  // --- Ventas: tendencia de la última semana frente a la anterior
  const w1 = computeMoney(inp, { from: addDays(today, -6), to: today }, s, now);
  const w0 = computeMoney(inp, { from: addDays(today, -13), to: addDays(today, -7) }, s, now);
  if (w0.revenue > 50 && w1.revenue < w0.revenue * 0.75)
    out.push({
      id: "caida-semana",
      area: "Ventas",
      prioridad: 1,
      titulo: "Las ventas bajan esta semana",
      porque: `Últimos 7 días ${eur(w1.revenue)} frente a ${eur(w0.revenue)} la semana anterior (${Math.round((w1.revenue / w0.revenue - 1) * 100)} %).`,
      accion: "Mira en Marketing si algún anuncio se ha cansado y publica algo nuevo en Instagram esta semana.",
    });
  if (w0.revenue > 50 && w1.revenue > w0.revenue * 1.3)
    out.push({
      id: "sube-semana",
      area: "Ventas",
      prioridad: 2,
      titulo: "Semana fuerte: aprovéchala",
      porque: `Últimos 7 días ${eur(w1.revenue)} frente a ${eur(w0.revenue)} (+${Math.round((w1.revenue / w0.revenue - 1) * 100)} %).`,
      accion: "Sube un 20 % el presupuesto de la campaña que más beneficio deja mientras dure el tirón.",
    });

  // --- Productos
  const prods = shop.topProducts.filter((x) => x.margin !== null && x.qty >= 2);
  const best = [...prods].sort((a, b) => (b.margin ?? 0) - (a.margin ?? 0))[0];
  if (best && (best.margin ?? 0) > 0)
    out.push({
      id: `estrella-${best.title}`,
      area: "Productos",
      prioridad: 2,
      titulo: `«${best.title}» es el que más dinero te deja`,
      porque: `${best.qty} vendidos en 30 días y te dejaron ${eur(best.margin!)} después de Printful, comisión y su parte de publicidad.`,
      accion: "Hazle un anuncio propio (foto con modelo y vídeo corto) y ponlo el primero en la portada.",
    });
  for (const x of prods.filter((x) => (x.margin ?? 0) < -5).slice(0, 2))
    out.push({
      id: `pierde-${x.title}`,
      area: "Productos",
      prioridad: 1,
      titulo: `«${x.title}» te hace perder dinero`,
      porque: `${x.qty} vendidos en 30 días con un resultado de ${eur(x.margin!)} (${x.marginPct === null ? "–" : n1(x.marginPct)} %).`,
      accion: "Súbele 2–3 € el precio o sácalo de los anuncios; si va en un pack, revisa el precio del pack.",
    });
  const lowMargin = prods.filter((x) => x.marginPct !== null && (x.margin ?? 0) >= -5 && x.marginPct < 8 && x.qty >= 3)[0];
  if (lowMargin)
    out.push({
      id: `justo-${lowMargin.title}`,
      area: "Productos",
      prioridad: 3,
      titulo: `«${lowMargin.title}» deja muy poco`,
      porque: `Margen del ${n1(lowMargin.marginPct!)} % sobre la venta sin IVA en los últimos 30 días.`,
      accion: "Prueba 1 € más de precio durante dos semanas y compara las ventas en el panel.",
    });

  // Pedidos de una sola unidad: empujar el pack
  const ords = inp.orders.filter((o) => o.day >= cur.from && o.day <= cur.to);
  const singles = ords.filter((o) => o.items.reduce((a, it) => a + it.qty, 0) === 1).length;
  if (ords.length >= 10 && singles / ords.length > 0.6)
    out.push({
      id: "pack",
      area: "Ventas",
      prioridad: 2,
      titulo: "La mayoría compra una sola prenda",
      porque: `${Math.round((singles / ords.length) * 100)} % de los ${ords.length} pedidos de 30 días llevan 1 unidad. Ticket medio ${eur(m.aov)}.`,
      accion: "Recuerda el precio por 2 en la ficha y en el carrito, y haz un anuncio de «para ti y tu colega».",
    });

  // --- Anuncios
  for (const c of campaigns.filter((c) => c.alert))
    out.push({
      id: `para-${c.id}`,
      area: "Anuncios",
      prioridad: 1,
      titulo: `Pausa o cambia «${c.name}»`,
      porque: `Lleva ${eur(c.last3Spend)} en 3 días sin ninguna venta.`,
      accion: "Páusala o cambia la imagen y el texto; si es de una fecha que ya pasó, apágala.",
    });
  const good = campaigns.filter((c) => (c.profitPerEuro ?? 0) >= 1 && c.spend >= 20).sort((a, b) => (b.profitPerEuro ?? 0) - (a.profitPerEuro ?? 0))[0];
  if (good)
    out.push({
      id: `sube-${good.id}`,
      area: "Anuncios",
      prioridad: 2,
      titulo: `Sube «${good.name}»`,
      porque: `Cada euro gastado deja ${n1(good.profitPerEuro ?? 0)} € de beneficio (${eur(good.spend)} gastados, ${n1(good.purchases)} compras).`,
      accion: "Súbele un 20 % el presupuesto y revisa en 4 días que el beneficio por euro no baje de 1.",
    });
  const bad = campaigns.filter((c) => c.profit < -10 && c.spend >= 20 && !c.alert)[0];
  if (bad)
    out.push({
      id: `baja-${bad.id}`,
      area: "Anuncios",
      prioridad: 2,
      titulo: `«${bad.name}» no se paga sola`,
      porque: `Gastó ${eur(bad.spend)} y sus ventas dejaron ${eur(bad.profit + bad.spend)}: resultado ${eur(bad.profit)}.`,
      accion: "Bájale presupuesto o cambia el anuncio que más gasta dentro de ella.",
    });
  if (m.ads > 0 && p.ads > 0 && m.revenue / m.ads < (p.revenue / p.ads) * 0.75)
    out.push({
      id: "publi-rinde-menos",
      area: "Anuncios",
      prioridad: 2,
      titulo: "La publicidad rinde menos que el mes pasado",
      porque: `Ahora vendes ${n1(m.revenue / m.ads)} € por euro de publi; antes ${n1(p.revenue / p.ads)} €.`,
      accion: "Renueva creatividades: los anuncios con más de 3–4 semanas suelen cansarse.",
    });

  // --- Clientes y canales
  const c = shop.customers;
  if (c.buyers >= 15 && c.returning / c.buyers < 0.15)
    out.push({
      id: "repetir",
      area: "Clientes",
      prioridad: 2,
      titulo: "Pocos clientes repiten",
      porque: `Solo ${c.returning} de ${c.buyers} compradores de 30 días habían comprado antes.`,
      accion: "Manda un email a quien compró hace más de 2 meses con el diseño nuevo y el código PROMO2.",
    });
  const ig = c.sources.find((x) => x.key === "instagram");
  const totalSrc = c.sources.reduce((a, x) => a + x.revenue, 0);
  if (ig && totalSrc > 0 && ig.revenue / totalSrc > 0.15)
    out.push({
      id: "instagram",
      area: "Clientes",
      prioridad: 3,
      titulo: "Instagram sin anuncios te trae ventas",
      porque: `${ig.orders} pedidos y ${eur(ig.revenue)} llegaron desde Instagram sin pasar por un anuncio (${Math.round((ig.revenue / totalSrc) * 100)} %).`,
      accion: "Publica 2–3 reels por semana: es venta gratis.",
    });
  const abroad = shop.countries.filter((x) => x.code && x.code !== "ES" && x.code !== "?");
  const fr = abroad.find((x) => x.code === "FR");
  if (fr && fr.orders >= 3)
    out.push({
      id: "francia",
      area: "Clientes",
      prioridad: 3,
      titulo: "Francia empieza a comprar",
      porque: `${fr.orders} pedidos desde Francia en 30 días.`,
      accion: "Prueba un anuncio pequeño (3 €/día) en Iparralde con textos en francés y euskera.",
    });

  // Mejor día de la semana
  const byDow = new Array(7).fill(0);
  for (const o of ords) byDow[new Date(o.day + "T12:00:00Z").getUTCDay()] += o.total;
  const top = byDow.indexOf(Math.max(...byDow));
  if (ords.length >= 20 && byDow[top] > 0)
    out.push({
      id: "dia",
      area: "Ventas",
      prioridad: 3,
      titulo: `El ${DIAS[top]} es tu mejor día`,
      porque: `${eur(byDow[top])} vendidos los ${DIAS[top]} en 30 días, el ${Math.round((byDow[top] / ords.reduce((a, o) => a + o.total, 0)) * 100)} % del total.`,
      accion: `Programa las publicaciones importantes y los lanzamientos para el ${DIAS[top]} por la mañana.`,
    });

  // --- Calendario: fechas en los próximos 21 días
  const year = Number(today.slice(0, 4));
  for (const [md, t, a] of CALENDARIO) {
    for (const y of [year, year + 1]) {
      const d = `${y}-${md}`;
      const days = Math.round((Date.parse(d + "T12:00:00Z") - Date.parse(today + "T12:00:00Z")) / 86400000);
      if (days >= 0 && days <= 21)
        out.push({
          id: `cal-${d}`,
          area: "Calendario",
          prioridad: days <= 7 ? 1 : 2,
          titulo: `${t} · ${days === 0 ? "hoy" : `en ${days} días`}`,
          porque: `Fecha ${Number(md.slice(3))}/${Number(md.slice(0, 2))}.`,
          accion: a,
        });
    }
  }

  return out.sort((a, b) => a.prioridad - b.prioridad);
}
