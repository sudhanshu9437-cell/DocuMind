"use client";

import type { Document } from "@documind/shared";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { DocumentCard, documentGrid, isWorking } from "./document-card";
import { ErrorText } from "./form";
import { Loading } from "./loading";
import { Button } from "./ui/button";
import { UploadButton } from "./upload-button";

/** The documents in one folder. The id "none" stands for documents without a folder. */
export function FolderView({ id }: { id: string }) {
  const { data, error, reload } = useLoad(
    async () => {
      const [folders, list] = await Promise.all([api.folders(), api.documents({ folder: id })]);
      return { name: folders.find((f) => f.id === id)?.name, ...list };
    },
    ({ documents }) => documents.some(isWorking),
  );
  const [older, setOlder] = useState<{ documents: Document[]; nextCursor: string | null }>();
  const more = useAction();

  if (!data) return <Loading error={error} onRetry={() => void reload()} />;
  const isFolder = id !== "none";
  if (isFolder && !data.name) {
    return (
      <p>
        This folder does not exist any more.{" "}
        <Link href="/folders" className="underline">
          Back to folders
        </Link>
      </p>
    );
  }
  const documents = [...data.documents, ...(older?.documents ?? [])];
  const cursor = older ? older.nextCursor : data.nextCursor;

  return (
    <>
      <Link href="/folders" className="inline-flex min-h-11 items-center gap-1 font-medium">
        <ChevronLeft aria-hidden className="size-5" /> Folders
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 text-3xl font-semibold break-words">
          {data.name ?? "Documents without a folder"}
        </h1>
        <UploadButton folderId={isFolder ? id : null} onAdded={() => void reload()} />
      </div>
      {documents.length === 0 && (
        <p className="text-muted-foreground mt-6 text-lg">
          {isFolder ? "Nothing here yet. Add a bill, policy or certificate." : "Nothing here."}
        </p>
      )}
      <ul className={documentGrid}>
        {documents.map((d) => (
          <DocumentCard key={d.id} document={d} />
        ))}
      </ul>
      <ErrorText>{more.error}</ErrorText>
      {cursor && (
        <Button
          variant="outline"
          className="mt-5"
          disabled={more.busy}
          onClick={() =>
            more.run(async () => {
              const next = await api.documents({ folder: id, cursor });
              setOlder({
                documents: [...(older?.documents ?? []), ...next.documents],
                nextCursor: next.nextCursor,
              });
            })
          }
        >
          {more.busy ? "Loading…" : "Show older documents"}
        </Button>
      )}
    </>
  );
}
