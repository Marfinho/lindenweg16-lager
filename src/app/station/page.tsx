import { StationTablet } from "./tablet";

export const metadata = { title: "Station · Lager-Hub" };

/** Tablet neben der Wiegestation. Aufruf einmalig mit ?t=<STATION_TOKEN>, danach per Geräte-Cookie. */
export default function StationSeite() {
  return <StationTablet />;
}
