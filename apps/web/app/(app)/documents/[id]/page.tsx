import type { Metadata } from "next";
import { DocumentView } from "@/components/document-view";

export const metadata: Metadata = { title: "Document" };

export default async function DocumentPage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string; from?: string }>;
}) {
  const { id } = await props.params;
  const { page, from } = await props.searchParams;
  return (
    <DocumentView key={id} id={id} page={Number(page) || undefined} fromChat={from === "ask"} />
  );
}
