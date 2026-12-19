import "./style.css";
import "./precision.css";
export const metadata = {
  title: "Infinity CRM · Infinity Web & Apps",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/192.png", apple: "/192.png" },
  appleWebApp: { capable: true, title: "Infinity CRM" },
};
export const viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

