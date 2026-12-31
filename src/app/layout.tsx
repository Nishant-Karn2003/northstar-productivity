import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Northstar — Plan Your Days. Build Your Future.",
  description: "Plan your future, organize your present, and keep moving toward what matters.",
  applicationName: "Northstar",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Northstar" },
  icons: { icon: "/northstar.svg", apple: "/apple-touch-icon.png" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="light">
      <body>{children}</body>
    </html>
  );
}
