// Avisos al móvil por Telegram. El token del bot va en TELEGRAM_BOT_TOKEN (Vercel);
// el chat se guarda al vincular (tabla config) o en TELEGRAM_CHAT_ID.
import "server-only";
import { hasDb, migrate, sql } from "./db";

const api = (method: string) => `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`;

export function telegramReady() {
  return !!process.env.TELEGRAM_BOT_TOKEN;
}

export async function chatId(): Promise<string | null> {
  if (process.env.TELEGRAM_CHAT_ID) return process.env.TELEGRAM_CHAT_ID;
  if (!hasDb()) return null;
  await migrate();
  const [r] = await sql()`select valor from config where clave = 'telegram_chat'`;
  return r?.valor ?? null;
}

export async function sendTelegram(text: string, chat?: string | null): Promise<boolean> {
  const id = chat ?? (await chatId());
  if (!telegramReady() || !id) return false;
  const r = await fetch(api("sendMessage"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: id, text, parse_mode: "HTML", disable_web_page_preview: true }),
    cache: "no-store",
  });
  return r.ok;
}

/** Busca el último chat que escribió al bot (tras pulsar Iniciar) y lo guarda. */
export async function linkTelegram(): Promise<string | null> {
  if (!telegramReady()) return null;
  const r = await fetch(api("getUpdates"), { cache: "no-store" });
  if (!r.ok) return null;
  const d = await r.json();
  const updates: any[] = d.result || [];
  const last = [...updates].reverse().find((u) => u.message?.chat?.id);
  const id = last ? String(last.message.chat.id) : null;
  if (id && hasDb()) {
    await migrate();
    await sql()`insert into config (clave, valor) values ('telegram_chat', ${id}) on conflict (clave) do update set valor = excluded.valor`;
  }
  return id;
}
