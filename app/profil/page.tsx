import type { Metadata } from "next";
import { ProfileFlow } from "@/components/ProfileFlow";

export const metadata: Metadata = { title: "Ton profil musical" };
export default function Page() {
  return <ProfileFlow />;
}
