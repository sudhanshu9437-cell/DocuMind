"use client";

import type { CreateFolder, Folder, FolderKind } from "@documind/shared";
import {
  Car,
  Folder as FolderIcon,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { ConfirmDelete } from "./confirm-delete";
import { ErrorText } from "./form";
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

const KINDS: Record<FolderKind, { label: string; icon: LucideIcon; tab: string }> = {
  person: { label: "Person", icon: UserRound, tab: "bg-primary text-primary-foreground" },
  asset: { label: "Vehicle or home", icon: Car, tab: "bg-[oklch(0.42_0.06_240)] text-white" },
  general: { label: "General", icon: FolderIcon, tab: "bg-[oklch(0.42_0.02_168)] text-white" },
};

const SUGGESTIONS: CreateFolder[] = [
  { name: "Papa", kind: "person" },
  { name: "Maa", kind: "person" },
  { name: "Me", kind: "person" },
  { name: "Car", kind: "asset" },
];

export function Folders() {
  const [folders, setFolders] = useState<Folder[]>();
  const [loadError, setLoadError] = useState<string>();
  const [editing, setEditing] = useState<Folder | "new">();
  const [deleting, setDeleting] = useState<Folder>();
  const suggestion = useAction();

  const load = useCallback(() => {
    api.folders().then(setFolders, (e: unknown) => setLoadError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  const add = (folder: Folder) => setFolders((list = []) => [...list, folder]);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold">Family folders</h1>
        {folders && folders.length > 0 && (
          <Button onClick={() => setEditing("new")}>
            <Plus aria-hidden className="size-5" /> New folder
          </Button>
        )}
      </div>

      {!folders && !loadError && (
        <p role="status" className="mt-8">
          Loading…
        </p>
      )}
      {loadError && (
        <div className="mt-8 space-y-3">
          <ErrorText>{loadError}</ErrorText>
          <Button
            onClick={() => {
              setLoadError(undefined);
              load();
            }}
          >
            Try again
          </Button>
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

      {folders && folders.length > 0 && (
        <ul className="mt-8 grid grid-cols-1 gap-x-5 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
          {folders.map((folder) => (
            <FolderCard
              key={folder.id}
              folder={folder}
              onRename={() => setEditing(folder)}
              onDelete={() => setDeleting(folder)}
            />
          ))}
        </ul>
      )}

      {folders && (
        <Button asChild variant="ghost" className="mt-6 px-0 underline">
          <Link href="/folders/none">Documents without a folder</Link>
        </Button>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(undefined)}>
        <DialogContent className="p-6 text-base">
          {editing && (
            <FolderForm
              folder={editing === "new" ? undefined : editing}
              onSaved={(saved) => {
                if (editing === "new") add(saved);
                else setFolders((list) => list?.map((f) => (f.id === saved.id ? saved : f)));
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
            setFolders((list) => list?.filter((f) => f.id !== deleting.id));
            setDeleting(undefined);
          }}
        />
      )}
    </>
  );
}

/** Looks like a paper folder: a coloured tab on top of a card. */
function FolderCard(props: { folder: Folder; onRename: () => void; onDelete: () => void }) {
  const { name, kind } = props.folder;
  const { label, icon: Icon, tab } = KINDS[kind];
  return (
    <li className="group animate-in fade-in slide-in-from-bottom-2 duration-300">
      <span
        className={cn(
          "ml-4 flex origin-bottom transition-transform duration-200 group-hover:scale-y-110 w-fit items-center gap-1.5 rounded-t-lg px-3 py-1 text-sm font-medium",
          tab,
        )}
      >
        <Icon aria-hidden className="size-4" /> {label}
      </span>
      <div className="surface lift relative flex min-h-28 items-center justify-between gap-2 py-4 pr-2 pl-5">
        <h2 className="min-w-0 flex-1 text-2xl font-semibold break-words">
          <Link
            href={`/folders/${props.folder.id}`}
            className="focus-visible:ring-ring block rounded-lg py-3 outline-none after:absolute after:inset-0 hover:underline focus-visible:ring-3"
          >
            {name}
          </Link>
        </h2>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Options for ${name}`}
              className="relative z-1"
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
