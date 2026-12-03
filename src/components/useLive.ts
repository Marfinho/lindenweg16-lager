"use client";

import { useEffect, useRef, useState } from "react";
import type { LedSegmentAnzeige } from "@/lib/domain/regal";

export interface StationLive {
  zustand: string;
  gewichtG: number;
  stabil: boolean;
  behaelterId: string | null;
  zeit: number;
}

export interface Geraete {
  mqttVerbunden: boolean;
  regal: string;
  station: string;
}

/** Abonniert /api/station/stream (SSE). Der Browser verbindet bei Abbruch selbst neu. */
export function useLive(handler?: {
  pick?: (id: number) => void;
  behaelter?: (id: string) => void;
  hinweis?: (h: { text: string; art: string }) => void;
  leds?: (d: { segmente: LedSegmentAnzeige[]; jetzt: number }) => void;
}) {
  const [live, setLive] = useState<StationLive | null>(null);
  const [geraete, setGeraete] = useState<Geraete | null>(null);
  const [verbunden, setVerbunden] = useState(false);
  const h = useRef(handler);
  h.current = handler;

  useEffect(() => {
    const es = new EventSource("/api/station/stream");
    es.onopen = () => setVerbunden(true);
    es.onerror = () => setVerbunden(false);
    es.addEventListener("station", (e) => setLive(JSON.parse((e as MessageEvent).data)));
    es.addEventListener("geraete", (e) => setGeraete(JSON.parse((e as MessageEvent).data)));
    es.addEventListener("pick", (e) => h.current?.pick?.(JSON.parse((e as MessageEvent).data).picklisteId));
    es.addEventListener("behaelter", (e) => h.current?.behaelter?.(JSON.parse((e as MessageEvent).data).behaelterId));
    es.addEventListener("leds", (e) => h.current?.leds?.(JSON.parse((e as MessageEvent).data)));
    es.addEventListener("hinweis", (e) => h.current?.hinweis?.(JSON.parse((e as MessageEvent).data)));
    return () => es.close();
  }, []);

  return { live, geraete, verbunden };
}
