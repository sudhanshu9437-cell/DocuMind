"use client";

import {
  dateIn,
  daysBetween,
  DOCUMENT_TYPE_KEYS,
  DOCUMENT_TYPES,
  formatDate,
  type DocumentType,
} from "@documind/shared";
import { CalendarClock, ChevronLeft, Files, Star } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { DocumentList, SearchBar, useSearch } from "./document-list";
import { countLabel, KINDS } from "./folder-kinds";
import { selectClass } from "./form";
import { Loading } from "./loading";
import { Button } from "./ui/button";
import { UploadButton } from "./upload-button";

/** Lists that are opened like a folder, by a word in place of a folder's id. */
const COLLECTIONS = {
  none: {
    name: "Documents without a folder",
    icon: Files,
    chip: "bg-muted",
    empty: "Nothing here. Every document is in a folder.",
  },
  starred: {
    name: "Starred documents",
    icon: Star,
    chip: "bg-marigold-soft",
    empty: "Nothing here yet. Tap the star on a document you need often.",
  },
};

/** The documents in one folder or collection. */
export function FolderView({ id }: { id: string }) {
  const { me } = useMe();
  const { data, error, reload } = useLoad(api.folderOverview, undefined, "folders");
  const { text, setText, query } = useSearch();
  const [type, setType] = useState<DocumentType>();
  const [starred, setStarred] = useState(false);
  const [refresh, setRefresh] = useState(0);

  if (!data) return <Loading error={error} onRetry={() => void reload()} />;
  const collection = id === "none" || id === "starred" ? COLLECTIONS[id] : undefined;
  const folder = data.folders.find((f) => f.id === id);
  if (!collection && !folder) {
    return (
      <p>
        This folder does not exist any more.{" "}
        <Link href="/folders" className="underline">
          Back to folders
        </Link>
      </p>
    );
  }
  const isStarred = id === "starred";
  const count = folder?.documentCount ?? (isStarred ? data.starredCount : data.unfiledCount);
  const { icon: Icon, chip } = collection ?? KINDS[folder!.kind];
  const nextDue = folder?.nextDue;
  const filtered = Boolean(query || type || starred);

  return (
    <>
      <Link href="/folders" className="inline-flex min-h-11 items-center gap-1 font-medium">
        <ChevronLeft aria-hidden className="size-5" /> Folders
      </Link>
      <header className="surface mt-1 flex flex-wrap items-center gap-4 p-5">
        <span className={cn("grid size-14 shrink-0 place-items-center rounded-2xl", chip)}>
          <Icon aria-hidden className="size-7" />
        </span>
        <div className="min-w-0 flex-1 basis-48">
          <h1 className="text-3xl leading-tight font-semibold break-words">
            {folder?.name ?? collection?.name}
          </h1>
          <p className="text-muted-foreground">{countLabel(count)}</p>
          {nextDue && (
            <p className="mt-1 flex items-center gap-1.5 font-medium">
              <CalendarClock aria-hidden className="size-4 shrink-0" />
              {daysBetween(dateIn(me.timezone), nextDue.dueOn) < 0 ? "Overdue since" : "Next"}{" "}
              {formatDate(nextDue.dueOn)}: {nextDue.title}
            </p>
          )}
        </div>
        {!isStarred && (
          <UploadButton
            folderId={folder?.id ?? null}
            onAdded={() => {
              setRefresh((n) => n + 1);
              void reload();
            }}
          />
        )}
      </header>

      {count > 0 && (
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <SearchBar
            label={folder ? `Search in ${folder.name}` : "Search these documents"}
            value={text}
            onChange={setText}
          />
          <div className="flex gap-3">
            <select
              aria-label="Type of document"
              className={cn(selectClass, "h-12 min-w-0 flex-1 rounded-xl sm:w-48")}
              value={type ?? ""}
              onChange={(e) => setType((e.target.value || undefined) as DocumentType | undefined)}
            >
              <option value="">All types</option>
              {DOCUMENT_TYPE_KEYS.map((key) => (
                <option key={key} value={key}>
                  {DOCUMENT_TYPES[key].label}
                </option>
              ))}
            </select>
            {!isStarred && (
              <Button
                variant="outline"
                className={cn("bg-card h-12 rounded-xl", starred && "border-primary bg-secondary")}
                aria-pressed={starred}
                onClick={() => setStarred(!starred)}
              >
                <Star
                  aria-hidden
                  className={cn("size-5", starred && "fill-marigold text-marigold")}
                />
                Starred
              </Button>
            )}
          </div>
        </div>
      )}
      <DocumentList
        filter={{
          folder: isStarred ? undefined : id,
          q: query || undefined,
          type,
          starred: isStarred || starred || undefined,
        }}
        refresh={refresh}
        onStarred={isStarred ? reload : undefined}
        empty={
          <p className="text-muted-foreground text-lg">
            {filtered
              ? "No document here matches."
              : (collection?.empty ??
                "Nothing here yet. Add a bill, policy, ID card or certificate.")}
          </p>
        }
      />
    </>
  );
}
