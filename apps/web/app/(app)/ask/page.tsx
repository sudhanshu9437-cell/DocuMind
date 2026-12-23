import type { Metadata } from "next";
import { Ask } from "@/components/ask";

export const metadata: Metadata = { title: "Ask" };

export default async function AskPage(props: {
  searchParams: Promise<{ q?: string; thread?: string; document?: string }>;
}) {
  const { q, thread, document } = await props.searchParams;
  return <Ask question={q} threadId={thread} documentId={document} />;
}
