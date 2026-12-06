// Calendario de Madrid (con cambio de hora). Todo lo que viene de Shopify y Printful
// está en UTC: aquí se convierte a días, semanas, meses y trimestres de Madrid.

export const TZ = "Europe/Madrid";

const dayFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** "YYYY-MM-DD" del día de Madrid en que cae ese instante. */
export function madridDay(d: Date): string {
  return dayFmt.format(d);
}

/** Minutos que Madrid va por delante de UTC en ese instante (60 o 120). */
export function madridOffsetMin(d: Date): number {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(d);
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second"));
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60000);
}

/** Instante UTC de las 00:00 de Madrid de ese día. */
export function madridMidnight(day: string): Date {
  const [y, m, dd] = day.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, dd);
  let t = guess - madridOffsetMin(new Date(guess)) * 60000;
  // Segunda pasada por si el cambio de hora cae entre medias
  t = guess - madridOffsetMin(new Date(t)) * 60000;
  return new Date(t);
}

/** Suma días a una fecha "YYYY-MM-DD" (aritmética de calendario, sin horas). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.round((b - a) / 86400000);
}

/** Lista de días de from a to, ambos incluidos. */
export function dayList(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Lunes de la semana de ese día. */
export function mondayOf(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 domingo
  return addDays(day, -((wd + 6) % 7));
}

export function isIsoDay(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}
