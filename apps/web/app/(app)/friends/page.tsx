import type { Metadata } from "next";
import { Friends } from "@/components/friends";

export const metadata: Metadata = { title: "Friends" };

export default async function FriendsPage(props: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await props.searchParams;
  return <Friends fromShared={from === "shared"} />;
}
