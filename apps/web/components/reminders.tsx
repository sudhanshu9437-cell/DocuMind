"use client";

import {
  dateIn,
  daysBetween,
  formatDate,
  RECURRENCE_LABELS,
  type Recurrence,
  type Reminder,
} from "@documind/shared";
import { BellPlus, Check, MoreVertical } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { ErrorText, selectClass } from "./form";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

function relativeDay(days: number) {
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return days > 0 ? `In ${days} days` : days === -1 ? "Yesterday" : `${-days} days ago`;
}

/** One reminder with everything that can be done with it. */
export function ReminderItem(props: {
  reminder: Reminder;
  showDocument?: boolean;
  onChanged: () => Promise<void>;
}) {
  const { reminder: r, onChanged } = props;
  const { me } = useMe();
  const { busy, error, run } = useAction();
  const [editing, setEditing] = useState(false);
  const days = daysBetween(dateIn(me.timezone), r.dueOn);
  const update = (input: Parameters<typeof api.updateReminder>[1]) =>
    run(async () => {
      await api.updateReminder(r.id, input);
      await onChanged();
    });
  const remove = () =>
    run(async () => {
      await api.deleteReminder(r.id);
      await onChanged();
    });
  const nextEmail =
    r.remindAt &&
    new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      timeZone: me.timezone,
    }).format(new Date(r.remindAt));

  return (
    <li className="surface flex gap-4 p-4">
      <DateBlock iso={r.dueOn} urgent={days <= 7 && r.status !== "done"} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-lg leading-snug font-semibold break-words">{r.title}</h3>
            <p className={cn(days < 0 && r.status !== "done" && "text-destructive font-medium")}>
              {r.status === "done" ? "Done" : relativeDay(days)}
              {r.recurrence !== "none" && `, ${RECURRENCE_LABELS[r.recurrence].toLowerCase()}`}
            </p>
          </div>
          {r.status !== "suggested" && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`Options for ${r.title}`}>
                  <MoreVertical aria-hidden className="size-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                {r.status !== "done" && (
                  <>
                    {[1, 3, 7].map((n) => (
                      <DropdownMenuItem
                        key={n}
                        className="min-h-11 text-base"
                        onSelect={() => update({ action: "snooze", days: n })}
                      >
                        Remind me in {n === 1 ? "1 day" : n === 7 ? "1 week" : `${n} days`}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuItem
                      className="min-h-11 text-base"
                      onSelect={() => setEditing(true)}
                    >
                      Edit
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuItem
                  className="min-h-11 text-base"
                  variant="destructive"
                  onSelect={remove}
                >
                  Delete reminder
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        {props.showDocument && r.document && (
          <Link
            href={`/documents/${r.document.id}`}
            className="text-muted-foreground inline-flex min-h-11 max-w-full items-center underline"
          >
            <span className="truncate">
              {r.document.folderName ? `${r.document.folderName}: ` : ""}
              {r.document.title}
            </span>
          </Link>
        )}
        {r.status !== "done" && nextEmail && (
          <p className="text-muted-foreground">Next email: {nextEmail}</p>
        )}
        <ErrorText>{error}</ErrorText>
        <div className="mt-2 flex flex-wrap gap-2">
          {r.status === "suggested" && (
            <>
              <Button disabled={busy} onClick={() => update({ action: "schedule" })}>
                <BellPlus aria-hidden className="size-5" /> Remind me
              </Button>
              <Button variant="ghost" disabled={busy} onClick={remove}>
                No, thanks
              </Button>
            </>
          )}
          {["scheduled", "sent", "snoozed"].includes(r.status) && (
            <Button variant="outline" disabled={busy} onClick={() => update({ action: "done" })}>
              <Check aria-hidden className="size-5" /> Mark as done
            </Button>
          )}
        </div>
      </div>
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="p-6 text-base">
          <ReminderForm
            reminder={r}
            onSaved={async () => {
              setEditing(false);
              await onChanged();
            }}
          />
        </DialogContent>
      </Dialog>
    </li>
  );
}

/** Looks like a page of a tear-off calendar. */
function DateBlock({ iso, urgent }: { iso: string; urgent: boolean }) {
  const [day, month, year] = formatDate(iso).split(" ");
  return (
    <time
      dateTime={iso}
      className={cn(
        "h-fit w-16 shrink-0 overflow-hidden rounded-lg border text-center",
        urgent && "border-marigold",
      )}
    >
      <span className={cn("block text-sm font-medium", urgent ? "bg-marigold" : "bg-secondary")}>
        {month}
      </span>
      <span className="block text-2xl leading-tight font-semibold tabular-nums">{day}</span>
      <span className="text-muted-foreground block pb-1 text-sm leading-none">{year}</span>
    </time>
  );
}

export function AddReminderButton(props: {
  onAdded: () => Promise<void>;
  label?: string;
  /** Filled in already, but the user can change it before saving. */
  initial?: { title: string; dueOn: string };
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <BellPlus aria-hidden className="size-5" /> {props.label ?? "Add reminder"}
        </Button>
      </DialogTrigger>
      <DialogContent className="p-6 text-base">
        <ReminderForm
          initial={props.initial}
          onSaved={async () => {
            setOpen(false);
            await props.onAdded();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function ReminderForm(props: {
  reminder?: Reminder;
  initial?: { title: string; dueOn: string };
  onSaved: () => Promise<void>;
}) {
  const initial = props.reminder ?? props.initial;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [dueOn, setDueOn] = useState(initial?.dueOn ?? "");
  const [recurrence, setRecurrence] = useState<Recurrence>(props.reminder?.recurrence ?? "none");
  const { busy, error, run } = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    const input = { title, dueOn, recurrence };
    void run(async () => {
      if (props.reminder) await api.updateReminder(props.reminder.id, { action: "edit", ...input });
      else await api.createReminder(input);
      await props.onSaved();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle className="text-2xl font-semibold">
          {props.reminder ? "Edit reminder" : "New reminder"}
        </DialogTitle>
        <DialogDescription className="text-base">
          We email you 30 days, 7 days and 1 day before the date.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <Label htmlFor="reminder-title" className="text-base">
          What should we remind you about?
        </Label>
        <Input
          id="reminder-title"
          required
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="reminder-date" className="text-base">
            Due date
          </Label>
          <Input
            id="reminder-date"
            type="date"
            required
            value={dueOn}
            onChange={(e) => setDueOn(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="reminder-repeat" className="text-base">
            Repeat
          </Label>
          <select
            id="reminder-repeat"
            className={selectClass}
            value={recurrence}
            onChange={(e) => setRecurrence(e.target.value as Recurrence)}
          >
            {Object.entries(RECURRENCE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" size="lg" disabled={busy} className="w-full">
        {busy ? "Saving…" : "Save reminder"}
      </Button>
    </form>
  );
}
