"use client";

import { daysBetween, type Reminder } from "@documind/shared";
import { ChevronRight, ListChecks } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/use-load";
import { useMe } from "./app-shell";
import { DocumentCard, documentGrid, isWorking } from "./document-card";
import { Loading } from "./loading";
import { AddReminderButton, ReminderItem } from "./reminders";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { AddDocumentButton, UploadDialog } from "./upload-button";

export function Home() {
  const { me } = useMe();
  const [adding, setAdding] = useState(false);
  const { data, error, reload } = useLoad(
    async () => {
      const [radar, recent] = await Promise.all([api.radar(), api.documents({ limit: 6 })]);
      return { radar, documents: recent.documents };
    },
    ({ documents }) => documents.some(isWorking),
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-muted-foreground text-lg">Namaste{me.name && `, ${me.name}`}</p>
          <h1 className="text-3xl font-semibold">What is coming up</h1>
        </div>
        {data && data.documents.length > 0 && <AddDocumentButton onClick={() => setAdding(true)} />}
      </div>
      <UploadDialog open={adding} onOpenChange={setAdding} onAdded={() => void reload()} />

      {!data ? (
        <Loading error={error} onRetry={() => void reload()} />
      ) : (
        <>
          {data.documents.length > 0 ? (
            <AskBox />
          ) : (
            <section className="bg-card mt-8 max-w-2xl rounded-xl border p-6 sm:p-8">
              <h2 className="text-2xl font-semibold">Add your first document</h2>
              <p className="text-muted-foreground mt-1 mb-5">
                Start with something that has a due date, such as an electricity bill or an
                insurance policy. We find the dates and you check them.
              </p>
              <AddDocumentButton size="lg" onClick={() => setAdding(true)} />
            </section>
          )}

          {data.radar.toReview.length > 0 && (
            <section className="bg-marigold-soft mt-8 rounded-xl p-4 sm:p-5">
              <h2 className="flex items-center gap-2 text-xl font-semibold">
                <ListChecks aria-hidden className="size-6" /> Please check what we found
              </h2>
              <ul className="mt-2 divide-y divide-[oklch(0.86_0.07_85)]">
                {data.radar.toReview.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={`/documents/${d.id}`}
                      className="flex min-h-12 items-center justify-between gap-3 hover:underline"
                    >
                      <span className="truncate font-medium">{d.title}</span>
                      <span className="flex shrink-0 items-center">
                        {d.count} to check <ChevronRight aria-hidden className="size-5" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Radar today={data.radar.today} reminders={data.radar.reminders} onChanged={reload} />

          {data.documents.length > 0 && (
            <section className="mt-10">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-2xl font-semibold">Recent documents</h2>
                <Button asChild variant="ghost">
                  <Link href="/folders">All folders</Link>
                </Button>
              </div>
              <ul className={documentGrid}>
                {data.documents.map((d) => (
                  <DocumentCard key={d.id} document={d} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}

function AskBox() {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (question.trim()) router.push(`/ask?q=${encodeURIComponent(question.trim())}`);
  }
  return (
    <form onSubmit={submit} className="mt-6 flex max-w-2xl gap-2">
      <Input
        aria-label="Ask about your documents"
        placeholder="When does the car insurance expire?"
        maxLength={500}
        className="bg-card"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
      />
      <Button type="submit" variant="secondary">
        Ask
      </Button>
    </form>
  );
}

function Radar(props: { today: string; reminders: Reminder[]; onChanged: () => Promise<void> }) {
  const away = (r: Reminder) => daysBetween(props.today, r.dueOn);
  const groups = [
    { title: "Overdue", items: props.reminders.filter((r) => away(r) < 0) },
    { title: "Next 7 days", items: props.reminders.filter((r) => away(r) >= 0 && away(r) <= 7) },
    { title: "Next 90 days", items: props.reminders.filter((r) => away(r) > 7) },
  ].filter((group) => group.items.length > 0);

  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold">Dates to remember</h2>
        <AddReminderButton onAdded={props.onChanged} />
      </div>
      {groups.length === 0 && (
        <p className="text-muted-foreground mt-2">Nothing is due in the next 90 days.</p>
      )}
      {groups.map((group) => (
        <div key={group.title} className="mt-5">
          <h3 className="font-medium">{group.title}</h3>
          <ul className="mt-2 grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
            {group.items.map((r) => (
              <ReminderItem key={r.id} reminder={r} showDocument onChanged={props.onChanged} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
