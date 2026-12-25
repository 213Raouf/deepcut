import type { Metadata } from "next";
import { RoomClient } from "@/components/RoomClient";

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Salon ${(await params).code.toUpperCase().slice(0, 6)}`, robots: { index: false } };
}

export default async function Page({ params }: Props) {
  return <RoomClient code={(await params).code.toUpperCase()} />;
}
