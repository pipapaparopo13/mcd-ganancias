// Sesión firmada con la contraseña del panel (HMAC-SHA256). Si cambia APP_PASSWORD,
// todas las sesiones abiertas dejan de valer. Web Crypto: sirve en middleware y en rutas.
export const AUTH_COOKIE = "mcd_ganancias";

function password(): string | null {
  return process.env.APP_PASSWORD || process.env.DASHBOARD_PASSWORD || null;
}

async function hmac(key: string, msg: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sessionToken(): Promise<string | null> {
  const p = password();
  return p ? hmac(p, "mcd-ganancias-sesion-v1") : null;
}

/** Compara la contraseña sin dar pistas por el tiempo de respuesta. */
export async function checkPassword(input: string): Promise<boolean> {
  const p = password();
  if (!p) return false;
  const [a, b] = await Promise.all([hmac("cmp", input), hmac("cmp", p)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
