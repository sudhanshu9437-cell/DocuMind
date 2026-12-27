"use client";

import type { SentShare } from "@documind/shared";
import { FileText, UserRound, UsersRound } from "lucide-react";
import Link from "next/link";
import { Tabs } from "radix-ui";
import { useEffect, useRef, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { documentGrid } from "./document-card";
import { ErrorText } from "./form";
import { Loading } from "./loading";
import { FindPeople } from "./people";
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

  // Something arrived or was opened elsewhere while this page is open.
  const { newDocuments } = useMe().notices;
  const known = useRef(newDocuments);
  useEffect(() => {
    if (known.current === newDocuments) return;
    known.current = newDocuments;
    void reload();
  }, [newDocuments, reload]);

  return (
    <>
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Shared</h1>
        <Button asChild variant="outline">
          <Link href="/friends?from=shared">
            <UsersRound aria-hidden className="text-primary size-5" /> My friends
          </Link>
        </Button>
      </header>
      <FindPeople>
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
                <Empty>
                  Nothing yet. Documents that others share with you appear here. Search above to
                  find the people you know.
                </Empty>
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
                      isNew={!d.seen}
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
      </FindPeople>
    </>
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
  <p className="surface text-muted-foreground mt-4 p-5 text-lg">{children}</p>
);

function Card(props: {
  href: string;
  title: string;
  thumbnailUrl: string | null;
  person: string;
  date: string;
  isNew?: boolean;
}) {
  return (
    <Link
      href={props.href}
      className={cn(
        "surface lift focus-visible:ring-ring relative flex h-full gap-4 p-3 outline-none focus-visible:ring-3",
        props.isNew && "border-marigold",
      )}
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
        <span className="text-muted-foreground flex items-center gap-2 text-sm">
          {props.isNew && (
            <span className="bg-marigold rounded-full px-2 font-semibold text-[oklch(0.25_0.035_168)]">
              New
            </span>
          )}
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
