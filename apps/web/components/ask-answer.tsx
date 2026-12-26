"use client";

import {
  dateIn,
  detectLanguage,
  DOCUMENT_TYPES,
  upcomingDate,
  type Citation,
  type Message,
} from "@documind/shared";
import {
  Check,
  Copy,
  Eye,
  FileText,
  Pencil,
  RotateCcw,
  SearchX,
  Share2,
  Square,
  TriangleAlert,
  Volume2,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useReadAloud } from "@/lib/speech";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { LogoMark } from "./logo";
import { PageDialog, PageViewer, type Place } from "./page-view";
import { AddReminderButton } from "./reminders";
import { plainText, RichText } from "./rich-text";
import { Button } from "./ui/button";

const arriving = "animate-in fade-in slide-in-from-bottom-3 duration-300";

export function Question(props: { children: string; isNew?: boolean; onEdit?: () => void }) {
  return (
    <li className={cn("group flex items-end justify-end gap-1", props.isNew && arriving)}>
      {props.onEdit && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Edit question"
          className="text-muted-foreground transition-opacity focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
          onClick={props.onEdit}
        >
          <Pencil aria-hidden className="size-4" />
        </Button>
      )}
      <p className="bg-secondary text-secondary-foreground w-fit max-w-[85%] rounded-3xl px-5 py-2.5 text-lg break-words whitespace-pre-wrap">
        {props.children}
      </p>
    </li>
  );
}

/** The assistant's mark, next to its answers. */
export const Mark = () => <LogoMark className="mt-1 size-8 shrink-0 max-sm:hidden" />;

export function Answer(props: {
  message: Message;
  isNew: boolean;
  /** Only the last answer can be written again. */
  onAgain?: () => void;
  onAskEverywhere?: () => void;
}) {
  const { message } = props;
  const documents = groupByDocument(message.citations);
  return (
    <li className={cn("flex gap-3", props.isNew && arriving)}>
      <Mark />
      <div className="min-w-0 flex-1">
        <RichText>{message.content}</RichText>
        {message.status === "answered" && !message.confirmed && (
          <p className="bg-marigold-soft mt-3 flex gap-2 rounded-lg p-3">
            <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
            You have not checked this fact yet. Compare it with the document.
          </p>
        )}
        {documents.length > 0 && (
          <ul className="mt-4 grid grid-cols-1 gap-3 xl:grid-cols-2" aria-label="Sources">
            {documents.map((citations) => (
              <Attachment key={citations[0]!.documentId} citations={citations} />
            ))}
          </ul>
        )}
        {message.status === "not_found" && (
          <div className="bg-muted mt-3 rounded-lg p-3">
            <p className="flex items-center gap-2 font-medium">
              <SearchX aria-hidden className="size-5 shrink-0" /> What you can try
            </p>
            <ul className="mt-1 list-disc space-y-1 pl-7">
              <li>Name the paper or the person, such as “Papa’s health insurance”.</li>
              <li>Check that the document is added and has finished reading.</li>
            </ul>
            {props.onAskEverywhere && (
              <Button variant="outline" className="mt-3" onClick={props.onAskEverywhere}>
                Look in all documents
              </Button>
            )}
          </div>
        )}
        <Actions message={message} onAgain={props.onAgain} />
      </div>
    </li>
  );
}

function groupByDocument(citations: Citation[]): Citation[][] {
  const groups = new Map<string, Citation[]>();
  for (const c of citations) groups.set(c.documentId, [...(groups.get(c.documentId) ?? []), c]);
  return [...groups.values()];
}

