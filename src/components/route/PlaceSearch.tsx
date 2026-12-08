"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin } from "lucide-react";
import { inputClass } from "@/components/common";
import { cn } from "@/lib/utils";

export interface PlaceValue {
  name: string;
  lat: number | null;
  lng: number | null;
}

interface Suggestion {
  name: string;
  label: string;
  lat: number;
  lng: number;
}

/** Text field with place autocomplete. Free text is always accepted. */
export function PlaceSearch({
  value,
  onChange,
  placeholder,
  autoFocus,
  id,
}: {
  value: PlaceValue;
  onChange: (v: PlaceValue) => void;
  placeholder?: string;
  autoFocus?: boolean;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<Suggestion[]>([]);
  const typed = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = value.name.trim();
    if (!typed.current || q.length < 3) {
      setItems([]);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`, {
          signal: ctrl.signal,
        });
        const json = (await res.json()) as { places?: Suggestion[] };
        setItems(json.places ?? []);
      } catch {
        if (!ctrl.signal.aborted) setItems([]);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [value.name]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const located = value.lat != null && value.lng != null;

  return (
    <div className="relative" ref={boxRef}>
      <input
        id={id}
        className={cn(inputClass, "pr-9")}
        value={value.name}
        placeholder={placeholder ?? "Search a city or place"}
        autoFocus={autoFocus}
        autoComplete="off"
        maxLength={80}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          typed.current = true;
          setOpen(true);
          onChange({ name: e.target.value, lat: null, lng: null });
        }}
      />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground">
        {loading ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <MapPin className={cn("size-4", located && "text-success")} />
        )}
      </span>
      {open && value.name.trim().length >= 3 && (items.length > 0 || !loading) && !located && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border bg-popover p-1 shadow-lg">
          {items.map((p, i) => (
            <li key={`${p.name}-${i}`}>
              <button
                type="button"
                className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted"
                onClick={() => {
                  typed.current = false;
                  onChange({ name: p.name, lat: p.lat, lng: p.lng });
                  setOpen(false);
                }}
              >
                <MapPin className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>
                  <span className="font-medium">{p.name}</span>
                  {p.label && (
                    <span className="block text-xs text-muted-foreground">{p.label}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              className="w-full rounded-lg px-2.5 py-2 text-left text-sm text-muted-foreground hover:bg-muted"
              onClick={() => setOpen(false)}
            >
              Use “{value.name.trim()}” as typed (no map pin)
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
