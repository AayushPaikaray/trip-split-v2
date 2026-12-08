"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { driver, type DriveStep } from "driver.js";
import "driver.js/dist/driver.css";
import { useTrip } from "./TripProvider";

const EVENT = "tripsplit:tour";

/** Starts (or restarts) the guided tour for a trip. */
export function startTour(tripId: string) {
  try {
    sessionStorage.setItem(`tour-step:${tripId}`, "0");
  } catch {}
  window.dispatchEvent(new CustomEvent(EVENT));
}

interface TourStep {
  tab: string;
  selector: string;
  title: string;
  body: string;
}

const STEPS: TourStep[] = [
  {
    tab: "route",
    selector: '[data-tour="timeline"]',
    title: "One route, shared by everyone",
    body: "Every stop of the trip in order. Tap a stop to edit dates and notes, or drag the handle to reorder. Everyone sees changes live.",
  },
  {
    tab: "route",
    selector: '[data-tour="leg-chip"]',
    title: "A travel mode for every leg",
    body: "Tap the chip between two stops to switch between car, bus, train, flight, bike or walking. Distance and time update with it.",
  },
  {
    tab: "route",
    selector: '[data-tour="insert-stop"]',
    title: "Add a stop anywhere",
    body: "The “+” inserts a new stop between two existing ones, even in the middle of the trip.",
  },
  {
    tab: "expenses",
    selector: '[data-tour="add-expense"], aside button',
    title: "Add an expense in a few taps",
    body: "Amount, title, save. Or type a sentence like “Riya paid 2400 for dinner” and Magic add fills the form for you.",
  },
  {
    tab: "balances",
    selector: '[data-tour="balances"]',
    title: "Live balances",
    body: "Who is owed and who owes, at any point in the trip. Someone who joined late isn't charged for earlier expenses.",
  },
  {
    tab: "members",
    selector: '[data-tour="late-joiner"], [data-tour="members"]',
    title: "People can join or leave mid-trip",
    body: "The app records when each person joined. The admin can adjust the days someone was on the trip, or mark them as left.",
  },
  {
    tab: "members",
    selector: '[data-tour="close-trip"], [data-tour="trip-settings"], [data-tour="members"]',
    title: "Close the trip to settle",
    body: "The admin closes the trip to lock it and produce the final summary with the smallest set of payments.",
  },
  {
    tab: "summary",
    selector: '[data-tour="summary"]',
    title: "Summary and Trip Wrapped",
    body: "Totals, charts by category and day, paid versus actual share, the payment plan, and a shareable recap.",
  },
];

function waitFor(selector: string, ms = 2500): Promise<Element | null> {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      const el = [...document.querySelectorAll(selector)].find(
        (e) => (e as HTMLElement).offsetParent !== null,
      );
      if (el) return resolve(el);
      if (Date.now() - started > ms) return resolve(null);
      setTimeout(tick, 100);
    };
    tick();
  });
}

/**
 * Guided tour across the trip tabs. Progress is kept in sessionStorage so the
 * tour continues after each tab navigation.
 */
export function DemoTour() {
  const t = useTrip();
  const router = useRouter();
  const pathname = usePathname();
  const tripId = t.tripId;
  const isDemo = t.trip.is_demo;

  useEffect(() => {
    const stepKey = `tour-step:${tripId}`;
    const seenKey = `tour-seen:${tripId}`;
    let cancelled = false;
    let active: ReturnType<typeof driver> | null = null;

    async function run() {
      let raw: string | null = null;
      try {
        raw = sessionStorage.getItem(stepKey);
        if (raw === null && isDemo && !localStorage.getItem(seenKey)) {
          raw = "0";
          sessionStorage.setItem(stepKey, raw);
        }
        if (raw !== null) localStorage.setItem(seenKey, "1");
      } catch {
        return;
      }
      if (raw === null) return;
      let index = Number(raw);
      if (!Number.isInteger(index) || index < 0 || index >= STEPS.length) {
        sessionStorage.removeItem(stepKey);
        return;
      }
      const step = STEPS[index];
      if (!pathname.endsWith(`/${step.tab}`)) {
        router.push(`/trip/${tripId}/${step.tab}`);
        return; // the effect re-runs on the new path
      }

      // Show every consecutive step that lives on this tab.
      const here: { step: TourStep; el: Element }[] = [];
      while (index < STEPS.length && STEPS[index].tab === step.tab) {
        const el = await waitFor(STEPS[index].selector);
        if (cancelled) return;
        if (el) here.push({ step: STEPS[index], el });
        index++;
      }
      const nextIndex = index;
      const finish = () => {
        try {
          sessionStorage.removeItem(stepKey);
        } catch {}
      };
      if (here.length === 0) {
        if (nextIndex >= STEPS.length) return finish();
        sessionStorage.setItem(stepKey, String(nextIndex));
        router.push(`/trip/${tripId}/${STEPS[nextIndex].tab}`);
        return;
      }

      let advanced = false;
      const d = driver({
        showProgress: false,
        allowClose: true,
        overlayOpacity: 0.55,
        stagePadding: 6,
        stageRadius: 14,
        nextBtnText: "Next",
        prevBtnText: "Back",
        doneBtnText: nextIndex >= STEPS.length ? "Done" : "Next",
        steps: here.map(
          ({ step: s, el }, n): DriveStep => ({
            element: el,
            popover: {
              title: s.title,
              description: `${s.body}<div style="margin-top:8px;font-size:11px;opacity:.65">Step ${nextIndex - here.length + n + 1} of ${STEPS.length}</div>`,
              onNextClick: () => {
                if (n < here.length - 1) return d.moveNext();
                advanced = true;
                d.destroy();
                if (nextIndex >= STEPS.length) return finish();
                sessionStorage.setItem(stepKey, String(nextIndex));
                router.push(`/trip/${tripId}/${STEPS[nextIndex].tab}`);
              },
            },
          }),
        ),
        onDestroyed: () => {
          if (!advanced && !cancelled) finish(); // closed by the user
        },
      });
      active = d;
      d.drive();
    }

    run();
    const onStart = () => run();
    window.addEventListener(EVENT, onStart);
    return () => {
      cancelled = true;
      window.removeEventListener(EVENT, onStart);
      active?.destroy();
    };
  }, [pathname, router, tripId, isDemo]);

  return null;
}
