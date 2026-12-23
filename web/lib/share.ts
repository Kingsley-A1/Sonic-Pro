import { encodeTune, type Tune } from "./tape.ts";

export type Shared = "shared" | "copied" | "saved" | "cancelled" | "failed";

/** The part after # never leaves the phone, so a shared tune is not sent to our server. */
export const tuneLink = (tune: Tune) => `${location.origin}/#t=${encodeTune(tune)}`;

export async function shareLink(url: string, text: string): Promise<Shared> {
  if (navigator.share) {
    try {
      await navigator.share({ title: "Sonic Piano", text, url });
      return "shared";
    } catch (e) {
      if ((e as Error).name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}

export const canShareFile = (file: File) => !!navigator.canShare?.({ files: [file] });
export async function shareFile(file: File): Promise<Shared> {
  try {
    await navigator.share({ files: [file], title: "Sonic Piano" });
    return "shared";
  } catch (e) {
    if ((e as Error).name === "AbortError") return "cancelled";
    return saveFile(file);
  }
}
export function saveFile(file: File): Shared {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return "saved";
}
