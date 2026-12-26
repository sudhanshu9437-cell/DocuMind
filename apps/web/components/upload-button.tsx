"use client";

import {
  createDocumentSchema,
  DOCUMENT_TYPE_KEYS,
  DOCUMENT_TYPES,
  type Document,
  type DocumentType,
  type Folder,
} from "@documind/shared";
import { Camera, CheckCircle2, FilePlus2, FileText, FileUp, X, XCircle } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ChangeEvent, type ComponentProps, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";
import { describeFile, uploadFile } from "@/lib/upload";
import { useLoad } from "@/lib/use-load";
import { useMe } from "./app-shell";
import { selectClass } from "./form";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

interface Upload {
  key: number;
  name: string;
  percent: number;
  document?: Document;
  error?: string;
}

interface UploadProps {
  folderId?: string | null;
  onAdded: () => void;
}

export function UploadButton(props: UploadProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <AddDocumentButton onClick={() => setOpen(true)} />
      <UploadDialog open={open} onOpenChange={setOpen} {...props} />
    </>
  );
}

export const AddDocumentButton = (props: ComponentProps<typeof Button>) => (
  <Button {...props}>
    <FilePlus2 aria-hidden className="size-5" /> Add document
  </Button>
);

/** Keep this mounted while files are uploading, or their progress and errors are lost. */
export function UploadDialog({
  open,
  onOpenChange,
  folderId = null,
  onAdded,
}: UploadProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto p-6 text-base sm:max-w-lg"
        // A click next to the window must not throw away what was typed.
        onInteractOutside={(e) => e.preventDefault()}
      >
        <UploadForm folderId={folderId} onAdded={onAdded} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** A chosen file that is not added yet. */
interface Draft {
  key: number;
  file: File;
  /** A small picture, for photos. */
  preview?: string;
  title: string;
  folderId: string;
  docType: DocumentType | "";
}

function UploadForm(props: { folderId: string | null; onAdded: () => void; onClose: () => void }) {
  const { config } = useMe();
  const { data: folders = [] } = useLoad<Folder[]>(api.folders);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const nextKey = useRef(0);
  const busy = uploads.some((u) => !u.document && !u.error);

  /** Nothing is sent yet: first the person says what each file is. */
  function choose(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = ""; // so the same file can be chosen again
    const refused: Upload[] = [];
    const chosen: Draft[] = [];
    for (const file of files) {
      const key = nextKey.current++;
      const check = createDocumentSchema.safeParse(describeFile(file));
      if (!check.success) {
        refused.push({ key, name: file.name, percent: 0, error: check.error.issues[0]!.message });
        continue;
      }
      const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
      chosen.push({ key, file, preview, title: "", folderId: props.folderId ?? "", docType: "" });
    }
    setUploads((list) => [...list, ...refused]);
    setDrafts(chosen);
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const added = drafts;
    setDrafts([]);
    setUploads((list) => [
      ...list,
      ...added.map((d) => ({ key: d.key, name: d.title.trim() || d.file.name, percent: 0 })),
    ]);
    // One after the other, which is kinder to a slow phone connection.
    for (const { key, file, title, folderId, docType } of added) {
      const change = (values: Partial<Upload>) =>
        setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...values } : u)));
      try {
        const details = {
          title: title.trim() || undefined,
          folderId: folderId || null,
          docType: docType || undefined,
        };
        const document = await uploadFile(file, details, (percent) => change({ percent }));
        change({ document });
        props.onAdded();
      } catch (e) {
        change({ error: errorMessage(e) });
      }
    }
  }

  if (drafts.length > 0) {
    return (
      <form onSubmit={add} className="min-w-0 space-y-5">
        <DialogHeader>
          <DialogTitle className="text-2xl font-semibold">
            {drafts.length === 1 ? "What is this document?" : `Add ${drafts.length} documents`}
          </DialogTitle>
          <DialogDescription className="text-base">
            Leave the name or type empty and we find it by reading the document.
          </DialogDescription>
        </DialogHeader>
        {uploads.some((u) => u.error) && <UploadList uploads={uploads} onOpen={props.onClose} />}
        <ul className="space-y-4">
          {drafts.map((draft) => (
            <DraftFields
              key={draft.key}
              draft={draft}
              folders={folders}
              onChange={(values) =>
                setDrafts((list) =>
                  list.map((d) => (d.key === draft.key ? { ...d, ...values } : d)),
                )
              }
              onRemove={
                drafts.length > 1
                  ? () => setDrafts((list) => list.filter((d) => d.key !== draft.key))
                  : undefined
              }
            />
          ))}
        </ul>
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="outline" size="lg" onClick={props.onClose}>
            Cancel
          </Button>
          <Button type="submit" size="lg">
            {drafts.length === 1 ? "Add" : `Add all ${drafts.length}`}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="min-w-0 space-y-5">
      <DialogHeader>
        <DialogTitle className="text-2xl font-semibold">Add a document</DialogTitle>
        <DialogDescription className="text-base">
          PDF, JPG or PNG, up to 20 MB. For a photo, lay the paper flat in good light.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-3 sm:grid-cols-2">
        <FileInput
          label="Choose files"
          icon={FileUp}
          accept="application/pdf,image/jpeg,image/png"
          multiple
          disabled={busy}
          onChange={choose}
        />
        <FileInput
          label="Take a photo"
          icon={Camera}
          accept="image/jpeg,image/png"
          capture="environment"
          disabled={busy}
          onChange={choose}
        />
      </div>

      {uploads.length > 0 && <UploadList uploads={uploads} onOpen={props.onClose} />}

      <p className="text-muted-foreground text-sm">
        {config.aiEnabled
          ? "To read your document, its text or image is sent to Google’s Gemini service. "
          : "Your document is read on this server and not sent to any AI service. "}
        <Link href="/privacy" className="underline">
          How we handle your data
        </Link>
      </p>
    </div>
  );
}

