"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";

export default function TripIndex() {
  const { tripId } = useParams<{ tripId: string }>();
  const router = useRouter();
  useEffect(() => {
    router.replace(`/trip/${tripId}/route`);
  }, [router, tripId]);
  return null;
}
