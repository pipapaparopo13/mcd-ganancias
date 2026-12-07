import "server-only";
import { hasDb } from "./db";
import { NextResponse } from "next/server";

export function needDb() {
  if (!hasDb()) return NextResponse.json({ ok: false, error: "Falta crear la base de datos en Vercel (Storage → Neon)." }, { status: 503 });
  return null;
}
export const bad = (msg: string, status = 400) => NextResponse.json({ ok: false, error: msg }, { status });
