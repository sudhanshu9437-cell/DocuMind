"use client";

import type { Message, Thread } from "@documind/shared";
import { FileText, Plus, SendHorizontal, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { useMe } from "./app-shell";
import { ConfirmDelete } from "./confirm-delete";
import { ErrorText, selectClass, textareaClass } from "./form";
import { Loading } from "./loading";
import { Button } from "./ui/button";

const EXAMPLES = [
  "When is the electricity bill due?",
  "What does the health insurance cover?",
  "When does the warranty end?",
];

interface Start {
  threadId?: string;
  documentId?: string;
  question?: string;
}

export function Ask(start: Start) {
  // A new number starts the chat component from scratch.
  const [chat, setChat] = useState({ key: 0, start });
  const threads = useLoad(api.threads);
  const [current, setCurrent] = useState(start.threadId);
  const [deleting, setDeleting] = useState(false);

  function open(next: Start) {
    setCurrent(next.threadId);
    setChat(({ key }) => ({ key: key + 1, start: next }));
    setUrl(next.threadId);
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Ask your documents</h1>
        {current && (
          <Button variant="outline" onClick={() => open({})}>
            <Plus aria-hidden className="size-5" /> New chat
          </Button>
        )}
      </div>
      {threads.data && threads.data.length > 0 && (
        <div className="mt-4 flex gap-2">
          <select
            aria-label="Earlier chats"
            className={selectClass}
            value={current ?? ""}
            onChange={(e) => open({ threadId: e.target.value || undefined })}
          >
            <option value="">{current ? "New chat" : "Earlier chats"}</option>
            {threads.data.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          {current && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete this chat"
              onClick={() => setDeleting(true)}
            >
              <Trash2 aria-hidden className="size-5" />
            </Button>
          )}
        </div>
      )}
      <Chat
        key={chat.key}
        start={chat.start}
        onAsked={async (thread) => {
          setCurrent(thread.id);
          setUrl(thread.id);
          await threads.reload();
        }}
      />
      <ConfirmDelete
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete this chat?"
        description="The questions and answers will be deleted. Your documents stay."
        confirmLabel="Delete chat"
        onConfirm={async () => {
          await api.deleteThread(current!);
          setDeleting(false);
          open({});
          await threads.reload();
        }}
      />
    </div>
  );
}

/** Keeps the address in step with the chat, so a page refresh opens it again. */
const setUrl = (threadId?: string) =>
  window.history.replaceState(null, "", threadId ? `/ask?thread=${threadId}` : "/ask");

function Chat({ start, onAsked }: { start: Start; onAsked: (thread: Thread) => Promise<void> }) {
  const { config } = useMe();
  const { data, setData, error, reload } = useLoad(async () => {
    const thread = start.threadId
      ? (await api.threads()).find((t) => t.id === start.threadId)
      : undefined;
    const documentId = thread?.documentId ?? start.documentId;
    const [messages, document] = await Promise.all([
      start.threadId ? api.messages(start.threadId) : [],
      documentId ? api.document(documentId) : undefined,
    ]);
    return { thread, messages, document };
  });
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState<string>();
  const { busy, error: askError, run } = useAction();
  const end = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  function ask(text: string) {
    if (!data || !text.trim()) return;
    setAsking(text);
    setQuestion("");
    void run(async () => {
      try {
        const thread = data.thread ?? (await api.createThread(data.document?.id ?? null));
        // Remember the chat at once, so a second try does not create another one.
        setData((d) => d && { ...d, thread });
        const added = await api.ask(thread.id, text.trim());
        setData((d) => d && { ...d, messages: [...d.messages, ...added] });
        await onAsked(thread);
      } catch (e) {
        setQuestion(text);
        throw e;
      } finally {
        setAsking(undefined);
      }
    });
  }

  // A question typed on the home page is asked right away, but only once.
  useEffect(() => {
    if (!data || !start.question || started.current) return;
    started.current = true;
    ask(start.question);
  });
  const count = data?.messages.length ?? 0;
  useEffect(() => {
    if (count > 0 || asking) end.current?.scrollIntoView({ block: "end" });
  }, [count, asking]);

  if (!data) return <Loading error={error} onRetry={() => void reload()} />;
  const isEmpty = count === 0 && !asking;

  return (
    <>
      {data.document && (
        <p className="bg-secondary mt-4 flex items-center gap-2 rounded-lg px-4 py-3">
          <FileText aria-hidden className="size-5 shrink-0" />
          <span className="min-w-0 truncate">
            Only about: <strong>{data.document.title}</strong>
          </span>
        </p>
      )}
      {isEmpty && (
        <div className="mt-6">
          <p className="text-lg">
            Answers come only from your own documents, and always show where they were found.
          </p>
          {!config.aiEnabled && (
            <p className="text-muted-foreground mt-2">
              Basic search is on. Use words that are in the document, such as “due date”.
            </p>
          )}
          {!data.document && (
            <div className="mt-4 flex flex-wrap gap-2">
              {EXAMPLES.map((example) => (
                <Button key={example} variant="secondary" onClick={() => ask(example)}>
                  {example}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
      <ol className="mt-6 space-y-5" aria-live="polite">
        {data.messages.map((m) => (
          <Bubble key={m.id} message={m} />
        ))}
        {asking && (
          <>
            <Question>{asking}</Question>
            <li role="status">Looking in your documents…</li>
          </>
        )}
      </ol>
      <form
        className="bg-background sticky bottom-14 mt-4 pt-2 pb-4 md:bottom-0"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          ask(question);
        }}
      >
        <ErrorText>{askError}</ErrorText>
        <div className="flex items-end gap-2">
          <textarea
            aria-label="Your question"
            placeholder="Type your question"
            rows={2}
            maxLength={500}
            className={textareaClass}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (!busy) ask(question);
            }}
          />
          <Button type="submit" size="icon" aria-label="Send" disabled={busy || !question.trim()}>
            <SendHorizontal aria-hidden className="size-5" />
          </Button>
        </div>
      </form>
      <div ref={end} />
    </>
  );
}

const Question = ({ children }: { children: string }) => (
  <li className="bg-primary text-primary-foreground ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2.5 text-lg break-words whitespace-pre-wrap">
    {children}
  </li>
);

function Bubble({ message }: { message: Message }) {
  if (message.role === "user") return <Question>{message.content}</Question>;
  return (
    <li className="bg-card max-w-[95%] rounded-2xl rounded-bl-sm border p-4 shadow-xs">
      <p className="text-lg break-words whitespace-pre-wrap">{message.content}</p>
      {message.status === "answered" && !message.confirmed && (
        <p className="bg-marigold-soft mt-3 flex gap-2 rounded-lg p-3">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          You have not checked this fact yet. Open the source and confirm it.
        </p>
      )}
      {message.citations.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label="Sources">
          {message.citations.map((c, i) => (
            <li key={i}>
              <Link
                href={`/documents/${c.documentId}${c.page ? `?page=${c.page}` : ""}`}
                className="hover:bg-secondary focus-visible:ring-ring block rounded-lg border px-3 py-2 outline-none focus-visible:ring-3"
              >
                <span className="flex items-center gap-2 font-medium">
                  <FileText aria-hidden className="size-4 shrink-0" />
                  <span className="min-w-0 truncate">{c.documentTitle}</span>
                  {c.page && <span className="shrink-0">page {c.page}</span>}
                </span>
                <span className="text-muted-foreground line-clamp-3 break-words">
                  “{c.snippet}”
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
