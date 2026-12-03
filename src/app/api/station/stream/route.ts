import { liveBus, type LiveEreignis } from "@/lib/station/liveBus";
import { ledBus } from "@/lib/mqtt/client";

export const dynamic = "force-dynamic";

/** Server-Sent Events für Tablet (/station) und Handy (/picken): Station live, Geräte, Pick-Fortschritt. */
export async function GET(req: Request) {
  const bus = liveBus();
  const enc = new TextEncoder();
  let aufraeumen = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const senden = (e: LiveEreignis) => {
        try {
          controller.enqueue(enc.encode(`event: ${e.typ}\ndata: ${JSON.stringify(e.daten)}\n\n`));
        } catch {
          aufraeumen();
        }
      };
      controller.enqueue(enc.encode(`retry: 2000\n\n`));
      if (bus.letzte) senden({ typ: "station", daten: bus.letzte });
      senden({ typ: "geraete", daten: bus.letzteGeraete ?? { ...ledBus().status } });
      senden({ typ: "leds", daten: ledBus().leds() });
      bus.on("ereignis", senden);
      const ping = setInterval(() => {
        try {
          controller.enqueue(enc.encode(`: ping\n\n`));
        } catch {
          aufraeumen();
        }
      }, 15_000);
      aufraeumen = () => {
        clearInterval(ping);
        bus.off("ereignis", senden);
      };
      req.signal.addEventListener("abort", () => {
        aufraeumen();
        try {
          controller.close();
        } catch {}
      });
    },
    cancel() {
      aufraeumen();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
