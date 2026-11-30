import { Capacitor, registerPlugin } from "@capacitor/core";

/* Native torch bridge (Adam, 2026-11-08): inside the Palm
 * Reading Android app (Capacitor wrapper), the page can light
 * the phone's back-camera torch directly through the native
 * Torch plugin — the control the web platform would not give
 * the browser on his phone. In a plain browser every call here
 * is a quiet no-op and the web torch constraint is tried
 * instead. */
interface TorchPlugin {
  setEnabled(options: { enabled: boolean }): Promise<void>;
  isAvailable(): Promise<{ available: boolean }>;
}

const Torch = registerPlugin<TorchPlugin>("Torch");

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Light or douse the native torch. Resolves true only when
 *  the native side confirmed the call. */
export async function setNativeTorch(enabled: boolean): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    await Torch.setEnabled({ enabled });
    return true;
  } catch {
    return false;
  }
}
