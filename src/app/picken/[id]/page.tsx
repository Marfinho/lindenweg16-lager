import { Seite } from "@/components/Kopf";
import { PickFuehrung } from "./fuehrung";

export default async function PickSeite({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Seite titel={`Pickliste ${id}`} aktiv="/picken">
      <PickFuehrung id={Number(id)} />
    </Seite>
  );
}
