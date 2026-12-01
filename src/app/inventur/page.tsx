import { Seite } from "@/components/Kopf";
import { Inventur } from "./inventur";

export default function InventurSeite() {
  return (
    <Seite titel="Inventur" aktiv="/inventur">
      <Inventur />
    </Seite>
  );
}
