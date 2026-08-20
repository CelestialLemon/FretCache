import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  ),
  title: "FretCache",
  description: "A focused four-song practice pipeline for guitarists.",
  openGraph: {
    title: "FretCache",
    description: "Practice it. Cache it. Keep it playable.",
    type: "website",
    url: "/",
    images: [
      {
        url: "/og.png",
        width: 1731,
        height: 909,
        alt: "FretCache — Practice it. Cache it. Keep it playable.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "FretCache",
    description: "Practice it. Cache it. Keep it playable.",
    images: ["/og.png"],
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#090a0c",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
