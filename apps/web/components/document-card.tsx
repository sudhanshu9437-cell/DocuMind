import { DOCUMENT_TYPES, type Document } from "@documind/shared";
import { CircleAlert, FileText } from "lucide-react";
import Link from "next/link";
import { StarButton } from "./star-button";

export const isWorking = (document: Pick<Document, "status">) =>
  document.status === "uploaded" || document.status === "processing";

export function DocumentCard(props: { document: Document; onStarred: () => Promise<void> }) {
  const { document } = props;
  const { title, docType, thumbnailUrl, status, toReview } = document;
  return (
    <li className="relative">
      <Link
        href={`/documents/${document.id}`}
        className="surface lift focus-visible:ring-ring flex h-full gap-4 p-3 pr-13 outline-none focus-visible:ring-3"
      >
        <span className="bg-muted relative grid h-24 w-18 shrink-0 place-items-center overflow-hidden rounded-lg border">
          {thumbnailUrl ? (
            <img
              decoding="async"
              src={thumbnailUrl}
              alt=""
              className="size-full object-cover object-top"
            />
          ) : (
            <FileText aria-hidden className="text-muted-foreground size-7" />
          )}
          {isWorking(document) && (
            <span
              aria-hidden
              className="bg-marigold animate-scan absolute inset-x-0 h-0.5 shadow-[0_0_10px_2px_var(--marigold)]"
            />
          )}
        </span>
        <span className="min-w-0 self-center">
          <span className="line-clamp-2 text-lg leading-snug font-semibold break-words">
            {title}
          </span>
          {docType && status === "ready" && (
            <span className="text-muted-foreground block">{DOCUMENT_TYPES[docType].label}</span>
          )}
          {isWorking(document) && <span className="text-muted-foreground block">Reading…</span>}
          {status === "failed" && (
            <span className="text-destructive flex items-center gap-1.5 font-medium">
              <CircleAlert aria-hidden className="size-4" /> Could not be read
            </span>
          )}
          {status === "ready" && toReview > 0 && (
            <span className="bg-marigold-soft mt-1 inline-block rounded-md px-2 text-sm font-medium">
              {toReview} to check
            </span>
          )}
        </span>
      </Link>
      <StarButton
        document={document}
        className="absolute top-1.5 right-1.5"
        onChanged={props.onStarred}
      />
    </li>
  );
}

export const documentGrid = "arrive-list mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3";
