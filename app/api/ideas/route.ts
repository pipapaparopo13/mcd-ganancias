import { NextResponse } from "next/server";
import { ideasNow } from "@/lib/ideas-data";
import { parseSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request) {
  const settings = parseSettings(new URL(req.url).searchParams.get("ajustes"));
  const ideas = await ideasNow(settings);
  return NextResponse.json({ ok: true, generatedAt: new Date().toISOString(), ideas });
}
