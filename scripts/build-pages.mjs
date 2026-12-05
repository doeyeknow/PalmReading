#!/usr/bin/env node
/** Cloudflare Pages static build for Palm Reading.
 *
 * The production /api/* surface is served by the entitlements
 * Worker, so the Pages bundle must contain pages/assets only.
 * Next's static export cannot include the Vercel-era route
 * handlers, so this script temporarily moves the server-only
 * route folders aside, runs `next build` with NEXT_PAGES=1,
 * restores them, then assembles the Android APK into out/.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stashDir = path.join(root, ".pages-build-stash");
const serverRoutes = [
  { from: path.join(root, "app", "api"), to: path.join(stashDir, "api") },
  { from: path.join(root, "app", "download"), to: path.join(stashDir, "download") },
  { from: path.join(root, "app", "r"), to: path.join(stashDir, "r") },
];

function exists(p) {
  return fs.existsSync(p);
}

function restoreRoutes() {
  for (const { from, to } of serverRoutes) {
    if (exists(to) && !exists(from)) {
      fs.renameSync(to, from);
    }
  }
  if (exists(stashDir) && fs.readdirSync(stashDir).length === 0) {
    fs.rmdirSync(stashDir);
  }
}

function recoverStash() {
  if (!exists(stashDir)) return;
  const conflicts = serverRoutes.filter(({ from, to }) => exists(from) && exists(to));
  if (conflicts.length > 0) {
    throw new Error(
      `.pages-build-stash contains routes that also exist in app/: ${conflicts
        .map(({ from }) => path.relative(root, from))
        .join(", ")}. Restore manually before building.`,
    );
  }
  restoreRoutes();
}

function stashRoutes() {
  recoverStash();
  fs.mkdirSync(stashDir, { recursive: true });
  for (const { from, to } of serverRoutes) {
    if (exists(from)) fs.renameSync(from, to);
  }
}

function assembleApk() {
  const manifestPath = path.join(root, "android-app", "manifest.json");
  if (!exists(manifestPath)) return;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const outFile = path.join(root, "out", "download", "palm-reading.apk");
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const hash = createHash("sha256");
  let size = 0;
  const fd = fs.openSync(outFile, "w");
  try {
    for (const part of manifest.parts) {
      const bytes = fs.readFileSync(path.join(root, "android-app", part));
      fs.writeSync(fd, bytes);
      hash.update(bytes);
      size += bytes.length;
    }
  } finally {
    fs.closeSync(fd);
  }
  if (manifest.size && size !== manifest.size) {
    throw new Error(`APK size mismatch: assembled ${size}, manifest ${manifest.size}`);
  }
  if (manifest.sha256 && hash.digest("hex") !== manifest.sha256) {
    throw new Error("APK sha256 mismatch after assembly");
  }
  console.log(`Assembled out/download/palm-reading.apk (${size} bytes)`);
}

let buildStatus = 1;
try {
  stashRoutes();
  const nextBin = path.join(root, "node_modules", ".bin", "next");
  const result = spawnSync(nextBin, ["build"], {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      NEXT_PAGES: "1",
      NEXT_PUBLIC_ENTITLEMENT_PUBLIC_KEY:
        process.env.NEXT_PUBLIC_ENTITLEMENT_PUBLIC_KEY ||
        "ePFSqnDcNgr3VFq4zOMB8t60GuMbjzYIhHeNilnKO3E",
    },
  });
  buildStatus = result.status ?? 1;
} finally {
  restoreRoutes();
}

if (buildStatus !== 0) {
  process.exit(buildStatus);
}

assembleApk();
console.log("Pages build complete: out/");
