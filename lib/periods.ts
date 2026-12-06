import { addDays, daysBetween, madridDay, madridMidnight, mondayOf, isIsoDay } from "./tz";

export type PeriodKey = "today" | "week" | "month" | "quarter" | "range";

export type Window = {
  from: string; // primer día (Madrid), incluido
  to: string; // último día (Madrid), incluido
  /** Fin exacto (instante). Para periodos que acaban hoy, "ahora"; si no, fin del día `to`. */
  untilMs?: number;
};

export type PeriodSpec = {
  key: PeriodKey;
  label: string;
  compareLabel: string;
  current: Window;
  previous: Window;
};

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function fmtShort(day: string) {
  return `${Number(day.slice(8, 10))} ${MESES[Number(day.slice(5, 7)) - 1].slice(0, 3)}`;
}

/**
 * Periodo actual y su comparación. Los periodos que acaban hoy se comparan con el
 * mismo trozo del periodo anterior (p. ej. hoy hasta las 18:00 contra ayer hasta las 18:00).
 */
export function resolvePeriod(key: PeriodKey, now: Date, from?: string, to?: string): PeriodSpec {
  const today = madridDay(now);
  const elapsedMs = now.getTime() - madridMidnightMs(today);

  if (key === "range" && isIsoDay(from) && isIsoDay(to)) {
    const [a, b] = from <= to ? [from, to] : [to, from];
    const end = b > today ? today : b;
    const n = daysBetween(a, end) + 1;
    return {
      key,
      label: `${fmtShort(a)} – ${fmtShort(end)}`,
      compareLabel: `vs ${n} días antes`,
      current: { from: a, to: end, untilMs: end === today ? now.getTime() : undefined },
      previous: { from: addDays(a, -n), to: addDays(a, -1) },
    };
  }

  if (key === "week") {
    const mon = mondayOf(today);
    const n = daysBetween(mon, today);
    const pMon = addDays(mon, -7);
    return {
      key,
      label: `Semana del ${fmtShort(mon)}`,
      compareLabel: "vs misma altura semana pasada",
      current: { from: mon, to: today, untilMs: now.getTime() },
      previous: { from: pMon, to: addDays(pMon, n), untilMs: madridMidnightMs(addDays(pMon, n)) + elapsedMs },
    };
  }

  if (key === "month") {
    const first = today.slice(0, 8) + "01";
    const y = Number(today.slice(0, 4));
    const m = Number(today.slice(5, 7));
    const pFirst = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
    const pLast = addDays(first, -1);
    let pTo = addDays(pFirst, daysBetween(first, today));
    let untilMs: number | undefined = madridMidnightMs(pTo) + elapsedMs;
    if (pTo > pLast) {
      pTo = pLast;
      untilMs = undefined;
    }
    return {
      key,
      label: `${MESES[m - 1][0].toUpperCase()}${MESES[m - 1].slice(1)} ${y}`,
      compareLabel: "vs misma altura mes pasado",
      current: { from: first, to: today, untilMs: now.getTime() },
      previous: { from: pFirst, to: pTo, untilMs },
    };
  }

  if (key === "quarter") {
    const y = Number(today.slice(0, 4));
    const q = Math.floor((Number(today.slice(5, 7)) - 1) / 3); // 0..3
    const first = `${y}-${String(q * 3 + 1).padStart(2, "0")}-01`;
    const pY = q === 0 ? y - 1 : y;
    const pQ = q === 0 ? 3 : q - 1;
    const pFirst = `${pY}-${String(pQ * 3 + 1).padStart(2, "0")}-01`;
    const pLast = addDays(first, -1);
    let pTo = addDays(pFirst, daysBetween(first, today));
    let untilMs: number | undefined = madridMidnightMs(pTo) + elapsedMs;
    if (pTo > pLast) {
      pTo = pLast;
      untilMs = undefined;
    }
    return {
      key,
      label: `${q + 1}.º trimestre ${y}`,
      compareLabel: "vs misma altura trimestre pasado",
      current: { from: first, to: today, untilMs: now.getTime() },
      previous: { from: pFirst, to: pTo, untilMs },
    };
  }

  // Hoy
  const yest = addDays(today, -1);
  return {
    key: "today",
    label: "Hoy",
    compareLabel: "vs ayer a esta hora",
    current: { from: today, to: today, untilMs: now.getTime() },
    previous: { from: yest, to: yest, untilMs: madridMidnightMs(yest) + elapsedMs },
  };
}

function madridMidnightMs(day: string) {
  return madridMidnight(day).getTime();
}

/** Inicio y fin (instantes UTC) de una ventana. */
export function windowBounds(w: Window): { startMs: number; endMs: number } {
  const startMs = madridMidnightMs(w.from);
  const endMs = w.untilMs ?? madridMidnightMs(addDays(w.to, 1));
  return { startMs, endMs };
}
