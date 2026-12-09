import { LogOut } from "lucide-react";
import { cookies } from "next/headers";
import Image from "next/image";

import { signOut } from "@/app/client-actions";
import { ClientNav } from "@/components/client-nav";
import { DesktopSidebar } from "@/components/desktop-sidebar";
import { Monogram } from "@/components/engagement-ui";
import { MobileMenu } from "@/components/mobile-menu";
import { PersonaSwitcher } from "@/components/persona-switcher";
import { getClientMe, settle } from "@/lib/api";
import { getClientIdentity } from "@/lib/client-identity";
import { getCurrentPersona } from "@/lib/persona";
import { SIDEBAR_PREFERENCE } from "@/lib/sidebar-preference";
import pqpMark from "@/assets/pqp-mark.png";
import pqpWordmark from "@/assets/pqp-wordmark.png";

// PQP's brand with "Client area" beside it: on the navigation's colours, or on a light page.
export function ClientBrand({ onNav = false }: { onNav?: boolean }) {
  return (
    <div className="flex items-center">
      <span className={`inline-flex shrink-0 rounded-lg p-1 ${onNav ? "bg-card" : ""}`}>
        <Image src={pqpMark} alt="PQP Group" priority className="h-7 w-auto" />
      </span>
      <div className="workspace-brand-name flex w-max items-center gap-2">
        <span aria-hidden="true" className={`h-8 ${onNav ? "bg-nav-text" : "bg-ink"}`} style={{
          aspectRatio: `${pqpWordmark.width} / ${pqpWordmark.height}`,
          maskImage: `url(${pqpWordmark.src})`, maskSize: "contain", maskRepeat: "no-repeat",
          WebkitMaskImage: `url(${pqpWordmark.src})`, WebkitMaskSize: "contain", WebkitMaskRepeat: "no-repeat",
        }} />
        <span aria-hidden="true" className={`h-7 w-px ${onNav ? "bg-nav-line" : "bg-line"}`} />
        <p className={`text-xs font-semibold leading-4 ${onNav ? "text-nav-text" : "text-strong"}`}>Client<br />area</p>
      </div>
    </div>
  );
}

// The client area's navigation: the client, its engagements and reports, and who is signed in. A contact signed in
// from their link can sign out; in the demo, the person switcher stands in for signing in, as in PQP's workspace.
export async function ClientSidebar() {
  const [identity, jar] = await Promise.all([getClientIdentity(), cookies()]);
  const collapsed = jar.get(SIDEBAR_PREFERENCE)?.value === "collapsed";
  const me = identity ? await settle(getClientMe(identity.who)) : null;
  const brand = <ClientBrand onNav />;
  if (!identity || !me?.data) {
    const message = (
      <p className="rounded-lg bg-nav-2 p-3 text-sm text-nav-text">
        {identity ? "Your session has ended. Open the sign-in link PQP sent you." : "Sign in from the link PQP sent you."}
      </p>
    );
    return (
      <aside className="workspace-navigation bg-nav text-nav-text print:hidden lg:sticky lg:top-0 lg:self-start">
        <div className="space-y-3 p-4 lg:hidden">{brand}{message}</div>
        <DesktopSidebar brand={brand} initialCollapsed={collapsed}>{message}</DesktopSidebar>
      </aside>
    );
  }
  const data = me.data;
  let account: React.ReactNode;
  if (identity.via === "switcher") {
    const personas = await settle(getCurrentPersona());
    account = personas.data
      ? <PersonaSwitcher key={personas.data.current.id} current={personas.data.current} personas={personas.data.all} />
      : null;
  } else {
    account = (
      <form action={signOut} className="flex items-center gap-2.5 px-1.5 py-1.5">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-tint text-xs font-semibold text-ink">
          {data.contact.name.split(/\s+/).slice(0, 2).map((n) => n[0]).join("").toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 group-data-[collapsed=true]/sidebar:hidden">
          <span className="block truncate text-sm font-semibold">{data.contact.name}</span>
          <span className="block truncate text-xs text-nav-muted">{data.contact.job_title ?? data.client_name}</span>
        </span>
        <button type="submit" title="Sign out" className="grid size-8 place-items-center rounded-lg text-nav-muted hover:bg-nav-hover hover:text-nav-text">
          <LogOut aria-hidden="true" className="size-4" /><span className="sr-only">Sign out</span>
        </button>
      </form>
    );
  }
  const organisation = (
    <div className="flex items-center gap-3 rounded-xl bg-nav-2 px-3 py-3">
      <Monogram name={data.client_name} size={36} />
      <div className="min-w-0 leading-tight">
        <p className="truncate text-sm font-semibold text-nav-text">{data.client_name}</p>
        <p className="text-xs text-nav-muted">Your work with PQP</p>
      </div>
    </div>
  );
  return (
    <aside className="workspace-navigation bg-nav text-nav-text print:hidden lg:sticky lg:top-0 lg:self-start">
      <MobileMenu key={data.contact.id} brand={brand} who={`${data.contact.name} · ${data.client_name}`}>
        {organisation}
        <ClientNav me={data} />
        <div className="border-t border-nav-line pt-3">{account}</div>
      </MobileMenu>
      <DesktopSidebar brand={brand} initialCollapsed={collapsed} footer={account}>
        <div className="flex min-h-full flex-col gap-5">
          <div className="group-data-[collapsed=true]/sidebar:hidden">{organisation}</div>
          <ClientNav me={data} />
          {identity.via === "switcher" && (
            <p className="mt-auto border-t border-nav-line pt-3 text-xs text-nav-muted">Demo · fictional clients and data</p>
          )}
        </div>
      </DesktopSidebar>
    </aside>
  );
}
