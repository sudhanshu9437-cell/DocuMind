"use client";

import type { Document } from "@documind/shared";
import { Star } from "lucide-react";
import { useOptimistic, useTransition } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

export function StarButton(props: {
  document: Pick<Document, "id" | "title" | "starred">;
  variant?: "ghost" | "outline";
  className?: string;
  onChanged: () => Promise<void>;
}) {
  const { document } = props;
  const [pending, start] = useTransition();
  // Turns at once, and turns back by itself if saving fails.
  const [starred, setStarred] = useOptimistic(document.starred);
  return (
    <Button
      variant={props.variant ?? "ghost"}
      size="icon"
      aria-pressed={starred}
      aria-label={`Star ${document.title}`}
      disabled={pending}
      className={cn("disabled:opacity-100", props.className)}
      onClick={() =>
        start(async () => {
          setStarred(!starred);
          try {
            await api.updateDocument(document.id, { starred: !starred });
            await props.onChanged();
          } catch {
            // The star shows the saved state again.
          }
        })
      }
    >
      <Star
        aria-hidden
        className={cn(
          "size-5 transition-colors",
          starred ? "fill-marigold text-marigold animate-pop" : "text-muted-foreground",
        )}
      />
    </Button>
  );
}
