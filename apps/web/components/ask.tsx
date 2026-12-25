"use client";

import {
  dateIn,
  detectLanguage,
  upcomingDate,
  type Citation,
  type Message,
  type Thread,
} from "@documind/shared";
import {
  Check,
  Copy,
  FileText,
  Mic,
  Plus,
  SearchX,
  SendHorizontal,
  Share2,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  Volume2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useDictation, useReadAloud } from "@/lib/speech";
import { suggestQuestions } from "@/lib/suggestions";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { ConfirmDelete } from "./confirm-delete";
import { ErrorText, selectClass, textareaClass } from "./form";
import { Loading } from "./loading";
import { AddReminderButton } from "./reminders";
import { Button } from "./ui/button";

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
        onOpen={open}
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

function Chat(props: {
  start: Start;
  onOpen: (next: Start) => void;
  onAsked: (thread: Thread) => Promise<void>;
}) {
  const { start, onOpen, onAsked } = props;
  const { me, config } = useMe();
  const { data, setData, error, reload } = useLoad(async () => {
    const thread = start.threadId
      ? (await api.threads()).find((t) => t.id === start.threadId)
      : undefined;
    const documentId = thread?.documentId ?? start.documentId;
    const [messages, document, documents] = await Promise.all([
      start.threadId ? api.messages(start.threadId) : [],
      documentId ? api.document(documentId) : undefined,
      // Only a new chat offers a choice of documents and questions.
      start.threadId ? [] : api.documents({ limit: 100 }).then((list) => list.documents),
    ]);
    return { thread, messages, document, documents };
  });
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState<string>();
  const [newest, setNewest] = useState<string>();
  const { busy, error: askError, run } = useAction();
  const dictation = useDictation(me.language, (text) => setQuestion(text.slice(0, 500)));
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
        setNewest(added.at(-1)?.id);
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
  const ready = data.documents.filter((d) => d.status === "ready");

  return (
    <>
      {data.document && !isEmpty && (
        <p className="bg-secondary mt-4 flex items-center gap-2 rounded-lg px-4 py-3">
          <FileText aria-hidden className="size-5 shrink-0" />
          <span className="min-w-0 truncate">
            Only about: <strong>{data.document.title}</strong>
          </span>
        </p>
      )}
      {isEmpty && (
        <section className="surface mt-6 p-5 sm:p-6">
          <p className="text-lg">
            Answers come only from your own documents, and always show where they were found.
          </p>
          {!config.aiEnabled && (
            <p className="text-muted-foreground mt-2">
              Basic search is on. Use words that are in the document, such as “due date”.
            </p>
          )}
          {ready.length > 0 ? (
            <>
              <label className="mt-5 block">
                <span className="mb-2 block font-medium">Look in</span>
                <select
                  className={selectClass}
                  value={data.document?.id ?? ""}
                  onChange={(e) => onOpen({ documentId: e.target.value || undefined })}
                >
                  <option value="">All documents</option>
                  {/* An older document, opened from its own page, may not be in the list. */}
                  {data.document && !ready.some((d) => d.id === data.document?.id) && (
                    <option value={data.document.id}>{data.document.title}</option>
                  )}
                  {ready.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
              </label>
              <h2 className="mt-5 flex items-center gap-2 font-medium">
                <Sparkles aria-hidden className="text-primary size-5" /> You could ask
              </h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {suggestQuestions(data.document ? [data.document] : ready).map((example) => (
                  <Button
                    key={example}
                    variant="secondary"
                    className="h-auto min-h-11 py-2 text-left whitespace-normal"
                    onClick={() => ask(example)}
                  >
                    {example}
                  </Button>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-4">
              There is nothing to search yet.{" "}
              <Link href="/home" className="font-medium underline">
                Add your first document
              </Link>
            </p>
          )}
        </section>
      )}
      <ol className="mt-6 space-y-5" aria-live="polite">
        {data.messages.map((m, i) => (
          <Bubble
            key={m.id}
            message={m}
            isNew={m.id === newest}
            onAskEverywhere={
              data.document && data.messages[i - 1]
                ? () => onOpen({ question: data.messages[i - 1]!.content })
                : undefined
            }
          />
        ))}
        {asking && (
          <>
            <Question isNew>{asking}</Question>
            <li role="status" className="flex items-center gap-3">
              <span aria-hidden className="flex gap-1">
                {[0, 200, 400].map((delay) => (
                  <span
                    key={delay}
                    className="bg-primary animate-dot size-2 rounded-full"
                    style={{ animationDelay: `${delay}ms` }}
                  />
                ))}
              </span>
              Looking in your documents…
            </li>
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
        <ErrorText>{askError ?? dictation.error}</ErrorText>
        {dictation.listening && (
          <p role="status" className="pb-2 font-medium">
            Listening… speak your question, then check the text and send it.
          </p>
        )}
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
          {dictation.supported && (
            <Button
              type="button"
              size="icon"
              variant={dictation.listening ? "default" : "outline"}
              aria-label={dictation.listening ? "Stop listening" : "Ask by voice"}
              className={cn(dictation.listening && "animate-listen")}
              disabled={busy}
              onClick={dictation.toggle}
            >
              {dictation.listening ? (
                <Square aria-hidden className="size-4 fill-current" />
              ) : (
                <Mic aria-hidden className="size-5" />
              )}
            </Button>
          )}
          <Button type="submit" size="icon" aria-label="Send" disabled={busy || !question.trim()}>
            <SendHorizontal aria-hidden className="size-5" />
          </Button>
        </div>
      </form>
      <div ref={end} />
    </>
  );
}

const arriving = "animate-in fade-in slide-in-from-bottom-3 duration-300";

const Question = ({ children, isNew }: { children: string; isNew?: boolean }) => (
  <li
    className={cn(
      "bg-primary text-primary-foreground ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2.5 text-lg break-words whitespace-pre-wrap",
      isNew && arriving,
    )}
  >
    {children}
  </li>
);

function Bubble(props: { message: Message; isNew: boolean; onAskEverywhere?: () => void }) {
  const { message } = props;
  if (message.role === "user") return <Question>{message.content}</Question>;
  return (
    <li className={cn("surface max-w-[95%] rounded-bl-sm p-4", props.isNew && arriving)}>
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
      {message.status === "answered" && <AnswerActions message={message} />}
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
    </li>
  );
}

const sourceLine = (c: Citation) => `${c.documentTitle}${c.page ? `, page ${c.page}` : ""}`;

/** What can be done with an answer: a reminder, listening to it, copying and sharing it. */
function AnswerActions({ message }: { message: Message }) {
  const { me } = useMe();
  const { content, citations } = message;
  const voice = useReadAloud(content, detectLanguage(content));
  const [note, setNote] = useState<string>();
  const dueOn = upcomingDate(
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
    <div className="mt-3 flex flex-wrap items-center gap-1">
      {dueOn && (
        <AddReminderButton
          label="Remind me"
          initial={{ title: (citations[0]?.documentTitle ?? "").slice(0, 120), dueOn }}
          onAdded={async () => setNote("Reminder saved. You can see it on Home.")}
        />
      )}
      {voice.supported && (
        <Button variant="ghost" className="px-3" onClick={voice.toggle}>
          {voice.speaking ? (
            <Square aria-hidden className="size-4 fill-current" />
          ) : (
            <Volume2 aria-hidden className="size-5" />
          )}
          {voice.speaking ? "Stop" : "Listen"}
        </Button>
      )}
      <Button variant="ghost" className="px-3" onClick={copy}>
        {note === "Copied." ? (
          <Check aria-hidden className="size-5" />
        ) : (
          <Copy aria-hidden className="size-5" />
        )}
        Copy
      </Button>
      {typeof navigator.share === "function" && (
        <Button variant="ghost" className="px-3" onClick={share}>
          <Share2 aria-hidden className="size-5" /> Share
        </Button>
      )}
      {note && (
        <p role="status" className="text-muted-foreground basis-full">
          {note}
        </p>
      )}
    </div>
  );
}
