import { Suspense } from "react";
import { Seite } from "@/components/Kopf";
import { Einlagern } from "./einlagern";

export default function EinlagernSeite() {
  return (
    <Seite titel="Einlagern" aktiv="/einlagern">
      <Suspense>
        <Einlagern />
      </Suspense>
    </Seite>
  );
}
