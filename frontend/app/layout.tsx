import type { Metadata, Viewport } from "next";
import { Inter, Outfit, Noto_Sans_Telugu, Noto_Sans_Devanagari } from "next/font/google";
import "@/app/globals.css";
import dynamic from "next/dynamic";
import { Providers } from "@/components/providers/index";
import BackToTop from "@/components/ui/BackToTop";
import SkipToContent from "@/components/ui/SkipToContent";
import { JsonLd } from "@/components/seo/JsonLd";
import { GoogleAnalytics } from "@/components/seo/GoogleAnalytics";
import { churchSchema, websiteSchema, churchFaqSchema } from "@/lib/schema";
import { SITE_URL } from "@/lib/seo";

import DeferredClientWidgets from "@/components/providers/DeferredClientWidgets";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
  preload: true,
  adjustFontFallback: false,
  fallback: ["Segoe UI", "-apple-system", "BlinkMacSystemFont", "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
});
const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
  display: "swap",
  preload: true,
  weight: ["400", "700", "900"],
  adjustFontFallback: false,
  fallback: ["Segoe UI", "-apple-system", "BlinkMacSystemFont", "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
});
const notoTelugu = Noto_Sans_Telugu({
  subsets: ["telugu"],
  variable: "--font-noto-telugu",
  display: "swap",
  preload: false,
  weight: ["400", "700"],
  adjustFontFallback: false,
  fallback: ["Gautami", "Vani", "Segoe UI", "sans-serif"],
});
const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-noto-devanagari",
  display: "swap",
  preload: false,
  weight: ["400", "700"],
  adjustFontFallback: false,
  fallback: ["Nirmala UI", "Mangal", "Segoe UI", "sans-serif"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
    { media: "(prefers-color-scheme: dark)", color: "#05050A" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Kingdom of Christ Ministries | KCM Church",
    template: "%s | KCM Church",
  },
  description:
    "Kingdom of Christ Ministries — a Christ-centred church community in Jeedimetla & Bahadurpally, Hyderabad. Join us for worship, sermons, prayer, ministries, events and community outreach.",
  keywords: [
    "Kingdom of Christ Ministries",
    "KCM church",
    "KCM Church Hyderabad",
    "KCM Ministries",
    "KCM Church Shapur Nagar",
    "KCM Church Subhash Nagar",
    "KCM Church Bahadurpally",
    "Kingdom of Christ Ministries Church",
    "church Hyderabad",
    "church Jeedimetla",
    "Bishop Kurra Kristhu Raju",
    "Sunday service Hyderabad",
    "Christian community Hyderabad",
    "Telugu church Hyderabad",
    "Christian church Jeedimetla",
  ],
  authors: [{ name: "Kingdom of Christ Ministries", url: SITE_URL }],
  creator: "Kingdom of Christ Ministries",
  publisher: "Kingdom of Christ Ministries",
  manifest: "/manifest.json",
  icons: {
    icon: [{ url: "/logo.png", type: "image/png" }],
    apple: [{ url: "/logo.png", type: "image/png" }],
    shortcut: "/logo.png",
  },
  applicationName: "Kingdom of Christ Ministries",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Kingdom of Christ Ministries",
  },
  other: {
    "mobile-web-app-capable": "yes",
    "site_name": "Kingdom of Christ Ministries",
  },
  alternates: {
    canonical: SITE_URL,
  },
  openGraph: {
    title: "Kingdom of Christ Ministries | KCM Church",
    description:
      "Kingdom of Christ Ministries — a Christ-centred church in Jeedimetla & Bahadurpally, Hyderabad. Worship, sermons, prayer, ministries and community outreach.",
    url: SITE_URL,
    siteName: "Kingdom of Christ Ministries",
    type: "website",
    locale: "en_IN",
    images: [
      {
        url: `${SITE_URL}/logo.png`,
        width: 512,
        height: 512,
        alt: "Kingdom of Christ Ministries",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Kingdom of Christ Ministries | KCM Church",
    description:
      "A Christ-centred church in Jeedimetla & Bahadurpally, Hyderabad. Join us for worship, sermons, prayer and community.",
    images: [`${SITE_URL}/logo.png`],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
      "max-video-preview": -1,
    },
  },
  verification: {
    google:
      process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ||
      "CrXIpIzuGUYxLQOuD16DJnLmUMafzisYdXY4LGzPHMw",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className={`overflow-x-clip ${inter.variable} ${outfit.variable} ${notoTelugu.variable} ${notoDevanagari.variable}`}>
      <head>
        {/* Standard PWA mobile capability meta tag (supersedes deprecated apple-mobile-web-app-capable in modern Chromium) */}
        <meta name="mobile-web-app-capable" content="yes" />

        {/* Explicit color-scheme declaration to prevent Samsung Internet forced auto-dark mode inversion */}
        <meta name="color-scheme" content="light dark" />

        {/* Google Site Name & Branding signals: ensure crawlers recognize Kingdom of Christ Ministries instead of hosting platform */}
        <meta name="site_name" content="Kingdom of Christ Ministries" />
        <meta property="og:site_name" content="Kingdom of Christ Ministries" />
        <meta name="application-name" content="Kingdom of Christ Ministries" />
        <meta name="apple-mobile-web-app-title" content="Kingdom of Christ Ministries" />

        {/* Global Schema.org structured data — Church + WebSite + FAQ (for Google AI Overviews) */}
        {/* Google Search Central: Standalone WebSite Schema for Site Name Definition */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(websiteSchema()).replace(/</g, "\\u003c"),
          }}
        />
        {/* Global Schema.org structured data — Church + FAQ */}
        <JsonLd data={[churchSchema(), churchFaqSchema()]} />

        {/* Network performance optimizations: preconnect to high-priority origins */}
        <link rel="preconnect" href="https://www.googletagmanager.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://images.unsplash.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://firebasestorage.googleapis.com" crossOrigin="anonymous" />

        {/* DNS prefetching as a fallback for secondary domains */}
        <link rel="dns-prefetch" href="https://www.googletagmanager.com" />
        <link rel="dns-prefetch" href="https://images.unsplash.com" />
        <link rel="dns-prefetch" href="https://firebasestorage.googleapis.com" />
        <link rel="dns-prefetch" href="https://apis.google.com" />
        <link rel="dns-prefetch" href="https://checkout.razorpay.com" />
      </head>
      <body suppressHydrationWarning className={`${inter.variable} ${outfit.variable} ${notoTelugu.variable} ${notoDevanagari.variable} font-sans relative min-h-screen bg-background overflow-x-clip selection:bg-primary/30 selection:text-primary`}>
        {/* Google Analytics 4 */}
        <GoogleAnalytics />

        {/* Dynamic Premium Ambient Mesh Background (GPU hardware-accelerated, zero scrolling paint overhead) */}
        <div className="premium-glow-bg" />
        <div className="fixed inset-0 z-[-2] bg-white/70 dark:bg-[#05050A]/85 pointer-events-none" />

        <Providers>
          <SkipToContent />
          <div id="main-content" tabIndex={-1} className="outline-none">
            {children}
          </div>
          <DeferredClientWidgets />
        </Providers>
      </body>
    </html>
  );
}