/** The document an answer comes from, which opens right here so the answer can be compared. */
function Attachment({ citations }: { citations: Citation[] }) {
  const [first] = citations as [Citation];
  const cited = citations.find((c) => c.page) ?? first;
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<Place>({
    page: cited.page ?? 1,
    boxes: [],
    snippet: cited.page ? cited.snippet : null,
  });
  const pages = [...new Set(citations.flatMap((c) => c.page ?? []))].sort((a, b) => a - b);
  const about = [
    first.docType && DOCUMENT_TYPES[first.docType].label,
    first.folderName,
    pages.length > 0 && `page ${pages.join(", ")}`,
  ];
  return (
    <li className="surface flex gap-3 p-3">
      <button
        type="button"
        aria-label={`View ${first.documentTitle}`}
        className="bg-muted focus-visible:ring-ring hover:border-primary grid h-28 w-21 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-lg border transition-colors outline-none focus-visible:ring-3"
        onClick={() => setOpen(true)}
      >
        {first.thumbnailUrl ? (
          <img
            decoding="async"
            src={first.thumbnailUrl}
            alt=""
            className="size-full object-cover object-top"
          />
        ) : (
          <FileText aria-hidden className="text-muted-foreground size-7" />
        )}
      </button>
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="truncate font-semibold">{first.documentTitle}</p>
        <p className="text-muted-foreground truncate text-sm">{about.filter(Boolean).join(", ")}</p>
        {cited.page && (
          <p className="text-muted-foreground line-clamp-1 text-sm break-words">
            “{cited.snippet}”
          </p>
        )}
        <div className="mt-auto flex flex-wrap gap-x-1 pt-1">
          <Button variant="secondary" className="px-3" onClick={() => setOpen(true)}>
            <Eye aria-hidden className="size-5" /> View
          </Button>
          <Button asChild variant="ghost" className="px-3">
            <Link
              href={`/documents/${first.documentId}?from=ask${cited.page ? `&page=${cited.page}` : ""}`}
            >
              Open
            </Link>
          </Button>
        </div>
      </div>
      <PageDialog open={open} onClose={() => setOpen(false)}>
        <PageViewer
          loadPage={(page) => api.documentPage(first.documentId, page)}
          pages={first.pageCount ?? 1}
          place={place}
          onPlace={setPlace}
        />
      </PageDialog>
    </li>
  );
}

const sourceLine = (c: Citation) => `${c.documentTitle}${c.page ? `, page ${c.page}` : ""}`;

/** What can be done with an answer: a reminder, listening to it, copying and sharing it. */
function Actions({ message, onAgain }: { message: Message; onAgain?: () => void }) {
  const { me } = useMe();
  const { citations } = message;
  const content = plainText(message.content);
  const answered = message.status === "answered";
  const voice = useReadAloud(content, detectLanguage(content));
  const [note, setNote] = useState<string>();
  const dueOn =
    answered &&
    upcomingDate(
      content,
      citations.map((c) => c.snippet),
      dateIn(me.timezone),
    );
  const text = [content, ...new Set(citations.map((c) => `Source: ${sourceLine(c)}`))].join("\n");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setNote("Copied.");
    } catch {
      setNote("Could not copy. Select the text instead.");
    }
  }
  async function share() {
    try {
      await navigator.share({ text });
    } catch (e) {
      // Closing the share menu is not a problem.
      if (!(e instanceof DOMException && e.name === "AbortError")) setNote("Could not share.");
    }
  }

  return (
    <div className="text-muted-foreground mt-2 flex flex-wrap items-center">
      {dueOn && (
        <span className="text-foreground mr-2">
          <AddReminderButton
            label="Remind me"
            initial={{ title: (citations[0]?.documentTitle ?? "").slice(0, 120), dueOn }}
            onAdded={async () => setNote("Reminder saved. You can see it on Home.")}
          />
        </span>
      )}
      {answered && (
        <Button variant="ghost" size="icon" aria-label="Copy" title="Copy" onClick={copy}>
          {note === "Copied." ? (
            <Check aria-hidden className="size-5" />
          ) : (
            <Copy aria-hidden className="size-5" />
          )}
        </Button>
      )}
      {answered && voice.supported && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={voice.speaking ? "Stop reading aloud" : "Listen"}
          title="Listen"
          onClick={voice.toggle}
        >
          {voice.speaking ? (
            <Square aria-hidden className="size-4 fill-current" />
          ) : (
            <Volume2 aria-hidden className="size-5" />
          )}
        </Button>
      )}
      {answered && typeof navigator.share === "function" && (
        <Button variant="ghost" size="icon" aria-label="Share" title="Share" onClick={share}>
          <Share2 aria-hidden className="size-5" />
        </Button>
      )}
      {onAgain && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Answer again"
          title="Answer again"
          onClick={onAgain}
        >
          <RotateCcw aria-hidden className="size-5" />
        </Button>
      )}
      {note && (
        <p role="status" className="ml-2">
          {note}
        </p>
      )}
    </div>
  );
}
