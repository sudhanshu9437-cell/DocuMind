"use client";

import type { Recipient } from "@documind/shared";
import { Trash2, UserPlus, UserRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { ErrorText } from "./form";
import { Loading } from "./loading";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export const recipientName = ({ username, email }: Recipient) =>
  username ? `@${username}` : (email ?? "");

/** Lets the owner choose who can see one document. */
export function ShareDialog(props: {
  documentId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-6 text-base">
        <DialogHeader>
          <DialogTitle className="text-2xl font-semibold">Share this document</DialogTitle>
          <DialogDescription className="text-base">
            They can see it, download it and save their own copy, but not change yours. The original
            file can show full ID numbers.
          </DialogDescription>
        </DialogHeader>
        <People documentId={props.documentId} />
      </DialogContent>
    </Dialog>
  );
}

function People({ documentId }: { documentId: string }) {
  const { data, error, reload } = useLoad(() => api.shares(documentId));
  const [to, setTo] = useState("");
  const [added, setAdded] = useState<string>();
  const { busy, error: actionError, run } = useAction();
  if (!data) return <Loading error={error} onRetry={() => void reload()} />;

  function submit(event: FormEvent) {
    event.preventDefault();
    setAdded(undefined);
    void run(async () => {
      const share = await api.shareDocument(documentId, to);
      setTo("");
      setAdded(recipientName(share.to));
      await reload();
    });
  }

  return (
    <div className="min-w-0 space-y-5">
      <form onSubmit={submit} className="space-y-2">
        <Label htmlFor="share-to" className="text-base">
          Their username
        </Label>
        <div className="flex gap-2">
          <Input
            id="share-to"
            aria-describedby="share-to-hint"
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
            <UserPlus aria-hidden className="size-5" /> Share
          </Button>
        </div>
        <p id="share-to-hint" className="text-muted-foreground">
          They find it under Shared and on their profile. No DocuMind account yet? Enter their email
          address instead.
        </p>
      </form>
      <ErrorText>{actionError}</ErrorText>
      {added && (
        <p role="status" className="bg-secondary rounded-lg p-3 break-words">
          Shared with <strong>{added}</strong>. They find it under Shared → Received
          {added.startsWith("@") ? "." : " when they log in with this address."}
        </p>
      )}
      {data.length > 0 && (
        <section>
          <h3 className="font-medium">Who can see it</h3>
          <ul className="mt-1 divide-y">
            {data.map((share) => (
              <li key={share.id} className="flex items-center gap-3 py-1">
                <UserRound aria-hidden className="text-primary size-5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{recipientName(share.to)}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={busy}
                  aria-label={`Stop sharing with ${recipientName(share.to)}`}
                  onClick={() =>
                    run(async () => {
                      setAdded(undefined);
                      await api.stopSharing(documentId, share.id);
                      await reload();
                    })
                  }
                >
                  <Trash2 aria-hidden className="size-5" />
                </Button>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground mt-2 text-sm">
            If you stop sharing, copies they already saved or downloaded stay with them.
          </p>
        </section>
      )}
    </div>
  );
}
