// Thin wrapper around the native iPhone features (Capacitor plugins).
// Every function is safe to call in a normal browser: it falls back to the web API or does nothing.
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { Share } from "@capacitor/share";
import { StatusBar, Style } from "@capacitor/status-bar";
import { SplashScreen } from "@capacitor/splash-screen";
import { Keyboard } from "@capacitor/keyboard";
import { Network } from "@capacitor/network";
import { Clipboard } from "@capacitor/clipboard";
import { KeepAwake } from "@capacitor-community/keep-awake";

export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform();

const quiet = (promise) => Promise.resolve(promise).catch(() => {});

export const haptics = {
  // Picking / unpicking a card.
  select: () => (isNative ? quiet(Haptics.selectionChanged()) : quiet(navigator.vibrate?.(8))),
  // Submitting a card, judge picking a winner.
  tap: (style = "medium") =>
    isNative
      ? quiet(Haptics.impact({ style: style === "heavy" ? ImpactStyle.Heavy : style === "light" ? ImpactStyle.Light : ImpactStyle.Medium }))
      : quiet(navigator.vibrate?.(15)),
  // You won the round or the game.
  success: () => (isNative ? quiet(Haptics.notification({ type: NotificationType.Success })) : quiet(navigator.vibrate?.([20, 40, 30]))),
  warning: () => (isNative ? quiet(Haptics.notification({ type: NotificationType.Warning })) : undefined),
  error: () => (isNative ? quiet(Haptics.notification({ type: NotificationType.Error })) : undefined)
};

// Native share sheet (Messages, WhatsApp, AirDrop...). Returns "shared", "copied", or "cancelled".
export async function shareInvite({ title, text, url }) {
  try {
    if (isNative) {
      await Share.share({ title, text, url, dialogTitle: title });
      return "shared";
    }
    if (navigator.share) {
      await navigator.share({ title, text, url });
      return "shared";
    }
  } catch (error) {
    // The person closed the share sheet.
    if (/cancel|abort/i.test(String(error?.message || error?.name || ""))) return "cancelled";
  }
  const copied = await copyText(url ? `${text} ${url}` : text);
  return copied ? "copied" : "cancelled";
}

export async function copyText(text) {
  try {
    if (isNative) await Clipboard.write({ string: text });
    else await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// Keep the phone from dimming / locking while you're in a game.
let awake = false;
export function setKeepAwake(on) {
  if (!isNative || on === awake) return;
  awake = on;
  quiet(on ? KeepAwake.keepAwake() : KeepAwake.allowSleep());
}

// Called once at startup. onResume runs when the app comes back to the foreground.
export function initNative({ onResume, onNetworkChange } = {}) {
  const cleanups = [];
  if (onNetworkChange) {
    const update = (online) => onNetworkChange(online);
    if (isNative) {
      quiet(Network.getStatus().then((status) => update(status.connected)));
      const handle = Network.addListener("networkStatusChange", (status) => update(status.connected));
      cleanups.push(() => quiet(handle.then((h) => h.remove())));
    } else {
      const on = () => update(true);
      const off = () => update(false);
      window.addEventListener("online", on);
      window.addEventListener("offline", off);
      update(navigator.onLine !== false);
      cleanups.push(() => {
        window.removeEventListener("online", on);
        window.removeEventListener("offline", off);
      });
    }
  }
  if (!isNative) return () => cleanups.forEach((fn) => fn());

  document.documentElement.classList.add("native", `platform-${platform}`);
  quiet(StatusBar.setStyle({ style: Style.Dark }));
  quiet(StatusBar.setOverlaysWebView({ overlay: true }));
  // Fade the splash screen out once the first screen has painted.
  requestAnimationFrame(() => setTimeout(() => quiet(SplashScreen.hide({ fadeOutDuration: 250 })), 150));

  const listeners = [
    App.addListener("resume", () => onResume?.()),
    Keyboard.addListener("keyboardWillShow", (info) => {
      document.documentElement.classList.add("keyboard-open");
      document.documentElement.style.setProperty("--keyboard-height", `${info.keyboardHeight}px`);
      // Keep the field you're typing in visible above the keyboard.
      setTimeout(() => document.activeElement?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 50);
    }),
    Keyboard.addListener("keyboardWillHide", () => {
      document.documentElement.classList.remove("keyboard-open");
      document.documentElement.style.setProperty("--keyboard-height", "0px");
    })
  ];
  quiet(Keyboard.setAccessoryBarVisible({ isVisible: true }));
  cleanups.push(() => listeners.forEach((listener) => quiet(listener.then((h) => h.remove()))));
  return () => cleanups.forEach((fn) => fn());
}

// A random id for this install, so a host can keep a removed player out of their room.
export function getDeviceId() {
  let id = localStorage.getItem("mhmrDeviceId");
  if (!id) {
    id = (crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
    localStorage.setItem("mhmrDeviceId", id);
  }
  return id;
}
