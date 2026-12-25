import type { Metadata } from "next";
import { SharedLists } from "@/components/shared-lists";

export const metadata: Metadata = { title: "Shared" };

export default function SharedPage() {
  return <SharedLists />;
}
