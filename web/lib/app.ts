/** Installing and working offline. A tiny store, separate from the instrument. */
type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
export type AppStatus = { install: "ready" | "ios" | "installed" | "none"; offline: boolean };

let status: AppStatus = { install: "none", offline: false };
export const SERVER_STATUS = status;
const watchers = new Set<() => void>();
let prompt: InstallEvent | null = null;

export const watchApp = (fn: () => void) => {
  watchers.add(fn);
  return () => void watchers.delete(fn);
};
export const getApp = () => status;
function set(patch: Partial<AppStatus>) {
  status = { ...status, ...patch };
  watchers.forEach((fn) => fn());
}

if (typeof window !== "undefined") {
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // offered in the Share tab instead of interrupting
    prompt = e as InstallEvent;
    set({ install: "ready" });
  });
  addEventListener("appinstalled", () => set({ install: "installed" }));
}

export function startApp() {
  const nav = navigator as Navigator & { standalone?: boolean };
  const apple = /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
  if (nav.standalone || matchMedia("(display-mode: standalone)").matches) set({ install: "installed" });
  else if (apple) set({ install: "ios" });
  performance.setResourceTimingBufferSize(600); // the list of files to keep comes from here
}

/** Keep the app itself for next time. Waits until the piano can be played, so it never slows a first visit. */
export function keepApp() {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/sw.js").then(() => keep(false)).catch(() => {});
}

export async function install() {
  if (!prompt) return;
  await prompt.prompt();
  const { outcome } = await prompt.userChoice;
  prompt = null;
  if (outcome !== "accepted") set({ install: "none" });
}

/** Once every sound has arrived, ask the service worker to keep all that this page used. */
export const keepForOffline = () => keep(true);

async function keep(everything: boolean) {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  const { active } = await navigator.serviceWorker.ready;
  const urls = performance.getEntriesByType("resource").map((r) => r.name).filter((u) => u.startsWith(location.origin));
  const channel = new MessageChannel();
  channel.port1.onmessage = (e) => everything && set({ offline: e.data === "kept" });
  active?.postMessage({ type: "keep", urls: [...new Set(urls)] }, [channel.port2]);
}
