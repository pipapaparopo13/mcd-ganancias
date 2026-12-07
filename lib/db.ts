// Base de datos de contabilidad (Postgres en Neon, creada desde Vercel).
// Un solo libro: cada fila es una venta, una compra o un gasto, con base, IVA y total.
import "server-only";
import postgres from "postgres";

let client: postgres.Sql | null = null;

export function hasDb(): boolean {
  return !!(process.env.DATABASE_URL || process.env.POSTGRES_URL);
}

export function sql(): postgres.Sql {
  if (!client) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error("Falta la base de datos (DATABASE_URL)");
    const local = /localhost|127\.0\.0\.1|host=\//.test(url);
    client = postgres(url, { ssl: local ? false : "require", max: 1, idle_timeout: 20, prepare: false, onnotice: () => {} });
  }
  return client;
}

let migrated = false;

export async function migrate() {
  if (migrated) return;
  const db = sql();
  await db`
    create table if not exists apuntes (
      id            bigserial primary key,
      fecha         date not null,
      tipo          text not null check (tipo in ('venta','compra','gasto')),
      origen        text not null,              -- shopify, printful, meta, google, autonomos, manual
      ref           text not null,              -- id en el origen (pedido, factura, mes)
      numero        text,                       -- nº de factura emitida (ventas) o recibida
      contraparte   text,
      nif           text,
      pais          text,
      concepto      text,
      base          numeric(12,2) not null default 0,
      tipo_iva      numeric(5,2)  not null default 0,
      cuota_iva     numeric(12,2) not null default 0,
      total         numeric(12,2) not null default 0,
      regimen       text not null default 'general', -- general, isp (inversión sujeto pasivo), sin_iva
      deducible     boolean not null default true,
      estimado      boolean not null default false,  -- importe calculado, no sacado de una factura
      archivo_url   text,
      notas         text,
      creado        timestamptz not null default now(),
      actualizado   timestamptz not null default now(),
      unique (origen, ref)
    )`;
  await db`create index if not exists apuntes_fecha on apuntes (fecha)`;
  await db`
    create table if not exists contadores (
      serie text primary key,
      ultimo integer not null default 0
    )`;
  await db`
    create table if not exists sincronizaciones (
      id bigserial primary key,
      cuando timestamptz not null default now(),
      desde date, hasta date,
      resultado jsonb
    )`;
  await db`
    create table if not exists recurrentes (
      id bigserial primary key,
      proveedor text not null,
      nif text,
      concepto text,
      base numeric(12,2) not null,
      tipo_iva numeric(5,2) not null default 21,
      regimen text not null default 'general',
      dia integer not null default 1,
      desde date not null,
      activo boolean not null default true,
      creado timestamptz not null default now()
    )`;
  await db`create table if not exists config (clave text primary key, valor text not null)`;
  migrated = true;
}

export type Apunte = {
  id: number;
  fecha: string;
  tipo: "venta" | "compra" | "gasto";
  origen: string;
  ref: string;
  numero: string | null;
  contraparte: string | null;
  nif: string | null;
  pais: string | null;
  concepto: string | null;
  base: number;
  tipo_iva: number;
  cuota_iva: number;
  total: number;
  regimen: "general" | "isp" | "sin_iva";
  deducible: boolean;
  estimado: boolean;
  archivo_url: string | null;
  notas: string | null;
};

export function rowToApunte(r: Record<string, unknown>): Apunte {
  const n = (v: unknown) => Number(v) || 0;
  return {
    ...(r as unknown as Apunte),
    id: n(r.id),
    fecha: r.fecha instanceof Date ? r.fecha.toISOString().slice(0, 10) : String(r.fecha).slice(0, 10),
    base: n(r.base),
    tipo_iva: n(r.tipo_iva),
    cuota_iva: n(r.cuota_iva),
    total: n(r.total),
  };
}
