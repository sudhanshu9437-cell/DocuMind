import type { Metadata } from "next";
import { Folders } from "@/components/folders";

export const metadata: Metadata = { title: "Folders" };

export default function FoldersPage() {
  return <Folders />;
}
