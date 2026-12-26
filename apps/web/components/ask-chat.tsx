"use client";

import { idKindIn, type AskEvent, type Thread } from "@documind/shared";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  FileSearch,
  IdCard,
  LoaderCircle,
  Mic,
  Paperclip,
  Pencil,
  ShieldCheck,
  Square,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiRequestError } from "@/lib/api";
import { useDictation } from "@/lib/speech";
import { suggestQuestions } from "@/lib/suggestions";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { Answer, Mark, Question } from "./ask-answer";
import { isWorking } from "./document-card";
import { ErrorText } from "./form";
import { Loading } from "./loading";
import { LogoMark } from "./logo";
import { Button } from "./ui/button";
import { UploadDialog } from "./upload-button";

/** The messages and the box to type in share one readable column in the middle. */
const column = "mx-auto w-full max-w-3xl px-5";

export interface Start {
  threadId?: string;
  documentId?: string;
  question?: string;
}

const IDEAS = [
  { icon: IdCard, title: "Find a number", question: "What is my PAN number?" },
  { icon: CalendarClock, title: "Check a date", question: "Which dates are coming up?" },
  { icon: ShieldCheck, title: "Understand a policy", question: "What does the health insurance cover?" }, // prettier-ignore
  { icon: FileSearch, title: "Find a paper", question: "Which ID cards do I have?" },
];

const progressText = (progress?: AskEvent) =>
  progress?.type === "reading" && progress.documents.length > 0
    ? `Reading ${progress.documents.join(", ")}…`
    : "Searching your documents…";

