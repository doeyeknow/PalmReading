import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Voice-over for the reading video (Adam, 2026-11-30). When
 *  ELEVENLABS_API_KEY is set in this project's environment the
 *  narration is spoken by the voice service and can be baked
 *  into the downloadable video; without it the route answers
 *  501 and the player falls back to the device's own voice
 *  (captions are burned into downloads either way). The key
 *  never reaches the browser. */
const DEFAULT_VOICE = "21m00Tcm4TlvDq8ikWAM"; // Rachel

export async function POST(req: NextRequest) {
  const key = process.env.ELEVENLABS_API_KEY || "";
  if (!key) {
    return NextResponse.json({ error: "voice_unconfigured" }, { status: 501 });
  }
  let text = "";
  try {
    const body = await req.json();
    text = String(body?.text || "").slice(0, 600).trim();
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (!text) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const voiceId = process.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE;
  try {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: "POST",
      headers: {
        "xi-api-key": key,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_multilingual_v2",
        voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.3 },
      }),
    });
    if (!res.ok) {
      return NextResponse.json({ error: "voice_failed" }, { status: 502 });
    }
    const audio = await res.arrayBuffer();
    return new NextResponse(audio, {
      status: 200,
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=3600" },
    });
  } catch {
    return NextResponse.json({ error: "voice_failed" }, { status: 502 });
  }
}
