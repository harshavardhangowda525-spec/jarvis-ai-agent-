import { Suspense } from "react";
import { GeoView } from "@/components/geo/geo-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Geo — JARVIS" };

/** "Show me the nearest cafés": the satellite globe, the places near you, a close-up and the distance. */
export default function GeoPage() {
  return <Suspense fallback={null}><GeoView /></Suspense>;
}
