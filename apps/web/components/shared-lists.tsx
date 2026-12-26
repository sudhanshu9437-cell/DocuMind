"use client";

import type { SentShare } from "@documind/shared";
import { Copy, FileText, UserRound } from "lucide-react";
import Link from "next/link";
import { Tabs } from "radix-ui";
import { useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { useMe } from "./app-shell";
import { documentGrid } from "./document-card";
import { ErrorText } from "./form";
import { Loading } from "./loading";
import { recipientName } from "./share-dialog";
import { senderName } from "./shared-view";
import { Button } from "./ui/button";

/** Everything that was shared, in both directions. */
export function SharedLists() {
  const { data, error, reload } = useLoad(
    async () => {
      const [received, sent] = await Promise.all([api.sharedDocuments(), api.sentShares()]);
      return { received, sent };
    },
    undefined,
    "shared",
  );

  return (
    <>
      <h1 className="text-3xl font-semibold">Shared documents</h1>
      <MyUsername />
      {!data ? (
        <Loading error={error} onRetry={() => void reload()} />
      ) : (
        <Tabs.Root defaultValue="received" className="mt-6">
          <Tabs.List
            aria-label="Shared documents"
            className="bg-muted grid max-w-md grid-cols-2 gap-1 rounded-xl p-1"
          >
            <Tab value="received">Received ({data.received.length})</Tab>
            <Tab value="sent">Sent ({data.sent.length})</Tab>
          </Tabs.List>
          <Tabs.Content value="received" className="outline-none">
            {data.received.length === 0 && (
              <Empty>Nothing yet. Give your username to someone who wants to share with you.</Empty>
            )}
            <ul className={documentGrid}>
              {data.received.map((d) => (
                <li key={d.id}>
                  <Card
                    href={`/shared/${d.id}`}
                    title={d.title}
                    thumbnailUrl={d.thumbnailUrl}
                    person={`From ${senderName(d)}`}
                    date={d.sharedAt}
                  />
                </li>
              ))}
            </ul>
          </Tabs.Content>
          <Tabs.Content value="sent" className="outline-none">
            {data.sent.length === 0 && (
              <Empty>Nothing yet. Open one of your documents and choose “Share”.</Empty>
            )}
            <ul className={documentGrid}>
              {data.sent.map((share) => (
                <Sent key={share.id} share={share} onStopped={reload} />
              ))}
            </ul>
          </Tabs.Content>
        </Tabs.Root>
      )}
    </>
  );
}

function MyUsername() {
  const { me } = useMe();
  const [note, setNote] = useState<string>();
  async function copy() {
    try {
      await navigator.clipboard.writeText(`@${me.username}`);
      setNote("Copied.");
    } catch {
      setNote("Could not copy. Select the text instead.");
    }
  }
  return (
    <section className="surface mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:p-5">
      <div className="min-w-0 flex-1">
        <h2 className="text-muted-foreground">Your username</h2>
        <p className="text-xl font-semibold break-all">@{me.username}</p>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={copy}>
          <Copy aria-hidden className="size-5" /> Copy
        </Button>
        <Button asChild variant="ghost">
          <Link href="/profile">Change</Link>
        </Button>
      </div>
      {note && (
        <p role="status" className="w-full">
          {note}
        </p>
      )}
    </section>
  );
}

const Tab = ({ value, children }: { value: string; children: ReactNode }) => (
  <Tabs.Trigger
    value={value}
    className="data-[state=active]:bg-card focus-visible:ring-ring text-muted-foreground data-[state=active]:text-primary min-h-11 rounded-lg font-medium transition-colors outline-none focus-visible:ring-3 data-[state=active]:shadow-sm"
  >
    {children}
  </Tabs.Trigger>
);

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="text-muted-foreground mt-6 text-lg">{children}</p>
);

function Card(props: {
  href: string;
  title: string;
  thumbnailUrl: string | null;
  person: string;
  date: string;
}) {
  return (
    <Link
      href={props.href}
      className="surface lift focus-visible:ring-ring flex h-full gap-4 p-3 outline-none focus-visible:ring-3"
    >
      <span className="bg-muted grid h-24 w-18 shrink-0 place-items-center overflow-hidden rounded-lg border">
        {props.thumbnailUrl ? (
          <img
            decoding="async"
            src={props.thumbnailUrl}
            alt=""
            className="size-full object-cover object-top"
          />
        ) : (
          <FileText aria-hidden className="text-muted-foreground size-7" />
        )}
      </span>
      <span className="min-w-0 self-center">
        <span className="line-clamp-2 text-lg leading-snug font-semibold break-words">
          {props.title}
        </span>
        <span className="flex items-center gap-1.5">
          <UserRound aria-hidden className="text-primary size-4 shrink-0" />
          <span className="truncate">{props.person}</span>
        </span>
        <span className="text-muted-foreground block text-sm">
          {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(props.date))}
        </span>
      </span>
    </Link>
  );
}

function Sent({ share, onStopped }: { share: SentShare; onStopped: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const person = recipientName(share.to);
  return (
    <li className="flex flex-col">
      <div className="flex-1">
        <Card
          href={`/documents/${share.documentId}`}
          title={share.title}
          thumbnailUrl={share.thumbnailUrl}
          person={`To ${person}`}
          date={share.createdAt}
        />
      </div>
      <Button
        variant="ghost"
        className="mt-1 self-start"
        disabled={busy}
        aria-label={`Stop sharing ${share.title} with ${person}`}
        onClick={() =>
          run(async () => {
            await api.stopSharing(share.documentId, share.id);
            await onStopped();
          })
        }
      >
        {busy ? "Stopping…" : "Stop sharing"}
      </Button>
      <ErrorText>{error}</ErrorText>
    </li>
  );
}
