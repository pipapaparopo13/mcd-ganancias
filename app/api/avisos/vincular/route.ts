import { NextResponse } from "next/server";
import { chatId, linkTelegram, sendTelegram, telegramReady } from "@/lib/telegram";
import { bad } from "@/lib/guard";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ ok: true, bot: telegramReady(), linked: !!(await chatId().catch(() => null)) });
}

// Vincula el chat que acaba de escribir al bot y manda un mensaje de prueba
export async function POST() {
  if (!telegramReady()) return bad("Falta el token del bot en Vercel (TELEGRAM_BOT_TOKEN)", 503);
  const id = (await chatId().catch(() => null)) || (await linkTelegram());
  if (!id) return bad("No encuentro tu chat. Abre el bot en Telegram, pulsa «Iniciar» (o escríbele «hola») y vuelve a probar.", 404);
  const ok = await sendTelegram("✅ Avisos del Centro de mando activados. Te escribiré cada mañana con el resumen.", id);
  return ok ? NextResponse.json({ ok: true }) : bad("Telegram no ha aceptado el mensaje", 502);
}
