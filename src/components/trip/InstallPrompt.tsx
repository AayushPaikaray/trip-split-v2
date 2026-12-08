"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

/** "Install app" button; on iOS Safari shows the manual hint instead. */
export function InstallPrompt({ className }: { className?: string }) {
  const [, force] = useState(0);
  const [ios, setIos] = useState(false);
  const [standalone, setStandalone] = useState(true);

  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    const ua = navigator.userAgent;
    setIos(/iphone|ipad|ipod/i.test(ua) && !/crios|fxios/i.test(ua));
    setStandalone(
      window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true,
    );
    return () => {
      listeners.delete(l);
    };
  }, []);

  if (standalone) return null;
  if (deferred) {
    return (
      <Button
        variant="outline"
        className={className}
        onClick={async () => {
          const ev = deferred;
          if (!ev) return;
          await ev.prompt();
          await ev.userChoice;
          deferred = null;
          force((n) => n + 1);
        }}
      >
        <Download /> Install app
      </Button>
    );
  }
  if (ios) {
    return (
      <p className="text-xs text-muted-foreground">
        To install: tap Share, then “Add to Home Screen”.
      </p>
    );
  }
  return null;
}
