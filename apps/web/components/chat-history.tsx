"use client";

import { addDays, dateIn, daysBetween, formatDate, type Thread } from "@documind/shared";
import { MoreVertical, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { useId } from "react";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { SearchBar } from "./document-list";
import { plainText } from "./rich-text";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export type ChatChange = "rename" | "delete" | "pin";

interface HistoryProps {
  /** Undefined while the chats are loading. */
  threads?: Thread[];
  current?: string;
  search: string;
  /** What the shown chats were searched for. It follows `search` a moment later. */
  query: string;
  onSearch: (text: string) => void;
  onOpen: (id: string) => void;
  onChange: (change: ChatChange, thread: Thread) => void;
}

/** Earlier chats, grouped by when they were last used. */
export function ChatHistory(props: HistoryProps) {
  const { me } = useMe();
  const { threads, query } = props;
  if (!threads) {
    return (
      <p role="status" className="text-muted-foreground mt-4 px-2">
        Loading…
      </p>
    );
  }
  if (threads.length === 0 && !query && !props.search) {
    return (
      <p className="text-muted-foreground mt-4 px-2">
        Your chats will be listed here, so you can open them again.
      </p>
    );
  }
  const today = dateIn(me.timezone);
  const groups = new Map<string, Thread[]>();
  for (const thread of threads) {
    const name = thread.pinned
      ? "Pinned"
      : groupName(today, dateIn(me.timezone, new Date(thread.updatedAt)));
    groups.set(name, [...(groups.get(name) ?? []), thread]);
  }
  return (
    <>
      <div className="[&_input]:bg-card mt-2 flex shrink-0 [&_button]:top-0 [&_input]:h-11 [&_input]:border-transparent [&_input]:shadow-xs">
        <SearchBar label="Search chats" value={props.search} onChange={props.onSearch} />
      </div>
      <section
        aria-label="Earlier chats"
        className="quiet-scroll quiet-until-hover -mx-3 mt-2 min-h-0 flex-1 px-3 pb-4"
      >
        {[...groups].map(([name, items]) => (
          <div key={name} className="mt-5 first:mt-3">
            <h3 className="text-muted-foreground px-3 text-sm font-medium">{name}</h3>
            <ul className="mt-1 space-y-0.5">
              {items.map((t) => (
                <ChatItem
                  key={t.id}
                  thread={t}
                  today={today}
                  showDetails={query !== ""}
                  isOpen={t.id === props.current}
                  onOpen={() => props.onOpen(t.id)}
                  onChange={(change) => props.onChange(change, t)}
                />
              ))}
            </ul>
          </div>
        ))}
        {threads.length === 0 && (
          <p className="text-muted-foreground mt-3 px-2">No chat matches “{query}”.</p>
        )}
      </section>
    </>
  );
}

function groupName(today: string, day: string) {
  const ago = daysBetween(day, today);
  if (ago <= 0) return "Today";
  if (ago === 1) return "Yesterday";
  if (day > addDays(today, -7)) return "Last 7 days";
  if (day > addDays(today, -30)) return "Last 30 days";
  return "Older";
}

function ChatItem(props: {
  thread: Thread;
  today: string;
  /** Shows the message a search has found. */
  showDetails: boolean;
  isOpen: boolean;
  onOpen: () => void;
  onChange: (change: ChatChange) => void;
}) {
  const { thread, isOpen } = props;
  const { me } = useMe();
  const details = useId();
  const used = new Date(thread.updatedAt);
  const day = dateIn(me.timezone, used);
  const when =
    day === props.today
      ? used.toLocaleTimeString("en-IN", {
          timeZone: me.timezone,
          hour: "numeric",
          minute: "2-digit",
        })
      : formatDate(day).replace(` ${props.today.slice(0, 4)}`, "");
  return (
    <li
      className={cn(
        "group relative rounded-xl transition-colors",
        isOpen ? "bg-foreground/8" : "hover:bg-foreground/4",
      )}
    >
      <button
        type="button"
        aria-label={thread.title}
        aria-describedby={details}
        aria-current={isOpen ? "true" : undefined}
        title={thread.title}
        className="focus-visible:ring-ring block min-h-11 w-full cursor-pointer rounded-xl py-2 pr-11 pl-3 text-left outline-none focus-visible:ring-3"
        onClick={props.onOpen}
      >
        <span className={cn("block truncate", isOpen && "font-medium")}>{thread.title}</span>
        <span
          id={details}
          className={cn("text-muted-foreground block text-sm", !props.showDetails && "sr-only")}
        >
          {thread.preview && (
            <span className="block truncate">{plainText(thread.preview).replace(/\s+/g, " ")}</span>
          )}
          <span className="block truncate">
            {when}
            {thread.documentTitle && `, about ${thread.documentTitle}`}
          </span>
        </span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Options for ${thread.title}`}
            className="text-muted-foreground pointer-fine:opacity-0 absolute top-0 right-0 group-hover:opacity-100 hover:bg-transparent focus-visible:opacity-100 aria-expanded:opacity-100"
          >
            <MoreVertical aria-hidden className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          <DropdownMenuItem className="min-h-11 text-base" onSelect={() => props.onChange("pin")}>
            {thread.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
            {thread.pinned ? "Unpin" : "Pin to top"}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="min-h-11 text-base"
            onSelect={() => props.onChange("rename")}
          >
            <Pencil aria-hidden /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem
            className="min-h-11 text-base"
            variant="destructive"
            onSelect={() => props.onChange("delete")}
          >
            <Trash2 aria-hidden /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
