// Datos del negocio que se pueden cambiar desde Ajustes sin tocar código.
// Se guardan en una cookie del navegador (no son secretos).

export type Settings = {
  ivaPct: number; // IVA de las ventas
  feePct: number; // comisión de pago (%)
  feeFixed: number; // comisión fija por pedido (€)
  autonomosMes: number; // cuota de autónomos (€/mes)
  shopifyMes: number; // cuota Shopify (€/mes)
  otrosMes: number; // otros gastos fijos (€/mes)
  objetivoMes: number; // beneficio que quieres sacar al mes (€); 0 = sin objetivo
  pct130: number; // 0 = tramos de Navarra (6/12/18/24 %); >0 fuerza ese % en el modelo 130
};

export const DEFAULT_SETTINGS: Settings = {
  ivaPct: 21,
  feePct: 2.9,
  feeFixed: 0.3,
  autonomosMes: 89,
  shopifyMes: 0,
  otrosMes: 0,
  objetivoMes: 0,
  pct130: 0,
};

export const SETTINGS_COOKIE = "mcd_ajustes";

const LIMITS: Record<keyof Settings, [number, number]> = {
  ivaPct: [0, 50],
  feePct: [0, 20],
  feeFixed: [0, 5],
  autonomosMes: [0, 2000],
  shopifyMes: [0, 2000],
  otrosMes: [0, 20000],
  objetivoMes: [0, 1000000],
  pct130: [0, 30],
};

export function parseSettings(raw: unknown): Settings {
  let obj: Record<string, unknown> = {};
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === "object") {
    obj = raw as Record<string, unknown>;
  }
  const out = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(LIMITS) as (keyof Settings)[]) {
    const v = Number(obj[k]);
    const [lo, hi] = LIMITS[k];
    if (Number.isFinite(v) && v >= lo && v <= hi) out[k] = v;
  }
  return out;
}
