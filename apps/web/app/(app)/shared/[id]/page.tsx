import type { Metadata } from "next";
import { SharedView } from "@/components/shared-view";

export const metadata: Metadata = { title: "Shared document" };

export default async function SharedPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  return <SharedView key={id} id={id} />;
}
