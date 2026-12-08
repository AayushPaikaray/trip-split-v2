"use client";

import { WifiOff } from "lucide-react";

export default function OfflinePage() {
  return (
    <main className="brand-gradient flex flex-1 items-center justify-center p-6 text-white">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-white/15">
          <WifiOff className="size-8" />
        </span>
        <h1 className="font-heading text-2xl font-bold">You&apos;re offline</h1>
        <p className="text-white/85">
          Your trip is safe. Reconnect to see the latest route, expenses and balances.
        </p>
        <button
          className="h-11 rounded-lg bg-white px-5 font-semibold text-[#1e1b6b]"
          onClick={() => window.location.reload()}
        >
          Try again
        </button>
      </div>
    </main>
  );
}
