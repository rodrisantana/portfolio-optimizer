import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ChatWidget } from "@/components/Chat";
import { Footer, Nav } from "@/components/Nav";
import { LangProvider } from "@/lib/i18n";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Portfolio Optimizer", template: "%s · Portfolio Optimizer" },
  description:
    "Diseña una cartera de fondos indexados y ETFs según tu perfil y planifica tus objetivos: casa, coche, jubilación y colchón de emergencia.",
  icons: { icon: "/logo.svg", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#141519" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <LangProvider>
          <Nav />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4">{children}</main>
          <Footer />
          <ChatWidget />
        </LangProvider>
      </body>
    </html>
  );
}