export function Chat(props: {
  start: Start;
  onOpen: (next: Start) => void;
  onAsked: (thread: Thread) => Promise<void>;
  /** The chat was deleted, for example on another device. */
  onGone: () => void;
}) {
  const { start, onOpen, onAsked, onGone } = props;
  const { me, config } = useMe();
  const { data, setData, error, reload } = useLoad(
    async () => {
      const thread = start.threadId
        ? await api.thread(start.threadId).catch((e: unknown) => {
            if (!(e instanceof ApiRequestError && [400, 404].includes(e.status))) throw e;
            onGone();
            return undefined;
          })
        : undefined;
      const documentId = thread?.documentId ?? start.documentId;
      const [messages, document] = await Promise.all([
        thread ? api.messages(thread.id) : [],
        documentId ? api.document(documentId) : undefined,
      ]);
      return { thread, messages, document };
    },
    undefined,
    start.threadId && `chat:${start.threadId}`,
  );
  const library = useLoad(
    async () => (await api.documents({ limit: 100 })).documents,
    (documents) => documents.some(isWorking),
    "library",
  );
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState<string>();
  const [progress, setProgress] = useState<AskEvent>();
  const [editing, setEditing] = useState<string>();
  const [newest, setNewest] = useState<string>();
  const [adding, setAdding] = useState(false);
  const { busy, error: askError, run } = useAction();
  const dictation = useDictation(me.language, (text) => setQuestion(text.slice(0, 500)));
  const scroller = useRef<HTMLDivElement>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const started = useRef(false);
  const stop = useRef<AbortController>(undefined);

  // Leaving the page also stops the question.
  useEffect(() => () => stop.current?.abort(), []);

  function ask(text: string, replaces?: string) {
    if (!data || busy || text.trim().length < 2) return;
    const before = data.messages;
    const at = before.findIndex((m) => m.id === replaces);
    const kept = at < 0 ? before : before.slice(0, at);
    const controller = new AbortController();
    stop.current = controller;
    setAsking(text);
    setProgress(undefined);
    setQuestion("");
    setEditing(undefined);
    setData((d) => d && { ...d, messages: kept });
    void run(async () => {
      try {
        const thread = data.thread ?? (await api.createThread(data.document?.id ?? null));
        // Remember the chat at once, so a second try does not create another one.
        setData((d) => d && { ...d, thread });
        const added = await api.ask(
          thread.id,
          { question: text.trim(), replaces },
          setProgress,
          controller.signal,
        );
        setData((d) => d && { ...d, messages: [...kept, ...added] });
        setNewest(added.at(-1)?.id);
        await onAsked(thread);
      } catch (e) {
        setData((d) => d && { ...d, messages: before });
        setQuestion(text);
        setEditing(replaces);
        if (!controller.signal.aborted) throw e;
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
    if (count > 0 || asking) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [count, asking]);
  // The box grows with the text.
  useLayoutEffect(() => {
    if (!input.current) return;
    input.current.style.height = "auto";
    input.current.style.height = `${Math.min(input.current.scrollHeight, 200)}px`;
  }, [question]);

  const { messages, document } = data ?? { messages: [], document: undefined };
  const isEmpty = data && count === 0 && !asking;
  const documents = library.data ?? [];
  const ready = documents.filter((d) => d.status === "ready");
  const reading = documents.filter(isWorking).length;
  const suggestions =
    ready.length > 0 || document ? suggestQuestions(document ? [document] : ready) : [];
  const last = messages.at(-1);
  const asked = new Set(messages.map((m) => m.content));
  const gaveNumber = Boolean(idKindIn(messages.at(-2)?.content ?? ""));
  const followUps =
    last?.status === "answered" && last.citations.length > 0
      ? suggestQuestions(
          last.citations.map(({ docType }) => ({ docType, status: "ready" as const })),
        ).filter((q) => !asked.has(q) && !(gaveNumber && /number\?$/.test(q)))
      : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        className="quiet-scroll min-h-0 flex-1 [scrollbar-gutter:stable_both-edges]"
        onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) =>
          setScrolledUp(scrollHeight - scrollTop - clientHeight > 160)
        }
      >
        <div className={cn(column, "flex min-h-full flex-col pb-8")}>
          {!data && <Loading error={error} onRetry={() => void reload()} />}
          {isEmpty && (
            <section className="my-auto py-6 text-center">
              <LogoMark className="mx-auto mb-5 size-12" />
              <h2 className="text-3xl leading-tight font-semibold">
                What do you want to know{me.name && `, ${me.name.split(" ")[0]}`}?
              </h2>
              <p className="text-muted-foreground mx-auto mt-2 max-w-[52ch]">
                Ask for a number, a date or a detail from anyone’s papers. The answer comes with its
                document, so you can check it.
              </p>
              {!config.aiEnabled && (
                <p className="text-muted-foreground mt-2">
                  Basic search is on. Use words that are in the document, such as “due date”.
                </p>
              )}
              {library.data && ready.length === 0 && !document ? (
                <p className="surface mt-6 p-5">
                  {reading > 0
                    ? "Your document is being read. You can ask in a moment."
                    : "There is nothing to search yet. "}
                  {reading === 0 && (
                    <button
                      type="button"
                      className="cursor-pointer font-medium underline"
                      onClick={() => setAdding(true)}
                    >
                      Add your first document
                    </button>
                  )}
                </p>
              ) : (
                <>
                  {!document && (
                    <ul className="arrive-list mt-8 grid grid-cols-2 gap-3">
                      {IDEAS.map(({ icon: Icon, title, question: idea }) => (
                        <li key={title}>
                          <button
                            type="button"
                            className="surface lift focus-visible:ring-ring flex size-full cursor-pointer flex-col items-start gap-2 p-4 text-left sm:flex-row sm:gap-3 outline-none focus-visible:ring-3"
                            onClick={() => ask(idea)}
                          >
                            <Icon aria-hidden className="text-primary mt-0.5 size-5 shrink-0" />
                            <span>
                              <span className="block font-semibold">{title}</span>
                              <span className="text-muted-foreground">{idea}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {suggestions.length > 0 && (
                    <>
                      <h3 className="text-muted-foreground mt-8 text-sm font-medium">
                        You could ask
                      </h3>
                      <Chips centered questions={suggestions} onAsk={ask} />
                    </>
                  )}
                </>
              )}
            </section>
          )}

          <ol className="mt-4 space-y-8" aria-live="polite" aria-label="Conversation">
            {messages.map((m, i) => {
              const before = messages[i - 1];
              return m.role === "user" ? (
                <Question
                  key={m.id}
                  onEdit={
                    busy
                      ? undefined
                      : () => {
                          setEditing(m.id);
                          setQuestion(m.content);
                          input.current?.focus();
                        }
                  }
                >
                  {m.content}
                </Question>
              ) : (
                <Answer
                  key={m.id}
                  message={m}
                  isNew={m.id === newest}
                  onAgain={
                    m === last && before && !busy ? () => ask(before.content, before.id) : undefined
                  }
                  onAskEverywhere={
                    document && before ? () => onOpen({ question: before.content }) : undefined
                  }
                />
              );
            })}
            {asking && (
              <>
                <Question isNew>{asking}</Question>
                <li role="status" className="flex items-center gap-3">
                  <Mark />
                  <span aria-hidden className="flex shrink-0 gap-1">
                    {[0, 200, 400].map((delay) => (
                      <span
                        key={delay}
                        className="bg-primary animate-dot size-2 rounded-full"
                        style={{ animationDelay: `${delay}ms` }}
                      />
                    ))}
                  </span>
                  <span className="line-clamp-2 min-w-0">{progressText(progress)}</span>
                </li>
              </>
            )}
          </ol>
          {!asking && followUps.length > 0 && (
            <div className="sm:pl-11">
              <Chips questions={followUps.slice(0, 3)} onAsk={ask} />
            </div>
          )}
        </div>
      </div>

      <form
        className={cn(column, "relative shrink-0 pb-3")}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          ask(question, editing);
        }}
      >
        {/* Messages fade out before they reach the box. */}
        <div
          aria-hidden
          className="from-background pointer-events-none absolute inset-x-0 bottom-full h-8 bg-linear-to-t to-transparent"
        />
        {scrolledUp && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Go to the newest message"
            className="bg-card animate-in fade-in absolute bottom-full left-1/2 mb-3 -translate-x-1/2 rounded-full shadow-md"
            onClick={() =>
              scroller.current?.scrollTo({
                top: scroller.current.scrollHeight,
                behavior: "smooth",
              })
            }
          >
            <ArrowDown aria-hidden className="size-5" />
          </Button>
        )}
        <ErrorText>{askError ?? dictation.error}</ErrorText>
        {dictation.listening && (
          <p role="status" className="pb-2 font-medium">
            Listening… speak your question, then check the text and send it.
          </p>
        )}
        {reading > 0 && (
          <p role="status" className="text-muted-foreground flex items-center gap-2 pb-2">
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            Reading {reading === 1 ? "a new document" : `${reading} new documents`}. You can ask
            about it when this is done.
          </p>
        )}
        {editing && (
          <p className="flex items-center gap-2 pb-1 font-medium">
            <Pencil aria-hidden className="size-4" /> Editing. Later messages will be replaced.
            <Button
              variant="ghost"
              size="icon"
              aria-label="Cancel editing"
              onClick={() => {
                setEditing(undefined);
                setQuestion("");
              }}
            >
              <X aria-hidden className="size-4" />
            </Button>
          </p>
        )}
        <div className="bg-card focus-within:border-ring rounded-[1.75rem] border p-2 shadow-lg shadow-black/5 transition-colors">
          <textarea
            ref={input}
            aria-label="Your question"
            placeholder="Ask about any document"
            rows={1}
            maxLength={500}
            className="block w-full resize-none quiet-scroll bg-transparent px-3.5 py-2 text-lg outline-none"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              ask(question, editing);
            }}
          />
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Add a document"
              className="rounded-full"
              title="Add a document"
              onClick={() => setAdding(true)}
            >
              <Paperclip aria-hidden className="size-5" />
            </Button>
            <select
              aria-label="Look in"
              title="Look in"
              className="hover:bg-muted focus-visible:ring-ring bg-card h-11 max-w-56 min-w-0 flex-1 cursor-pointer text-muted-foreground truncate rounded-full px-3 font-medium outline-none focus-visible:ring-3 sm:flex-none"
              disabled={busy}
              value={document?.id ?? ""}
              // A chat keeps to what it was started with, so another choice starts a new one.
              onChange={(e) => onOpen({ documentId: e.target.value || undefined })}
            >
              <option value="">All documents</option>
              {/* An older document, opened from its own page, may not be in the list. */}
              {document && !ready.some((d) => d.id === document?.id) && (
                <option value={document.id}>{document.title}</option>
              )}
              {ready.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
            <span className="ml-auto" />
            {dictation.supported && (
              <Button
                type="button"
                size="icon"
                variant={dictation.listening ? "default" : "ghost"}
                aria-label={dictation.listening ? "Stop listening" : "Ask by voice"}
                className={cn("rounded-full", dictation.listening && "animate-listen")}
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
            {asking ? (
              <Button
                key="stop"
                type="button"
                size="icon"
                className="rounded-full"
                aria-label="Stop"
                onClick={() => stop.current?.abort()}
              >
                <Square aria-hidden className="size-4 fill-current" />
              </Button>
            ) : (
              <Button
                key="send"
                type="submit"
                size="icon"
                className="rounded-full"
                aria-label="Send"
                disabled={!data || busy || question.trim().length < 2}
              >
                <ArrowUp aria-hidden className="size-5" />
              </Button>
            )}
          </div>
        </div>
        <p className="text-muted-foreground mt-2 text-center text-xs max-sm:hidden">
          Answers can be wrong. Check important details in the document.{" "}
          <Link href="/privacy" className="underline">
            How we handle your data
          </Link>
        </p>
      </form>
      <UploadDialog open={adding} onOpenChange={setAdding} onAdded={() => void library.reload()} />
    </div>
  );
}

const Chips = (props: {
  questions: string[];
  centered?: boolean;
  onAsk: (question: string) => void;
}) => (
  <div className={cn("mt-3 flex flex-wrap gap-2", props.centered && "justify-center")}>
    {props.questions.map((question) => (
      <Button
        key={question}
        variant="outline"
        className="bg-card h-auto min-h-11 rounded-full py-2 text-left whitespace-normal"
        onClick={() => props.onAsk(question)}
      >
        {question}
      </Button>
    ))}
  </div>
);
