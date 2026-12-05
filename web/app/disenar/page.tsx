import type { Metadata } from "next";
import { Wizard } from "@/components/Wizard";

export const metadata: Metadata = { title: "Diseña tu cartera" };

export default function Page() {
  return <Wizard />;
}
