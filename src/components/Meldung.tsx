"use client";

export function Meldung({ text, art = "info" }: { text: string | null; art?: "info" | "ok" | "warnung" | "fehler" }) {
  if (!text) return null;
  const farbe = {
    info: "border-stone-300 bg-stone-100 dark:border-stone-700 dark:bg-stone-800",
    ok: "border-lw-gruen/40 bg-lw-gruen/10 text-lw-gruen",
    warnung: "border-lw-gelb/50 bg-lw-gelb/10 text-amber-700 dark:text-amber-300",
    fehler: "border-lw-rot/40 bg-lw-rot/10 text-lw-rot",
  }[art];
  return <div className={`rounded-lg border px-3 py-2 text-sm ${farbe}`} role={art === "fehler" ? "alert" : "status"}>{text}</div>;
}
