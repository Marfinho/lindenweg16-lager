import { Seite } from "@/components/Kopf";
import { PickListen } from "./listen";

export default function PickenSeite() {
  return (
    <Seite titel="Picken" aktiv="/picken">
      <PickListen />
    </Seite>
  );
}
