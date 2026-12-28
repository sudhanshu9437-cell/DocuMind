"use client";

import type { Page } from "@documind/shared";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";
import { Loading } from "./loading";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

/** On a wide screen the page is shown next to the facts, otherwise in a dialog. */
export const isWide = () => window.matchMedia("(min-width: 64rem)").matches;

export interface Place {
  page: number;
  boxes: [number, number, number, number][];
  snippet: string | null;
}

type LoadPage = (page: number) => Promise<Page>;

/** One page of a document, with buttons to turn to the others. */
export function PageViewer(props: {
  loadPage: LoadPage;
  pages: number;
  place: Place;
  onPlace: (place: Place) => void;
}) {
  const { place, pages } = props;
  const turnTo = (page: number) => props.onPlace({ page, boxes: [], snippet: null });
  return (
    <>
      <PageView key={`${place.page}:${place.snippet}`} loadPage={props.loadPage} place={place} />
      {pages > 1 && (
        <div className="mt-3 flex items-center justify-between">
          <Button
            variant="outline"
            disabled={place.page <= 1}
            onClick={() => turnTo(place.page - 1)}
          >
            <ChevronLeft aria-hidden className="size-5" /> Previous
          </Button>
          <span>
            {place.page} of {pages}
          </span>
          <Button
            variant="outline"
            disabled={place.page >= pages}
            onClick={() => turnTo(place.page + 1)}
          >
            Next <ChevronRight aria-hidden className="size-5" />
          </Button>
        </div>
      )}
    </>
  );
}

export function PageDialog(props: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog open={props.open} onOpenChange={props.onClose}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto p-4 pt-12 text-base">
        <DialogHeader className="sr-only">
          <DialogTitle>Page from the document</DialogTitle>
          <DialogDescription>The place where we found this is marked.</DialogDescription>
        </DialogHeader>
        <div className="min-w-0">{props.children}</div>
      </DialogContent>
    </Dialog>
  );
}

/** A page of the document with the found words marked. Use `key` to show another place. */
function PageView({ loadPage, place }: { loadPage: LoadPage; place: Place }) {
  const { data, error, reload } = useLoad(() => loadPage(place.page));
  const [drawn, setDrawn] = useState(false);
  if (!data && !error) {
    return (
      <div role="status" className="bg-muted aspect-[1/1.414] animate-pulse rounded-lg border">
        <span className="sr-only">Loading…</span>
      </div>
    );
  }
  if (!data) return <Loading error={error} onRetry={() => void reload()} />;
  return (
    <figure>
      {/* Has the height of an A4 page until the picture is there, so nothing below jumps. */}
      <div
        className={cn(
          "relative overflow-hidden rounded-lg border bg-white",
          !drawn && "aspect-[1/1.414]",
        )}
      >
        <img
          src={data.imageUrl}
          alt={`Page ${place.page} of the document`}
          className={cn("w-full transition-opacity duration-300", !drawn && "opacity-0")}
          onLoad={() => setDrawn(true)}
          onError={() => setDrawn(true)}
        />
        {/* The marks are placed on the picture, so they have to wait for it. */}
        {drawn &&
          place.boxes.map(([x, y, width, height], i) => (
            <span
              key={i}
              aria-hidden
              data-testid="highlight"
              className="marker outline-marigold absolute rounded-xs outline-2"
              style={{
                left: `${x * 100}%`,
                top: `${y * 100}%`,
                width: `${width * 100}%`,
                height: `${height * 100}%`,
                // Leaves the page a moment to appear first.
                animationDelay: `${300 + i * 40}ms`,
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
