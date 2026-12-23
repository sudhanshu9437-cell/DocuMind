"use client";

import {
  DOCUMENT_TYPE_KEYS,
  DOCUMENT_TYPES,
  reminderTitle,
  type DocumentDetail,
  type DocumentType,
  type Field,
  type Folder,
} from "@documind/shared";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Info,
  LoaderCircle,
  MessageCircleQuestion,
  MoreVertical,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { useMe } from "./app-shell";
import { ConfirmDelete } from "./confirm-delete";
import { isWorking } from "./document-card";
import { ExplanationSection } from "./explanation";
import { Fact } from "./fact";
import { ErrorText, selectClass } from "./form";
import { Loading } from "./loading";
import { PageView, type Place } from "./page-view";
import { ReminderItem } from "./reminders";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

const isWide = () => window.matchMedia("(min-width: 64rem)").matches;

export function DocumentView({ id, page }: { id: string; page?: number }) {
  const { data, error, reload } = useLoad(
    async () => {
      const [document, folders] = await Promise.all([api.document(id), api.folders()]);
      return { document, folders };
    },
    (loaded) => isWorking(loaded.document),
  );
  if (!data) return <Loading error={error} onRetry={() => void reload()} />;
  return <Loaded {...data} page={page} reload={reload} />;
}

