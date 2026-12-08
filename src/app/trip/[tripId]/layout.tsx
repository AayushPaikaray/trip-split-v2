import { TripShell } from "@/components/trip/TripShell";

export default function TripLayout({ children }: { children: React.ReactNode }) {
  return <TripShell>{children}</TripShell>;
}
