/** Hands the calendar invite to the person: on a phone the share sheet (WhatsApp, email, Messages) with the file attached, elsewhere a download. */
export async function shareInvite(ics: string, fileName: string, title: string): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = new File([ics], fileName, { type: "text/calendar" });
  if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return "shared"; }
    catch (e) { if (e instanceof Error && e.name === "AbortError") return "cancelled"; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return "downloaded";
}

/** Hands a PDF to the person: the phone's share sheet with the file attached (WhatsApp, email, Messages), elsewhere a download. */
export async function sharePdf(bytes: Uint8Array, fileName: string, title: string, text: string): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = new File([bytes as BlobPart], fileName, { type: "application/pdf" });
  if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title, text }); return "shared"; }
    catch (e) { if (e instanceof Error && e.name === "AbortError") return "cancelled"; }
  }
  downloadFile(file);
  return "downloaded";
}
export function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
