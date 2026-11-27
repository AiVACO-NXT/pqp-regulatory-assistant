import type { Metadata } from "next";
import { IBM_Plex_Mono, Montserrat, Roboto } from "next/font/google";
import { Suspense } from "react";

import { Sidebar, SidebarFallback } from "@/components/sidebar";
import "./globals.css";
import "./workspace-theme.css";

const roboto = Roboto({ variable: "--font-roboto", subsets: ["latin"] });
const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"] });
const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: "GxP Knowledge Assistant",
  description: "Answers to GxP questions from approved documents, checked before anyone sees them",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-workspace-theme="pqp-workspace" className={`${roboto.variable} ${montserrat.variable} ${plexMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <div className="flex min-h-screen flex-col lg:flex-row">
          <Suspense fallback={<SidebarFallback />}>
            <Sidebar />
          </Suspense>
          <div className="flex min-w-0 flex-1 flex-col">
            <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted print:hidden">
                <span className="rounded-md bg-accent-soft px-2 py-0.5 font-semibold text-strong">PQP workflow demo</span>
                <span>Sample client data and synthetic templates.</span>
              </div>
              {children}
            </main>
          </div>
        </div>
      </body>
    </html>
  );
}
