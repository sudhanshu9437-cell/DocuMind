"use client";

import { DOCUMENT_TYPES, type SharedDocument, type SharedDocumentDetail } from "@documind/shared";
import { Check, ChevronLeft, Eye, FolderPlus, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { changeLoaded, useLoad } from "@/lib/use-load";
import { useMe } from "./app-shell";
import { ConfirmDelete } from "./confirm-delete";
import { shownValue } from "./fact";
import { DownloadButton, OpenOriginal } from "./file-button";
import { ErrorText } from "./form";
import { Loading } from "./loading";
import { isWide, PageDialog, PageViewer, type Place } from "./page-view";
import { Button } from "./ui/button";

export const senderName = ({ sharedBy }: SharedDocument) =>
  sharedBy.name || `@${sharedBy.username}`;

/** Someone else's document: it can be read, downloaded and saved, but not changed. */
export function SharedView({ id }: { id: string }) {
  const { refreshNotices } = useMe();
  const { data, error, reload } = useLoad(() => api.sharedDocument(id));
  // Opening it is what makes it seen, so its badge goes away now.
  const opened = data !== undefined;
  useEffect(() => {
    if (!opened) return;
    changeLoaded<{ received: SharedDocument[] }>("shared", (lists) => ({
      ...lists,
      received: lists.received.map((d) => (d.id === id ? { ...d, seen: true } : d)),
    }));
    void refreshNotices();
  }, [opened, id, refreshNotices]);
  if (!data) {
    return (
      <>
        <BackToShared />
        <Loading
          error={error === "Not found." ? "This document is no longer shared with you." : error}
          onRetry={() => void reload()}
        />
      </>
    );
  }
  return <Loaded document={data} reload={reload} />;
}

const BackToShared = () => (
  <Link href="/shared" className="inline-flex min-h-11 items-center gap-1 font-medium">
    <ChevronLeft aria-hidden className="size-5" /> Shared
  </Link>
);

function Loaded(props: { document: SharedDocumentDetail; reload: () => Promise<void> }) {
  const { document } = props;
  const router = useRouter();
  const save = useAction();
  const [dialog, setDialog] = useState<"source" | "remove">();
  const [place, setPlace] = useState<Place>({ page: 1, boxes: [], snippet: null });
  function show(next: Place) {
    setPlace(next);
    if (!isWide()) setDialog("source");
  }

  const viewer = (
    <PageViewer
      loadPage={(page) => api.sharedPage(document.id, page)}
      pages={document.pageCount ?? 0}
      place={place}
      onPlace={setPlace}
    />
  );

  return (
    <>
      <BackToShared />
      <h1 className="text-3xl leading-tight font-semibold break-words">{document.title}</h1>
      {document.docType && (
        <p className="text-muted-foreground text-lg">{DOCUMENT_TYPES[document.docType].label}</p>
      )}
      <p className="bg-secondary mt-4 flex items-center gap-2 rounded-lg px-4 py-3">
        <UserRound aria-hidden className="size-5 shrink-0" />
        <span className="min-w-0 break-words">
          Shared by <strong>{senderName(document)}</strong>
          {document.sharedBy.name && ` (@${document.sharedBy.username})`}
        </span>
      </p>

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="min-w-0 space-y-8">
          {document.summary && <p className="text-lg">{document.summary}</p>}
          <div>
            <div className="flex flex-wrap gap-2">
              {document.savedDocumentId ? (
                <Button asChild variant="secondary">
                  <Link href={`/documents/${document.savedDocumentId}`}>
                    <Check aria-hidden className="size-5" /> Open your saved copy
                  </Link>
                </Button>
              ) : (
                <Button
                  disabled={save.busy}
                  onClick={() =>
                    save.run(async () => {
                      await api.saveShared(document.id);
                      await props.reload();
                    })
                  }
                >
                  <FolderPlus aria-hidden className="size-5" />
                  {save.busy ? "Saving…" : "Save to my documents"}
                </Button>
              )}
              <DownloadButton getUrl={() => api.sharedFile(document.id, true)} />
              <OpenOriginal getUrl={() => api.sharedFile(document.id)} />
            </div>
            <ErrorText>{save.error}</ErrorText>
            <p className="text-muted-foreground mt-2">
              {document.savedDocumentId
                ? "Your copy is yours: you can file it, ask about it and get reminders."
                : "Save it to file it, ask about it and get reminders. We read your copy again."}
            </p>
          </div>

          {document.fields.length > 0 && (
            <section>
              <h2 className="text-2xl font-semibold">What it says</h2>
              <ul className="surface mt-3 divide-y px-4">
                {document.fields.map((field) => (
                  <li key={field.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <h3 className="text-muted-foreground">{field.label}</h3>
                      <p className="text-xl font-semibold break-words">{shownValue(field)}</p>
                      {field.status === "suggested" && (
                        <p className="text-sm">Not checked by the sender</p>
                      )}
                    </div>
                    {field.pageNumber && (
                      <Button
                        variant="ghost"
                        className="shrink-0 px-2"
                        onClick={() =>
                          show({
                            page: field.pageNumber!,
                            boxes: field.boxes,
                            snippet: field.snippet,
                          })
                        }
                      >
                        <Eye aria-hidden className="size-5" /> Show source
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <Button
            variant="outline"
            className="w-full lg:hidden"
            onClick={() => show({ page: place.page, boxes: [], snippet: null })}
          >
            View pages
          </Button>
          <Button variant="destructive" onClick={() => setDialog("remove")}>
            Remove from my list
          </Button>
        </div>
        <aside className="hidden lg:block">
          <div className="sticky top-6">{viewer}</div>
        </aside>
      </div>

      <PageDialog open={dialog === "source"} onClose={() => setDialog(undefined)}>
        {viewer}
      </PageDialog>
      <ConfirmDelete
        open={dialog === "remove"}
        onOpenChange={() => setDialog(undefined)}
        title={`Remove “${document.title}” from your list?`}
        description="You will not be able to open it here any more, unless it is shared with you again. A copy you saved stays."
        confirmLabel="Remove"
        onConfirm={async () => {
          await api.removeShared(document.id);
          router.replace("/shared");
        }}
      />
    </>
  );
}
