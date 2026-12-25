import type { Metadata } from "next";
import { QuickMatch } from "@/components/QuickMatch";

export const metadata: Metadata = { title: "Partie rapide" };
export default function Page() {
  return <QuickMatch />;
}
