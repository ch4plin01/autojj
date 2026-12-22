import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Toaster } from "sonner";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "AutoJJ — AI Viral Video Generator",
    template: "%s | AutoJJ",
  },
  description:
    "Create viral TikTok, Reels & Shorts with AI-powered beat sync, auto-cut, and cinematic transitions. No editing skills needed.",
  keywords: [
    "AI video editor",
    "beat sync",
    "TikTok editor",
    "JJ edit",
    "viral video",
    "auto cut",
    "velocity edit",
  ],
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://autojj.app",
    siteName: "AutoJJ",
    title: "AutoJJ — AI Viral Video Generator",
    description:
      "Create viral short videos with AI-powered beat synchronization",
    images: [{ url: "/og-image.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "AutoJJ — AI Viral Video Generator",
    description:
      "Create viral short videos with AI-powered beat synchronization",
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0a0f",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable} dark`}
      suppressHydrationWarning
    >
      <body className="min-h-screen bg-[#0a0a0f] antialiased">
        <Providers>
          {children}
          <Toaster
            theme="dark"
            position="bottom-right"
            toastOptions={{
              style: {
                background: "hsl(222 15% 8%)",
                border: "1px solid hsl(222 20% 14%)",
                color: "hsl(0 0% 95%)",
              },
            }}
          />
        </Providers>
      </body>
    </html>
  );
}
