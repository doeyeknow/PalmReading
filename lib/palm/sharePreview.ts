import { completeShareGate, fetchShareGateStatus, startShareGate, uploadShareSnapshot } from "./api";

/* Share-gated preview (Adam, 2026-12-05): a locked reading's
 * free preview opens only after the reader shares the reading
 * to social media. The share page is created at share time and
 * its URL is handed only to the share sheet / social target —
 * it is never rendered, copied, or shown in the app. */

export type SocialTarget = "sheet" | "facebook" | "tiktok" | "instagram" | "x" | "whatsapp" | "telegram";

export function previewShareKey(id: string): string {
  return `palm-preview-shared-${id}`;
}

export function hasSharedPreview(id: string | null | undefined): boolean {
  if (!id) return false;
  try {
    return localStorage.getItem(previewShareKey(id)) === "1";
  } catch {
    return false;
  }
}

export function markPreviewShared(id: string | null | undefined): void {
  if (!id) return;
  try {
    localStorage.setItem(previewShareKey(id), "1");
  } catch {
    /* The preview still opens for this visit via component state. */
  }
}

export function canUseShareSheet(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}

function shareText(element: string, full: boolean): { title: string; text: string } {
  const article = /^[aeiou]/i.test(element) ? "an" : "a";
  return {
    title: `I have ${article} ${element} hand.`,
    text: full ? "Watch my full palm reading video…" : "See what's written in your palm…",
  };
}

function socialIntent(target: SocialTarget, url: string, title: string, text: string): string | null {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(`${title} ${text}`);
  switch (target) {
    case "facebook":
      return `https://www.facebook.com/sharer/sharer.php?u=${u}`;
    case "x":
      return `https://twitter.com/intent/tweet?text=${t}&url=${u}`;
    case "whatsapp":
      return `https://wa.me/?text=${t}%20${u}`;
    case "telegram":
      return `https://t.me/share/url?url=${u}&text=${t}`;
    default:
      return null;
  }
}

export interface ShareResult {
  ok: boolean;
  pending?: boolean;
  message?: string;
}

async function waitForShareVerification(readingId: string, tries = 5): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const status = await fetchShareGateStatus(readingId);
    if (status?.satisfied) return true;
    await new Promise((r) => setTimeout(r, 1200));
  }
  const status = await fetchShareGateStatus(readingId);
  return Boolean(status?.satisfied);
}

/** Create the share page and hand its URL only to the chosen
 *  social target. Returns ok when the share sheet completed or
 *  a social share window was opened; browsers cannot confirm a
 *  TikTok/Instagram post itself, so those targets use the
 *  device share sheet where the apps appear. */
export async function shareReadingToSocial(
  readingId: string,
  opts: { full: boolean; element: string; target: SocialTarget },
): Promise<ShareResult> {
  const intentTarget = socialIntent(opts.target, "https://palm.eyeknow.app", "", "") !== null;
  let win: Window | null = null;
  if (intentTarget) {
    try {
      win = window.open("", "_blank", "width=640,height=560");
    } catch {
      win = null;
    }
  }

  let shareId: string | null = null;
  let sharePath: string | null = null;
  if (opts.full) {
    sharePath = await uploadShareSnapshot(readingId, true);
  } else {
    const gate = await startShareGate(readingId);
    if (gate?.satisfied) {
      try { win?.close(); } catch { /* already closed */ }
      return { ok: true };
    }
    shareId = gate?.shareId ?? null;
    sharePath = gate?.sharePath ?? null;
  }
  if (!sharePath) {
    try { win?.close(); } catch { /* already closed */ }
    return { ok: false, message: "Could not make the share page — try again." };
  }
  const url = sharePath.startsWith("http") ? sharePath : `${window.location.origin}${sharePath}`;
  const { title, text } = shareText(opts.element, opts.full);

  if (opts.target === "sheet" || opts.target === "tiktok" || opts.target === "instagram") {
    if (!canUseShareSheet()) {
      return {
        ok: false,
        message: opts.target === "sheet"
          ? "Sharing needs the share sheet on this device — use Facebook, X, or WhatsApp here."
          : "TikTok and Instagram sharing opens from the share sheet on your phone — use Facebook, X, or WhatsApp here.",
      };
    }
    try {
      await navigator.share({ title, text, url });
      if (opts.full) return { ok: true };
      if (shareId) await completeShareGate(readingId, shareId, opts.target, "share_sheet");
      if (await waitForShareVerification(readingId)) return { ok: true };
      return {
        ok: false,
        pending: true,
        message: "Shared — open the link from your post once so we can verify it came from the social app. Your preview opens as soon as that check lands.",
      };
    } catch (e) {
      const name = (e as { name?: string })?.name;
      return {
        ok: false,
        message: name === "AbortError"
          ? "Sharing was cancelled — your preview stays closed."
          : "Sharing didn't finish — your preview stays closed.",
      };
    }
  }

  const intent = socialIntent(opts.target, url, title, text);
  if (!intent) return { ok: false, message: "That share target isn't available here." };
  let opened: Window | null = null;
  if (win) {
    try {
      win.opener = null;
      win.location.href = intent;
      opened = win;
    } catch {
      /* fall through to a direct open */
    }
  }
  if (!opened) opened = window.open(intent, "_blank", "noopener,noreferrer,width=640,height=560");
  if (!opened) {
    return { ok: false, message: "The share window was blocked — allow pop-ups for this site and try again." };
  }
  if (opts.full) return { ok: true };
  if (shareId) await completeShareGate(readingId, shareId, opts.target, "intent_opened");
  if (await waitForShareVerification(readingId)) return { ok: true };
  return {
    ok: false,
    pending: true,
    message: "Post it, then come back here — your preview opens when the social app fetches or opens the link.",
  };
}
