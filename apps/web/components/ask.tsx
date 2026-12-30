"use client";

import type { Thread } from "@documind/shared";
import { PanelLeftClose, PanelLeftOpen, SquarePen } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { Chat, type Start } from "./ask-chat";
import { ChatHistory, type ChatChange } from "./chat-history";
import { ConfirmDelete } from "./confirm-delete";
import { useSearch } from "./document-list";
import { ErrorText } from "./form";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";

/** What the address asks for. Without anything, the chat that was open last in this tab. */
function useStart(lastChat: string): Start {
  const params = useSearchParams() ?? new URLSearchParams();
  const start = {
    threadId: params.get("thread") ?? undefined,
    documentId: params.get("document") ?? undefined,
    question: params.get("q") ?? undefined,
  };
  if (start.threadId || start.documentId || start.question) return start;
  return { threadId: sessionStorage.getItem(lastChat) ?? undefined };
}

const PANEL = "chat-history";

export function Ask() {
  const { me } = useMe();
  const lastChat = `chat:${me.id}`;
  const start = useStart(lastChat);
  // A new number starts the chat component from scratch.
  const [chat, setChat] = useState({ key: 0, start });
  const { text: search, setText: setSearch, query } = useSearch();
  const threads = useLoad(
    async () => ({ query, list: await api.threads(query) }),
    undefined,
    "threads",
  );
  const [current, setCurrent] = useState(start.threadId);
  const [showHistory, setShowHistory] = useState(false);
  // The panel on a large screen. The choice is remembered on this device.
  const [historyOpen, setHistoryOpen] = useState(() => localStorage.getItem(PANEL) !== "hidden");
  function showPanel(show: boolean) {
    setHistoryOpen(show);
    localStorage.setItem(PANEL, show ? "shown" : "hidden");
  }
  const [dialog, setDialog] = useState<{ kind: ChatChange; thread: Thread }>();
  const pin = useAction();

  const searched = useRef(query);
  const reloadThreads = threads.reload;
  useEffect(() => {
    if (searched.current === query) return;
    searched.current = query;
    void reloadThreads();
  }, [query, reloadThreads]);

  /** Remembers the open chat in the address and in this tab, to come back to it later. */
  function remember(threadId?: string) {
    setCurrent(threadId);
    if (threadId) sessionStorage.setItem(lastChat, threadId);
    else sessionStorage.removeItem(lastChat);
    window.history.replaceState(null, "", threadId ? `/ask?thread=${threadId}` : "/ask");
  }
  // Also when the chat was opened by its address, or the address did not name it.
  useEffect(() => {
    if (start.threadId) remember(start.threadId);
    // Only when the page opens.
  }, []);

  function open(next: Start) {
    setChat(({ key }) => ({ key: key + 1, start: next }));
    remember(next.threadId);
    setShowHistory(false);
  }

  const history = (
    <ChatHistory
      threads={threads.data?.list}
      query={threads.data?.query ?? ""}
      search={search}
      onSearch={setSearch}
      current={current}
      onOpen={(id) => open({ threadId: id })}
      onChange={(kind, thread) => {
        if (kind !== "pin") return setDialog({ kind, thread });
        void pin.run(async () => {
          await api.updateThread(thread.id, { pinned: !thread.pinned });
          await threads.reload();
        });
      }}
    />
  );
  const historyError = <ErrorText>{pin.error ?? threads.error}</ErrorText>;

  return (
    <div className="flex h-full">
      {historyOpen && (
        <aside className="bg-muted/50 hidden w-72 shrink-0 flex-col border-r p-3 lg:flex">
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              className="hover:bg-secondary flex-1 justify-start px-3"
              onClick={() => open({})}
            >
              <SquarePen aria-hidden className="size-5" /> New chat
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Hide earlier chats"
              title="Hide earlier chats"
              onClick={() => showPanel(false)}
            >
              <PanelLeftClose aria-hidden className="size-5" />
            </Button>
          </div>
          {historyError}
          {history}
        </aside>
      )}

      <div className="flex h-full min-w-0 flex-1 flex-col">
        <div className="flex h-15 shrink-0 items-center gap-1 px-3">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="Earlier chats"
            onClick={() => setShowHistory(true)}
          >
            <PanelLeftOpen aria-hidden className="size-5" />
          </Button>
          {!historyOpen && (
            <Button
              variant="ghost"
              size="icon"
              className="hidden lg:inline-flex"
              aria-label="Show earlier chats"
              title="Show earlier chats"
              onClick={() => showPanel(true)}
            >
              <PanelLeftOpen aria-hidden className="size-5" />
            </Button>
          )}
          <h1 className="px-2 text-lg font-semibold">Ask your documents</h1>
          <Button
            variant="ghost"
            size="icon"
            className={cn("ml-auto", historyOpen && "lg:hidden")}
            aria-label="New chat"
            title="New chat"
            onClick={() => open({})}
          >
            <SquarePen aria-hidden className="size-5" />
          </Button>
        </div>
        <Chat
          key={chat.key}
          start={chat.start}
          onOpen={open}
          onAsked={async (thread) => {
            remember(thread.id);
            await threads.reload();
          }}
          onGone={() => remember(undefined)}
        />
      </div>

      {/* On a small screen the chats slide in from the side. */}
      <Dialog open={showHistory} onOpenChange={setShowHistory}>
        <DialogContent className="data-open:slide-in-from-left data-closed:slide-out-to-left data-open:zoom-in-100 data-closed:zoom-out-100 top-0 left-0 flex h-dvh max-w-[min(21rem,88vw)] translate-x-0 translate-y-0 flex-col gap-2 rounded-l-none rounded-r-2xl p-4 text-base duration-200 sm:max-w-[21rem]">
          <DialogHeader>
            <DialogTitle className="px-2 text-xl font-semibold">Earlier chats</DialogTitle>
            <DialogDescription className="sr-only">
              Open, pin, rename or delete a chat.
            </DialogDescription>
          </DialogHeader>
          {historyError}
          {history}
        </DialogContent>
      </Dialog>
      <Dialog open={dialog?.kind === "rename"} onOpenChange={() => setDialog(undefined)}>
        <DialogContent className="p-6 text-base">
          {dialog && (
            <RenameForm
              thread={dialog.thread}
              onSaved={async () => {
                setDialog(undefined);
                await threads.reload();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDelete
        open={dialog?.kind === "delete"}
        onOpenChange={() => setDialog(undefined)}
        title="Delete this chat?"
        description="The questions and answers will be deleted. Your documents stay."
        confirmLabel="Delete chat"
        onConfirm={async () => {
          const { id } = dialog!.thread;
          await api.deleteThread(id);
          setDialog(undefined);
          if (id === current) open({});
          await threads.reload();
        }}
      />
    </div>
  );
}

function RenameForm({ thread, onSaved }: { thread: Thread; onSaved: () => Promise<void> }) {
  const [title, setTitle] = useState(thread.title);
  const { busy, error, run } = useAction();
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await api.updateThread(thread.id, { title });
      await onSaved();
    });
  }
  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle className="text-2xl font-semibold">Rename chat</DialogTitle>
        <DialogDescription className="sr-only">Choose a name for this chat.</DialogDescription>
      </DialogHeader>
      <Input
        aria-label="Name"
        required
        maxLength={80}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <ErrorText>{error}</ErrorText>
      <Button type="submit" size="lg" disabled={busy} className="w-full">
        {busy ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
