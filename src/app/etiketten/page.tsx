import { Suspense } from "react";
import { Seite } from "@/components/Kopf";
import { Etiketten } from "./etiketten";

export default function EtikettenSeite() {
  return (
    <Seite titel="Etiketten" aktiv="/etiketten">
      <Suspense>
        <Etiketten />
      </Suspense>
    </Seite>
  );
}
