"use client";

import { useEffect, useRef, useState } from "react";

type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

/**
 * Behälter-ID per Kamera (BarcodeDetector, wenn der Browser ihn kann) oder per Eingabe.
 * Kamera braucht HTTPS oder localhost; im LAN per http bleibt die Eingabe.
 */
export function Scanner({ onId, platzhalter = "L16-B-000123" }: { onId: (id: string) => void; platzhalter?: string }) {
  const [wert, setWert] = useState("");
  const [kamera, setKamera] = useState(false);
  const [kannKamera, setKannKamera] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    setKannKamera("BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext);
  }, []);

  useEffect(() => {
    if (!kamera) return;
    let stream: MediaStream | null = null;
    let aktiv = true;
    const D = (window as unknown as { BarcodeDetector: new (o: unknown) => Detector }).BarcodeDetector;
    const det = new D({ formats: ["qr_code"] });
    (async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (!video.current) return;
      video.current.srcObject = stream;
      await video.current.play();
      while (aktiv) {
        const codes = await det.detect(video.current).catch(() => []);
        const c = codes.find((x) => /^L16-B-\d{6}$/.test(x.rawValue));
        if (c) {
          setKamera(false);
          onId(c.rawValue);
          break;
        }
        await new Promise((r) => setTimeout(r, 200));
      }
    })().catch(() => setKamera(false));
    return () => {
      aktiv = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [kamera, onId]);

  function absenden(e: React.FormEvent) {
    e.preventDefault();
    let id = wert.trim().toUpperCase();
    if (/^\d{1,6}$/.test(id)) id = `L16-B-${id.padStart(6, "0")}`;
    if (id) onId(id);
  }

  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={absenden} className="flex gap-2">
        <input
          className="eingabe font-mono"
          placeholder={platzhalter}
          value={wert}
          onChange={(e) => setWert(e.target.value)}
          inputMode="text"
          autoCapitalize="characters"
          aria-label="Behälter-ID"
        />
        <button className="knopf">Los</button>
      </form>
      <p className="text-xs text-stone-500">Nur die Nummer genügt, z. B. „123“.</p>
      {kannKamera && (
        <button className="knopf-leise" onClick={() => setKamera((k) => !k)}>
          {kamera ? "Kamera aus" : "QR mit Kamera scannen"}
        </button>
      )}
      {kamera && <video ref={video} className="aspect-square w-full rounded-lg bg-black object-cover" muted playsInline />}
    </div>
  );
}
