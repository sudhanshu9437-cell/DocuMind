"use client";

import {
  dateIn,
  daysBetween,
  formatDate,
  type CreateFolder,
  type Folder,
  type FolderKind,
} from "@documind/shared";
import {
  CalendarClock,
  Files,
  MoreVertical,
  Pencil,
  Plus,
  Star,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { ConfirmDelete } from "./confirm-delete";
import { DocumentList, SearchBar, useSearch } from "./document-list";
import { countLabel, KINDS } from "./folder-kinds";
import { ErrorText, selectClass } from "./form";
import { Loading } from "./loading";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

const SUGGESTIONS: CreateFolder[] = [
  { name: "Papa", kind: "person" },
  { name: "Maa", kind: "person" },
  { name: "Me", kind: "person" },
  { name: "Car", kind: "asset" },
];

type Sort = "added" | "name" | "documents" | "due";

export function Folders() {
  const { me } = useMe();
  const { data, setData, error, reload } = useLoad(api.folderOverview, undefined, "folders");
  const [editing, setEditing] = useState<Folder | "new">();
  const [deleting, setDeleting] = useState<Folder>();
  const [kind, setKind] = useState<FolderKind>();
  const [sort, setSort] = useState<Sort>("added");
  const { text, setText, query } = useSearch();
  const suggestion = useAction();
  const folders = data?.folders;
  const today = dateIn(me.timezone);

  const add = (folder: Folder) => setData((d) => d && { ...d, folders: [...d.folders, folder] });

  const shown = (folders ?? [])
    .filter((f) => (!kind || f.kind === kind) && f.name.toLowerCase().includes(query.toLowerCase()))
    .toSorted((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "documents") return b.documentCount - a.documentCount;
      if (sort === "due") {
        return (a.nextDue?.dueOn ?? "9999").localeCompare(b.nextDue?.dueOn ?? "9999");
      }
      return 0; // the server sends them in the order they were made
    });
  const total =
    (folders ?? []).reduce((sum, f) => sum + f.documentCount, 0) + (data?.unfiledCount ?? 0);
  const kinds = (Object.keys(KINDS) as FolderKind[]).filter((k) =>
    folders?.some((f) => f.kind === k),
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Family folders</h1>
          {folders && folders.length > 0 && (
            <p className="text-muted-foreground mt-1">
              {folders.length} {folders.length === 1 ? "folder" : "folders"},{" "}
              {total === 1 ? "1 document" : `${total} documents`}
            </p>
          )}
        </div>
        {folders && folders.length > 0 && (
          <Button onClick={() => setEditing("new")}>
            <Plus aria-hidden className="size-5" /> New folder
          </Button>
        )}
      </div>

      {!data && <Loading error={error} onRetry={() => void reload()} />}

      {data && (total > 0 || data.folders.length > 0) && (
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <SearchBar label="Search folders and documents" value={text} onChange={setText} />
          {data.folders.length > 1 && (
            <select
              aria-label="Sort folders"
              className={cn(selectClass, "h-12 rounded-xl sm:w-52")}
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
            >
              <option value="added">Order added</option>
              <option value="name">Name</option>
              <option value="documents">Most documents</option>
              <option value="due">Next due date</option>
            </select>
          )}
        </div>
      )}
      {kinds.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Kind of folder">
          {[undefined, ...kinds].map((value) => (
            <Button
              key={value ?? "all"}
              variant={kind === value ? "default" : "outline"}
              className="rounded-full"
              aria-pressed={kind === value}
              onClick={() => setKind(value)}
            >
              {value ? KINDS[value].plural : "All"}
            </Button>
          ))}
        </div>
      )}

      {folders?.length === 0 && (
        <section className="surface mt-8 max-w-2xl p-6 sm:p-8">
          <h2 className="text-2xl font-semibold">Whose papers do you look after?</h2>
          <p className="text-muted-foreground mt-1">
            Make a folder for each person or thing. Tap one to add it.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {SUGGESTIONS.map((input) => (
              <Button
                key={input.name}
                variant="secondary"
                disabled={suggestion.busy}
                onClick={() => suggestion.run(async () => add(await api.createFolder(input)))}
              >
                <Plus aria-hidden className="size-5" /> {input.name}
              </Button>
            ))}
            <Button variant="outline" onClick={() => setEditing("new")}>
              Another name
            </Button>
          </div>
          <div className="mt-3">
            <ErrorText>{suggestion.error}</ErrorText>
          </div>
        </section>
      )}

      {data && (
        <ul className="arrive-list mt-8 grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
          {!query && !kind && (data.unfiledCount > 0 || data.folders.length > 0) && (
            <>
              <CollectionCard
                href="/folders/none"
                icon={Files}
                iconClass="text-muted-foreground"
                name="Documents without a folder"
                count={data.unfiledCount}
              />
              <CollectionCard
                href="/folders/starred"
                icon={Star}
                iconClass="fill-marigold text-marigold"
                name="Starred documents"
                count={data.starredCount}
              />
            </>
          )}
          {shown.map((folder) => (
            <FolderCard
              key={folder.id}
              folder={folder}
              today={today}
              onRename={() => setEditing(folder)}
              onDelete={() => setDeleting(folder)}
            />
          ))}
        </ul>
      )}

      {query && (
        <section className="mt-8">
          <h2 className="text-2xl font-semibold">Documents</h2>
          <DocumentList
            filter={{ q: query }}
            empty={
              <p className="text-muted-foreground">
                No document matches “{query}”. Try a name, a type or a word from the paper.
              </p>
            }
          />
        </section>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(undefined)}>
        <DialogContent className="p-6 text-base">
          {editing && (
            <FolderForm
              folder={editing === "new" ? undefined : editing}
              onSaved={(saved) => {
                if (editing === "new") add(saved);
                else
                  setData(
                    (d) =>
                      d && { ...d, folders: d.folders.map((f) => (f.id === saved.id ? saved : f)) },
                  );
                setEditing(undefined);
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      {deleting && (
        <ConfirmDelete
          open
          onOpenChange={() => setDeleting(undefined)}
          title={`Delete “${deleting.name}”?`}
          description="Its documents are kept. You will find them under “Documents without a folder”."
          confirmLabel="Delete folder"
          onConfirm={async () => {
            await api.deleteFolder(deleting.id);
            setDeleting(undefined);
            await reload();
          }}
        />
      )}
    </>
  );
}

/** Documents that belong together without being a folder. */
function CollectionCard(props: {
  href: string;
  icon: LucideIcon;
  iconClass: string;
  name: string;
  count: number;
}) {
  return (
    <li>
      <Link
        href={props.href}
        className="hover:border-primary hover:bg-secondary/50 focus-visible:ring-ring flex h-full min-h-32 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed p-5 text-center transition-colors outline-none focus-visible:ring-3"
      >
        <props.icon aria-hidden className={cn("size-7", props.iconClass)} />
        <span className="text-lg font-semibold">{props.name}</span>
        <span className="text-muted-foreground">{countLabel(props.count)}</span>
      </Link>
    </li>
  );
}

/** Looks like a paper folder: the newest papers stick out and rise when it is pointed at. */
function FolderCard(props: {
  folder: Folder;
  today: string;
  onRename: () => void;
  onDelete: () => void;
}) {
  const { name, kind, documentCount, thumbnails, nextDue } = props.folder;
  const { label, icon: Icon, back, chip } = KINDS[kind];
  const away = nextDue && daysBetween(props.today, nextDue.dueOn);
  return (
    <li className="group relative">
      <div aria-hidden className="relative h-26">
        <span className={cn("absolute top-3 left-0 h-12 w-28 rounded-t-xl", back)} />
        <span className={cn("absolute inset-x-0 top-7 -bottom-6 rounded-t-2xl", back)} />
        <div className="absolute inset-x-6 top-0 flex h-32 justify-center">
          {thumbnails.length === 0 && <span className="mt-9 h-20 w-3/5 rounded-t-md bg-white/25" />}
          {thumbnails.map((url, i) => (
            <img
              decoding="async"
              key={i}
              src={url}
              alt=""
              className={cn(
                "mt-5 -ml-5 h-28 w-22 rounded-md border bg-white object-cover object-top shadow-md transition-transform duration-300 first:ml-0 group-hover:-translate-y-2",
                ["-rotate-5", "rotate-2", "rotate-6"][i],
              )}
            />
          ))}
        </div>
      </div>
      <div className="surface group-hover:border-primary relative flex min-h-32 items-start gap-3 p-4 pr-1.5 transition-colors">
        <span className={cn("mt-1 grid size-10 shrink-0 place-items-center rounded-xl", chip)}>
          <Icon aria-hidden className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl leading-snug font-semibold break-words">
            <Link
              href={`/folders/${props.folder.id}`}
              className="focus-visible:ring-ring rounded-lg outline-none after:absolute after:inset-0 focus-visible:ring-3"
            >
              {name}
            </Link>
          </h2>
          <p className="text-muted-foreground">
            {label}, {countLabel(documentCount).toLowerCase()}
          </p>
          {nextDue && away !== null && (
            <p
              className={cn(
                "mt-2 flex w-fit max-w-full items-center gap-1.5 rounded-md px-2 py-0.5 text-sm font-medium",
                away <= 7 ? "bg-marigold-soft" : "bg-muted",
              )}
            >
              <CalendarClock aria-hidden className="size-4 shrink-0" />
              <span className="truncate">
                {away < 0 ? "Overdue" : formatDate(nextDue.dueOn)}: {nextDue.title}
              </span>
            </p>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Options for ${name}`}
              className="relative z-1 -mt-0.5"
            >
              <MoreVertical aria-hidden className="size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-40">
            <DropdownMenuItem className="min-h-11 text-base" onSelect={props.onRename}>
              <Pencil aria-hidden /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem
              className="min-h-11 text-base"
              variant="destructive"
              onSelect={props.onDelete}
            >
              <Trash2 aria-hidden /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}

function FolderForm({ folder, onSaved }: { folder?: Folder; onSaved: (folder: Folder) => void }) {
  const [name, setName] = useState(folder?.name ?? "");
  const [kind, setKind] = useState<FolderKind>(folder?.kind ?? "person");
  const { busy, error, run, clear } = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      onSaved(
        folder
          ? await api.updateFolder(folder.id, { name, kind })
          : await api.createFolder({ name, kind }),
      );
    });
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle className="text-2xl font-semibold">
          {folder ? "Edit folder" : "New folder"}
        </DialogTitle>
        <DialogDescription className="text-base">
          One folder for each person or thing works best.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <Label htmlFor="folder-name" className="text-base">
          Folder name
        </Label>
        <Input
          id="folder-name"
          required
          maxLength={60}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            clear();
          }}
        />
      </div>
      <fieldset>
        <legend className="mb-2 font-medium">What is it for?</legend>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(KINDS) as FolderKind[]).map((value) => {
            const { label, icon: Icon } = KINDS[value];
            return (
              <label
                key={value}
                className="has-checked:border-primary has-checked:bg-secondary has-focus-visible:ring-ring/50 flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border p-2 text-center leading-tight has-focus-visible:ring-3"
              >
                <input
                  type="radio"
                  name="kind"
                  className="sr-only"
                  checked={kind === value}
                  onChange={() => setKind(value)}
                />
                <Icon aria-hidden className="size-6" />
                {label}
              </label>
            );
          })}
        </div>
      </fieldset>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" size="lg" disabled={busy} className="w-full">
        {busy ? "Saving…" : folder ? "Save changes" : "Create folder"}
      </Button>
    </form>
  );
}