const megabytes = (bytes: number) =>
  bytes < 100_000 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Name, folder and type of one chosen file. */
function DraftFields(props: {
  draft: Draft;
  folders: Folder[];
  onChange: (values: Partial<Draft>) => void;
  /** Only when several files were chosen. */
  onRemove?: () => void;
}) {
  const { draft, folders, onChange, onRemove } = props;
  const id = `upload-${draft.key}`;
  return (
    <li className="space-y-4 rounded-xl border p-4">
      <div className="flex items-center gap-3">
        <span className="bg-muted grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border">
          {draft.preview ? (
            <img
              src={draft.preview}
              alt=""
              className="size-full object-cover"
              onLoad={() => URL.revokeObjectURL(draft.preview!)}
            />
          ) : (
            <FileText aria-hidden className="text-muted-foreground size-6" />
          )}
        </span>
        <p className="min-w-0 flex-1">
          <span className="block truncate font-medium">{draft.file.name}</span>
          <span className="text-muted-foreground block text-sm">{megabytes(draft.file.size)}</span>
        </p>
        {onRemove && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${draft.file.name}`}
            onClick={onRemove}
          >
            <X aria-hidden className="size-5" />
          </Button>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-name`} className="text-base">
          Name
        </Label>
        <Input
          id={`${id}-name`}
          maxLength={120}
          placeholder="For example, Papa’s PAN card"
          value={draft.title}
          onChange={(e) => onChange({ title: e.target.value })}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${id}-folder`} className="text-base">
            Folder
          </Label>
          <select
            id={`${id}-folder`}
            className={selectClass}
            value={draft.folderId}
            onChange={(e) => onChange({ folderId: e.target.value })}
          >
            <option value="">No folder</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-type`} className="text-base">
            Type
          </Label>
          <select
            id={`${id}-type`}
            className={selectClass}
            value={draft.docType}
            onChange={(e) => onChange({ docType: e.target.value as Draft["docType"] })}
          >
            <option value="">Find it for me</option>
            {DOCUMENT_TYPE_KEYS.map((key) => (
              <option key={key} value={key}>
                {DOCUMENT_TYPES[key].label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </li>
  );
}

/** Files that are being added, with their progress or what went wrong. */
function UploadList({ uploads, onOpen }: { uploads: Upload[]; onOpen: () => void }) {
  return (
    <ul className="space-y-2" aria-live="polite">
      {uploads.map((u) => (
        <li key={u.key} className="bg-muted rounded-lg p-3">
          <p className="flex items-center gap-2">
            {u.document && (
              <CheckCircle2 aria-hidden className="text-primary animate-pop size-5 shrink-0" />
            )}
            {u.error && <XCircle aria-hidden className="text-destructive size-5 shrink-0" />}
            <span className="min-w-0 flex-1 truncate font-medium">{u.name}</span>
            {u.document && (
              <Link
                href={`/documents/${u.document.id}`}
                onClick={onOpen}
                className="inline-flex min-h-11 items-center px-2 font-medium underline"
              >
                Open
              </Link>
            )}
          </p>
          {u.error && <p className="text-destructive">{u.error}</p>}
          {!u.document && !u.error && (
            <progress
              className="accent-primary mt-1 h-2 w-full"
              aria-label={`Uploading ${u.name}`}
              max={100}
              value={u.percent}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

function FileInput({
  label,
  icon: Icon,
  ...props
}: { label: string; icon: typeof Camera } & ComponentProps<"input">) {
  return (
    <label className="hover:bg-secondary has-focus-visible:ring-ring/50 border-input flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed font-medium has-disabled:cursor-not-allowed has-disabled:opacity-60 has-focus-visible:ring-3">
      <input type="file" className="sr-only" {...props} />
      <Icon aria-hidden className="text-primary size-7" />
      {label}
    </label>
  );
}
