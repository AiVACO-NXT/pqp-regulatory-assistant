"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { TopBar } from "@/components/pending";

// Feedback for every move between pages, tabs, filters and pages of a list: the moment a link is clicked, a
// bar runs along the top of the window and the page content softens, until the new page is on screen. Links
// that only download a file or open a mail window are left out, as they never change the page.

const FILE_LINK = /\/(file|workbook|training|csv|template|example|client-view)(\?.*)?$|^\/training\/[^/]+$|^\/library\/references\//;
const GIVE_UP_MS = 12000;

export function NavigationProgress() {
  const here = `${usePathname()}?${useSearchParams().toString()}`;
  const [started, setStarted] = useState<{ from: string; at: number } | null>(null);

  useEffect(() => {
    function click(e: MouseEvent) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.hasAttribute("data-no-progress")) return;
      let url: URL;
      try { url = new URL(a.href, location.href); } catch { return; }
      if (url.origin !== location.origin || FILE_LINK.test(url.pathname + url.search)) return;
      const next = `${url.pathname}?${url.searchParams.toString()}`;
      const now = `${location.pathname}?${new URLSearchParams(location.search).toString()}`;
      if (next === now) return;                         // the same page, or only a #section on it
      setStarted({ from: now, at: Date.now() });
    }
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, []);

  // pending until the address changes (the new page is showing), or after a while in case it never does
  const pending = started !== null && started.from === here;
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => setStarted(null), GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [pending]);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-navigating", pending);
    return () => document.documentElement.removeAttribute("data-navigating");
  }, [pending]);

  return pending ? <TopBar /> : null;
}
