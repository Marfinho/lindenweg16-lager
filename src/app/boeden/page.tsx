import { Seite } from "@/components/Kopf";
import { Boeden } from "./boeden";

export default function BoedenSeite() {
  return (
    <Seite titel="Böden & Kalibrierung" aktiv="/boeden">
      <Boeden />
    </Seite>
  );
}
