import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { bad } from "@/lib/guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Ticket = z.object({
  proveedor: z.string(),
  nif: z.string(),
  numero: z.string(),
  fecha: z.string(), // AAAA-MM-DD
  concepto: z.string(),
  base: z.number(),
  tipo_iva: z.number(),
  cuota_iva: z.number(),
  total: z.number(),
});

// ¿Está activada la lectura de tickets? (hace falta ANTHROPIC_API_KEY en Vercel)
export async function GET() {
  return NextResponse.json({ ok: true, enabled: !!process.env.ANTHROPIC_API_KEY });
}

// Lee una foto o PDF de un ticket/factura y devuelve los datos para rellenar el gasto. No guarda nada.
export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) return bad("La lectura de tickets no está activada", 503);
  const f = await req.formData();
  const file = f.get("archivo");
  if (!(file instanceof File) || file.size === 0) return bad("Falta la foto o el PDF");
  if (file.size > 8 * 1024 * 1024) return bad("El archivo pesa más de 8 MB");
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const isPdf = file.type === "application/pdf";
  const img = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type);
  if (!isPdf && !img) return bad("Sube una foto JPG o PNG, o un PDF (las fotos HEIC del iPhone: compártelas como JPG)");

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: zodOutputFormat(Ticket) },
      messages: [
        {
          role: "user",
          content: [
            isPdf
              ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
              : { type: "image", source: { type: "base64", media_type: file.type as "image/jpeg", data } },
            {
              type: "text",
              text:
                "Es un ticket o factura de un gasto de un negocio en España. Extrae: proveedor (nombre del emisor), nif (del emisor, vacío si no sale), " +
                "numero (de factura o ticket, vacío si no sale), fecha (AAAA-MM-DD), concepto (muy breve), base imponible sin IVA, tipo_iva en %, cuota_iva y total. " +
                "Si hay varios tipos de IVA, usa el principal y suma bases y cuotas. Si solo sale el total con IVA incluido, calcula la base con el tipo que aparezca. Números con punto decimal.",
            },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return bad("No se ha podido leer el ticket. Rellénalo a mano.", 422);
    return NextResponse.json({ ok: true, ticket: response.parsed_output });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return bad("La clave de lectura de tickets no es válida", 503);
    if (e instanceof Anthropic.RateLimitError) return bad("Demasiadas lecturas seguidas. Prueba en un minuto.", 429);
    if (e instanceof Anthropic.APIError) return bad(`No se ha podido leer el ticket (error ${e.status})`, 502);
    return bad("No se ha podido leer el ticket", 502);
  }
}
