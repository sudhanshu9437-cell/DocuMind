"use client";

import { api } from "@/lib/api";
import { useLoad } from "@/lib/use-load";
import { Loading } from "./loading";

export interface Place {
  page: number;
  boxes: [number, number, number, number][];
  snippet: string | null;
}

/** A page of the document with the found words marked. Use `key` to show another place. */
export function PageView({ documentId, place }: { documentId: string; place: Place }) {
  const { data, error, reload } = useLoad(() => api.documentPage(documentId, place.page));
  if (!data) return <Loading error={error} onRetry={() => void reload()} />;
  return (
    <figure>
      <div className="relative overflow-hidden rounded-lg border bg-white">
        <img src={data.imageUrl} alt={`Page ${place.page} of the document`} className="w-full" />
        {place.boxes.map(([x, y, width, height], i) => (
          <span
            key={i}
            aria-hidden
            data-testid="highlight"
            className="bg-marigold/45 outline-marigold absolute rounded-xs outline-2"
            style={{
              left: `${x * 100}%`,
              top: `${y * 100}%`,
              width: `${width * 100}%`,
              height: `${height * 100}%`,
            }}
          />
        ))}
      </div>
      <figcaption className="text-muted-foreground mt-2">
        Page {place.page}
        {place.snippet && place.boxes.length === 0 && (
          <>
            . Look for:{" "}
            <mark className="bg-marigold-soft text-foreground rounded px-1">{place.snippet}</mark>
          </>
        )}
      </figcaption>
    </figure>
  );
}
