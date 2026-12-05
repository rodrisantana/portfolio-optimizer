import type { Metadata } from "next";
import { Goals } from "@/components/Goals";

export const metadata: Metadata = { title: "Objetivos" };

export default function Page() {
  return <Goals />;
}
