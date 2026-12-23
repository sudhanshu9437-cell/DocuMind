import { DOCUMENT_TYPES, type Document } from "@documind/shared";
import { CircleAlert, FileText, LoaderCircle } from "lucide-react";
import Link from "next/link";

export const isWorking = (document: Pick<Document, "status">) =>
  document.status === "uploaded" || document.status === "processing";

export function DocumentCard({ document }: { document: Document }) {
  const { title, docType, thumbnailUrl, status, toReview } = document;
  return (
    <li>
      <Link
        href={`/documents/${document.id}`}
        className="bg-card hover:border-primary focus-visible:ring-ring flex h-full gap-4 rounded-xl border p-3 shadow-xs outline-none focus-visible:ring-3"
      >
        <span className="bg-muted grid h-24 w-18 shrink-0 place-items-center overflow-hidden rounded-md border">
          {thumbnailUrl ? (
            <img src={thumbnailUrl} alt="" className="size-full object-cover object-top" />
          ) : (
            <FileText aria-hidden className="text-muted-foreground size-7" />
          )}
        </span>
        <span className="min-w-0 self-center">
          <span className="line-clamp-2 text-lg leading-snug font-semibold break-words">
            {title}
          </span>
          {docType && status === "ready" && (
            <span className="text-muted-foreground block">{DOCUMENT_TYPES[docType].label}</span>
          )}
          {isWorking(document) && (
            <span className="text-muted-foreground flex items-center gap-1.5">
              <LoaderCircle aria-hidden className="size-4 animate-spin" /> Reading…
            </span>
          )}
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
    </li>
  );
}

export const documentGrid = "mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3";
