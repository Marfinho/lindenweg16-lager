"use client";

import { useState } from "react";

/** Große Mengeneingabe mit −/+ für die Bedienung am Regal. */
export function MengeFeld({ wert, onWert, min = 0 }: { wert: number; onWert: (n: number) => void; min?: number }) {
  const [text, setText] = useState(String(wert));
  const setze = (n: number) => {
    const v = Math.max(min, n);
    setText(String(v));
    onWert(v);
  };
  return (
    <div className="flex items-stretch gap-2">
      <button type="button" className="knopf-leise w-14 text-2xl" onClick={() => setze((Number(text) || 0) - 1)} aria-label="weniger">−</button>
      <input
        className="eingabe text-center text-2xl font-semibold"
        inputMode="numeric"
        value={text}
        onChange={(e) => {
          setText(e.target.value.replace(/\D/g, ""));
          const n = parseInt(e.target.value, 10);
          if (!Number.isNaN(n)) onWert(Math.max(min, n));
        }}
      />
      <button type="button" className="knopf-leise w-14 text-2xl" onClick={() => setze((Number(text) || 0) + 1)} aria-label="mehr">+</button>
    </div>
  );
}