function Loaded(props: {
  document: DocumentDetail;
  folders: Folder[];
  page?: number;
  reload: () => Promise<void>;
}) {
  const { document, folders, reload } = props;
  const { config } = useMe();
  const router = useRouter();
  const retry = useAction();
  const [dialog, setDialog] = useState<"edit" | "delete" | "source">();
  const pages = document.pageCount ?? 0;
  const [place, setPlace] = useState<Place>({
    page: Math.min(Math.max(1, props.page ?? 1), Math.max(1, pages)),
    boxes: [],
    snippet: null,
  });
  const folder = folders.find((f) => f.id === document.folderId);
  const working = isWorking(document);
  // What people must act on comes first: dates with a reminder, then amounts.
  const rank = ({ key, label, valueType }: Field) =>
    valueType === "date" && reminderTitle(document.docType, key, label)
      ? 0
      : valueType === "amount"
        ? 1
        : 2;
  const fields = document.fields.toSorted((a, b) => rank(a) - rank(b));
  const corrected = fields.some((f) => f.editedByUser || f.status === "rejected");
  const toCheck = document.fields.filter((f) => f.status === "suggested").length;

  function show(next: Place) {
    setPlace(next);
    if (!isWide()) setDialog("source");
  }
  const readAgain = () =>
    retry.run(async () => {
      await api.retryDocument(document.id);
      await reload();
    });

  const viewer = (
    <>
      <PageView key={`${place.page}:${place.snippet}`} documentId={document.id} place={place} />
      {pages > 1 && (
        <div className="mt-3 flex items-center justify-between">
          <Button
            variant="outline"
            disabled={place.page <= 1}
            onClick={() => setPlace({ page: place.page - 1, boxes: [], snippet: null })}
          >
            <ChevronLeft aria-hidden className="size-5" /> Previous
          </Button>
          <span>
            {place.page} of {pages}
          </span>
          <Button
            variant="outline"
            disabled={place.page >= pages}
            onClick={() => setPlace({ page: place.page + 1, boxes: [], snippet: null })}
          >
            Next <ChevronRight aria-hidden className="size-5" />
          </Button>
        </div>
      )}
    </>
  );

  return (
    <>
      <Link
        href={folder ? `/folders/${folder.id}` : "/folders/none"}
        className="inline-flex min-h-11 items-center gap-1 font-medium"
      >
        <ChevronLeft aria-hidden className="size-5" /> {folder?.name ?? "Documents"}
      </Link>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-3xl leading-tight font-semibold break-words">{document.title}</h1>
          {document.docType && (
            <p className="text-muted-foreground text-lg">
              {DOCUMENT_TYPES[document.docType].label}
            </p>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label="Document options">
              <MoreVertical aria-hidden className="size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <DropdownMenuItem className="min-h-11 text-base" onSelect={() => setDialog("edit")}>
              Name, folder and type
            </DropdownMenuItem>
            {!working && (
              <DropdownMenuItem className="min-h-11 text-base" onSelect={readAgain}>
                Read again
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              className="min-h-11 text-base"
              variant="destructive"
              onSelect={() => setDialog("delete")}
            >
              Delete document
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {working && (
        <div role="status" className="bg-secondary mt-6 flex items-center gap-3 rounded-xl p-5">
          <LoaderCircle aria-hidden className="text-primary size-7 shrink-0 animate-spin" />
          <div>
            <p className="text-lg font-semibold">
              {document.stage === "waiting to retry"
                ? "This takes longer than usual. We are trying again."
                : "We are reading this document"}
            </p>
            <p>This can take a minute. You can leave this page.</p>
          </div>
        </div>
      )}
      {document.status === "failed" && (
        <div className="bg-card border-destructive mt-6 space-y-3 rounded-xl border p-5">
          <p className="text-lg font-semibold">This document could not be read</p>
          <p>{document.error}</p>
          <Button disabled={retry.busy} onClick={readAgain}>
            <RotateCcw aria-hidden className="size-5" /> Try again
          </Button>
        </div>
      )}
      <ErrorText>{retry.error}</ErrorText>

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="min-w-0 space-y-8">
          {document.summary && !working && (
            <div>
              <p className="text-lg">{document.summary}</p>
              {corrected && (
                <p className="text-muted-foreground">
                  This summary was written before your corrections. Trust the facts below.
                </p>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {document.status === "ready" && (
              <Button asChild variant="secondary">
                <Link href={`/ask?document=${document.id}`}>
                  <MessageCircleQuestion aria-hidden className="size-5" /> Ask about this document
                </Link>
              </Button>
            )}
            <OpenOriginal id={document.id} />
          </div>

          {document.reminders.length > 0 && (
            <section>
              <h2 className="text-2xl font-semibold">Reminders</h2>
              <ul className="mt-3 space-y-3">
                {document.reminders.map((r) => (
                  <ReminderItem key={r.id} reminder={r} onChanged={reload} />
                ))}
              </ul>
            </section>
          )}

          {document.status === "ready" && config.aiEnabled && (
            <ExplanationSection
              // Facts and a new reading change what the explanation is based on.
              key={document.fields.map((f) => `${f.status === "rejected"}${f.value}`).join()}
              documentId={document.id}
              onShowSource={show}
            />
          )}

          {document.status === "ready" && (
            <section>
              <h2 className="text-2xl font-semibold">What we found</h2>
              {document.fields.length === 0 ? (
                <p className="text-muted-foreground mt-1">
                  We found no dates or amounts. If the type is wrong, change it under “Document
                  options”.
                </p>
              ) : (
                <p className="text-muted-foreground mt-1">
                  {toCheck > 0
                    ? `Compare with your paper. ${toCheck} still to check.`
                    : "All checked."}
                </p>
              )}
              {!config.aiEnabled && (
                <p className="bg-muted mt-3 flex gap-2 rounded-lg p-3">
                  <Info aria-hidden className="mt-0.5 size-5 shrink-0" />
                  Basic reading is on. It works best with clearly printed English documents and can
                  miss things.
                </p>
              )}
              <ul className="mt-3 space-y-3">
                {fields.map((field) => (
                  <Fact
                    key={field.id}
                    field={field}
                    onUpdate={async (input) => {
                      await api.updateField(field.id, input);
                      await reload();
                    }}
                    onShowSource={() =>
                      show({
                        page: field.pageNumber ?? 1,
                        boxes: field.boxes,
                        snippet: field.snippet,
                      })
                    }
                  />
                ))}
              </ul>
            </section>
          )}
        </div>

        {document.status === "ready" && (
          <aside className="hidden lg:block">
            <div className="sticky top-6">{viewer}</div>
          </aside>
        )}
      </div>
      {document.status === "ready" && (
        <Button
          variant="outline"
          className="mt-6 w-full lg:hidden"
          onClick={() => show({ page: place.page, boxes: [], snippet: null })}
        >
          View pages
        </Button>
      )}

      <Dialog open={dialog === "source"} onOpenChange={() => setDialog(undefined)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto p-4 pt-12 text-base">
          <DialogHeader className="sr-only">
            <DialogTitle>Page from your document</DialogTitle>
            <DialogDescription>The place where we found this is marked.</DialogDescription>
          </DialogHeader>
          <div className="min-w-0">{viewer}</div>
        </DialogContent>
      </Dialog>
      <Dialog open={dialog === "edit"} onOpenChange={() => setDialog(undefined)}>
        <DialogContent className="p-6 text-base">
          <EditForm
            document={document}
            folders={folders}
            onSaved={async () => {
              setDialog(undefined);
              await reload();
            }}
          />
        </DialogContent>
      </Dialog>
      <ConfirmDelete
        open={dialog === "delete"}
        onOpenChange={() => setDialog(undefined)}
        title={`Delete “${document.title}”?`}
        description="The file, everything we found in it, its reminders and answers based on it will be deleted. This cannot be undone."
        confirmLabel="Delete document"
        onConfirm={async () => {
          await api.deleteDocument(document.id);
          router.replace(folder ? `/folders/${folder.id}` : "/home");
        }}
      />
    </>
  );
}

/** The link is created on demand, because it stops working after a few minutes. */
function OpenOriginal({ id }: { id: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => {
          // Opened before the request, otherwise the browser blocks the new tab.
          const tab = window.open("about:blank");
          void run(async () => {
            try {
              const url = await api.documentFile(id);
              if (tab) {
                tab.opener = null;
                tab.location.href = url;
              } else window.location.href = url;
            } catch (e) {
              tab?.close();
              throw e;
            }
          });
        }}
      >
        <ExternalLink aria-hidden className="size-5" /> Open original
      </Button>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

function EditForm(props: {
  document: DocumentDetail;
  folders: Folder[];
  onSaved: () => Promise<void>;
}) {
  const { document } = props;
  const [title, setTitle] = useState(document.title);
  const [folderId, setFolderId] = useState(document.folderId ?? "");
  const [docType, setDocType] = useState<DocumentType | "">(document.docType ?? "");
  const { busy, error, run } = useAction();
  const newType = docType !== "" && docType !== document.docType;

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await api.updateDocument(document.id, {
        ...(title !== document.title && { title }),
        folderId: folderId || null,
        ...(newType && { docType }),
      });
      await props.onSaved();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle className="text-2xl font-semibold">Name, folder and type</DialogTitle>
        <DialogDescription className="sr-only">
          Change how this document is filed.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <Label htmlFor="document-title" className="text-base">
          Name
        </Label>
        <Input
          id="document-title"
          required
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="document-folder" className="text-base">
          Folder
        </Label>
        <select
          id="document-folder"
          className={selectClass}
          value={folderId}
          onChange={(e) => setFolderId(e.target.value)}
        >
          <option value="">No folder</option>
          {props.folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="document-type" className="text-base">
          Type
        </Label>
        <select
          id="document-type"
          className={selectClass}
          disabled={isWorking(document)}
          value={docType}
          onChange={(e) => setDocType(e.target.value as DocumentType)}
        >
          {!document.docType && <option value="">Not known yet</option>}
          {DOCUMENT_TYPE_KEYS.map((key) => (
            <option key={key} value={key}>
              {DOCUMENT_TYPES[key].label}
            </option>
          ))}
        </select>
        {newType && (
          <p className="text-muted-foreground">
            We will read the document again. Facts you confirmed stay.
          </p>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" size="lg" disabled={busy} className="w-full">
        {busy ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}
