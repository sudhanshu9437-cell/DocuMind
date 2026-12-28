"use client";

import { DOCUMENT_TYPES, type Document, type Person, type Recipient } from "@documind/shared";
import { FileText, Info, Mail, Send } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { Avatar } from "./avatar";
import { ErrorText } from "./form";
import { Loading } from "./loading";
import { PersonRow } from "./people";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { WhatsAppButton } from "./whatsapp-button";

export const recipientName = ({ username, email }: Recipient) =>
  username ? `@${username}` : (email ?? "");

/** Lets the owner send a document with WhatsApp, or choose who can see it in the app. */
export function ShareDialog(props: {
  document: Document;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { document } = props;
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90dvh] gap-5 overflow-y-auto rounded-2xl p-5 text-base sm:max-w-md sm:p-6">
        <DialogHeader className="pr-10">
          <DialogTitle className="text-2xl font-semibold">Share this document</DialogTitle>
          <DialogDescription className="sr-only">
            Send the file on WhatsApp, or let someone open it in the app.
          </DialogDescription>
        </DialogHeader>
        <DocumentSummary document={document} />
        <WhatsAppButton document={document} />
        <People documentId={document.id} />
        <p className="text-muted-foreground flex gap-2 border-t pt-4 text-sm">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            The original file can show full ID numbers. Nobody can change yours, but copies they
            save or get on WhatsApp stay with them.
          </span>
        </p>
      </DialogContent>
    </Dialog>
  );
}

/** Shows what is about to be shared, so the wrong paper is noticed in time. */
function DocumentSummary({ document }: { document: Document }) {
  return (
    <div className="bg-muted flex min-w-0 items-center gap-3 rounded-xl p-3">
      <span className="bg-card relative grid h-14 w-11 shrink-0 place-items-center overflow-hidden rounded-md border">
        <FileText aria-hidden className="text-muted-foreground size-5" />
        {document.thumbnailUrl && (
          <img
            src={document.thumbnailUrl}
            alt=""
            className="absolute inset-0 size-full object-cover object-top"
            // The link expires after some minutes. Then the icon below shows.
            onError={(e) => (e.currentTarget.hidden = true)}
          />
        )}
      </span>
      <span className="min-w-0">
        <span className="line-clamp-2 font-medium break-words">{document.title}</span>
        <span className="text-muted-foreground block text-sm">
          {DOCUMENT_TYPES[document.docType ?? "other"].label}
        </span>
      </span>
    </div>
  );
}

function People({ documentId }: { documentId: string }) {
  const { data, error, reload } = useLoad(async () => {
    const [shares, friends] = await Promise.all([api.shares(documentId), api.friends()]);
    return { shares, friends };
  });
  const [to, setTo] = useState("");
  const [added, setAdded] = useState<string>();
  const { busy, error: actionError, run } = useAction();
  if (!data) return <Loading error={error} onRetry={() => void reload()} />;

  const { shares, friends } = data;
  const sharedWith = new Set(shares.map((s) => s.to.username));

  function share(recipient: string) {
    setAdded(undefined);
    void run(async () => {
      const share = await api.shareDocument(documentId, recipient);
      if (recipient === to) setTo("");
      setAdded(recipientName(share.to));
      await reload();
    });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    share(to);
  }

  return (
    <div className="min-w-0 space-y-5">
      <section aria-labelledby="share-in-app" className="space-y-3">
        <h3 id="share-in-app" className="text-lg font-semibold">
          Share in the app
        </h3>
        <form onSubmit={submit} className="space-y-2">
          <Label htmlFor="share-to" className="text-base">
            Username or email address
          </Label>
          <div className="flex gap-2">
            <Input
              id="share-to"
              required
              maxLength={254}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="@username"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
            <Button type="submit" disabled={busy}>
              Share
            </Button>
          </div>
        </form>
        <ErrorText>{actionError}</ErrorText>
        {added && (
          <p role="status" className="bg-secondary rounded-lg p-3 break-words">
            Shared with <strong>{added}</strong>. They find it under Shared → Received
            {added.startsWith("@") ? "." : " when they log in with this address."}
          </p>
        )}
        <Friends
          friends={friends.filter((f) => !sharedWith.has(f.username))}
          hasFriends={friends.length > 0}
          busy={busy}
          onShare={(friend) => share(friend.username)}
        />
      </section>
      {shares.length > 0 && (
        <section aria-labelledby="share-access">
          <h3 id="share-access" className="text-lg font-semibold">
            Who can see it ({shares.length})
          </h3>
          <ul className="mt-1 divide-y">
            {shares.map(({ id, to: recipient }) => {
              const name = recipientName(recipient);
              const friend = friends.find((f) => f.username === recipient.username);
              return (
                <li key={id} className="flex min-h-16 items-center gap-3 py-2">
                  {recipient.username ? (
                    <Avatar
                      me={friend ?? { name: "", username: recipient.username }}
                      className="bg-secondary text-secondary-foreground size-11"
                    />
                  ) : (
                    <span className="bg-secondary text-secondary-foreground grid size-11 shrink-0 place-items-center rounded-full">
                      <Mail aria-hidden className="size-5" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{friend?.name || name}</span>
                    {friend?.name && (
                      <span className="text-muted-foreground block truncate text-sm">{name}</span>
                    )}
                  </span>
                  <Button
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    disabled={busy}
                    aria-label={`Stop sharing with ${name}`}
                    onClick={() =>
                      run(async () => {
                        setAdded(undefined);
                        await api.stopSharing(documentId, id);
                        await reload();
                      })
                    }
                  >
                    Remove
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

/** The quick way: one tap for each friend who cannot see it yet. */
function Friends(props: {
  friends: Person[];
  hasFriends: boolean;
  busy: boolean;
  onShare: (friend: Person) => void;
}) {
  const [filter, setFilter] = useState("");
  if (!props.hasFriends) {
    return (
      <p className="text-muted-foreground text-sm">
        Add friends to share with one tap.{" "}
        <Link href="/friends" className="text-primary font-medium underline">
          Find friends
        </Link>
      </p>
    );
  }
  if (props.friends.length === 0) return null;
  const text = filter.trim().replace(/^@/, "").toLowerCase();
  const shown = props.friends.filter(
    (f) => f.name.toLowerCase().includes(text) || f.username.includes(text),
  );
  return (
    <div>
      <h4 className="font-medium">Your friends</h4>
      {(props.friends.length > 5 || filter) && (
        <Input
          aria-label="Search your friends"
          placeholder="Search your friends"
          autoComplete="off"
          className="mt-2"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      <ul className="quiet-scroll mt-1 max-h-56 divide-y">
        {shown.map((friend) => (
          <PersonRow key={friend.id} person={friend}>
            <Button
              variant="secondary"
              disabled={props.busy}
              aria-label={`Share with ${friend.name || `@${friend.username}`}`}
              onClick={() => props.onShare(friend)}
            >
              <Send aria-hidden className="size-4" /> Share
            </Button>
          </PersonRow>
        ))}
        {shown.length === 0 && (
          <li className="text-muted-foreground py-3">No friend with this name.</li>
        )}
      </ul>
    </div>
  );
}
