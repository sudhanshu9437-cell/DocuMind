"use client";

import type { Document } from "@documind/shared";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type DocumentFilter } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { DocumentCard, documentGrid, isWorking } from "./document-card";
import { ErrorText } from "./form";
import { Loading } from "./loading";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

/** The text to search for, a moment after the last key was pressed. */
export function useSearch() {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  return { text, setText, query };
}

export function SearchBar(props: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div role="search" className="relative min-w-0 flex-1">
      <Search
        aria-hidden
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2"
      />
      <Input
        type="text"
        inputMode="search"
        aria-label={props.label}
        placeholder={props.label}
        maxLength={100}
        className="bg-card h-12 rounded-xl px-11"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && props.onChange("")}
      />
      {props.value && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Clear search"
          className="absolute top-0.5 right-0.5"
          onClick={() => props.onChange("")}
        >
          <X aria-hidden className="size-5" />
        </Button>
      )}
    </div>
  );
}

interface ListProps {
  filter: Omit<DocumentFilter, "cursor">;
  /** A new number loads the list again. */
  refresh?: number;
  onStarred?: () => Promise<void>;
  empty: ReactNode;
}

/** Documents that match a filter, newest first. */
export const DocumentList = (props: ListProps) => (
  <Loaded key={JSON.stringify(props.filter)} {...props} />
);

function Loaded({ filter, refresh, onStarred, empty }: ListProps) {
  const { data, error, reload } = useLoad(
    () => api.documents(filter),
    ({ documents }) => documents.some(isWorking),
    `documents:${JSON.stringify(filter)}`,
  );
  const [older, setOlder] = useState<{ documents: Document[]; nextCursor: string | null }>();
  const more = useAction();
  const loaded = useRef(refresh);
  useEffect(() => {
    if (loaded.current === refresh) return;
    loaded.current = refresh;
    void reload();
  }, [refresh, reload]);

  if (!data) return <Loading error={error} onRetry={() => void reload()} />;
  const documents = [...data.documents, ...(older?.documents ?? [])];
  const cursor = older ? older.nextCursor : data.nextCursor;
  if (documents.length === 0) return <div className="mt-6">{empty}</div>;

  async function starred(document: Document) {
    setOlder(
      (list) =>
        list && {
          ...list,
          documents: list.documents
            .map((d) => (d.id === document.id ? { ...d, starred: !d.starred } : d))
            .filter((d) => d.starred || !filter.starred),
        },
    );
    await Promise.all([reload(), onStarred?.()]);
  }

  return (
    <>
      <ul className={documentGrid}>
        {documents.map((d) => (
          <DocumentCard key={d.id} document={d} onStarred={() => starred(d)} />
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
              const next = await api.documents({ ...filter, cursor });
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
