import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";

export const dynamic = "force-dynamic";

/** Download the Palm Reading Android app (Adam, 2026-11-08).
 *  The signed APK ships split into small parts beside the app
 *  (the deploy uploader's per-file cap), so the parts are
 *  reassembled here and streamed — the visitor receives the
 *  byte-identical APK built by ~/workspace/palm-native. */
export async function GET() {
  const dir = path.join(process.cwd(), "android-app");
  let manifest: { fileName: string; size: number; parts: string[] };
  try {
    manifest = JSON.parse(await fs.readFile(path.join(dir, "manifest.json"), "utf8"));
  } catch {
    return NextResponse.json({ error: "download unavailable" }, { status: 503 });
  }
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for (const p of manifest.parts) {
          controller.enqueue(await fs.readFile(path.join(dir, p)));
        }
        controller.close();
      } catch (e) {
        controller.error(e);
      }
    },
  });
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": `attachment; filename="${manifest.fileName}"`,
      "Content-Length": String(manifest.size),
    },
  });
}
