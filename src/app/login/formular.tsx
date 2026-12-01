"use client";

import { useState } from "react";

export function LoginFormular({ weiter }: { weiter: string }) {
  const [fehler, setFehler] = useState("");
  const [laeuft, setLaeuft] = useState(false);

  async function absenden(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLaeuft(true);
    setFehler("");
    const passwort = new FormData(e.currentTarget).get("passwort");
    const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passwort }) });
    setLaeuft(false);
    if (r.ok) window.location.href = weiter;
    else setFehler("Passwort falsch");
  }

  return (
    <form onSubmit={absenden} className="karte flex flex-col gap-3">
      <label className="etikett" htmlFor="passwort">Passwort</label>
      <input id="passwort" name="passwort" type="password" autoComplete="current-password" className="eingabe" autoFocus required />
      {fehler && <p className="text-sm text-lw-rot">{fehler}</p>}
      <button className="knopf" disabled={laeuft}>Anmelden</button>
    </form>
  );
}
