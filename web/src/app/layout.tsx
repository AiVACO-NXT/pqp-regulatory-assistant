import type { Metadata } from "next";
import { IBM_Plex_Mono, Montserrat, Roboto } from "next/font/google";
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
      <body className="min-h-full">{children}</body>
    </html>
  );
}
