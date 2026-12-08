import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import "./m.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JARVIS" };
export const viewport: Viewport = { themeColor: "#05040a", width: "device-width", initialScale: 1, maximumScale: 1, viewportFit: "cover" };

/** JARVIS on your phone: message it, call it in the browser, and it works on its cloud PC or your laptop. */
export default async function PhoneLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/m");
  return (
    <div className="m-app">
      <div className="m-aurora" aria-hidden="true"><i /><i /><i /></div>
      {children}
    </div>
  );
}
