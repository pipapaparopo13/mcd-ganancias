import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, sessionToken } from "./lib/auth";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/login" || pathname === "/api/login") return NextResponse.next();
  // El cron de Vercel entra con su propia clave (se comprueba en la ruta)
  if ((pathname === "/api/contabilidad/sincronizar" || pathname === "/api/avisos/diario") && req.method === "GET" && req.headers.get("authorization")) return NextResponse.next();
  // Solo para probar en el propio ordenador con datos inventados
  if (process.env.DEMO === "1" && req.nextUrl.hostname === "localhost") return NextResponse.next();

  const expected = await sessionToken();
  const ok = !!expected && req.cookies.get(AUTH_COOKIE)?.value === expected;
  if (ok) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: "Sin sesión" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|app-192.png|app-512.png|apple-touch-icon.png).*)"],
};
