import type { Metadata } from "next";
import { Suspense } from "react";

import { ClientSidebar } from "@/components/client-shell";
import { SidebarFallback } from "@/components/sidebar";

// The client area: what a client's contacts see of their work with PQP. Its own navigation, nothing of PQP's
// workspace, and only their own client.
export const metadata: Metadata = { title: "PQP client area", robots: { index: false, follow: false } };

export default function ClientLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas lg:flex-row">
      <Suspense fallback={<SidebarFallback />}>
        <ClientSidebar />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
