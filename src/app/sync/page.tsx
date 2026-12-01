import { Seite } from "@/components/Kopf";
import { SyncAnsicht } from "./ansicht";

export default function SyncSeite() {
  return (
    <Seite titel="ERP-Abgleich" aktiv="/sync">
      <SyncAnsicht />
    </Seite>
  );
}
