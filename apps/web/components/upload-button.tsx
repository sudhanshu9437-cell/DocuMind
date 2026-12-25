"use client";

import { type Document, type Folder } from "@documind/shared";
import { Camera, CheckCircle2, FilePlus2, FileUp, XCircle } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ChangeEvent, type ComponentProps } from "react";
import { api, errorMessage } from "@/lib/api";
import { uploadFile } from "@/lib/upload";
import { useLoad } from "@/lib/use-load";
import { useMe } from "./app-shell";
import { selectClass } from "./form";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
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
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-6 text-base">
        <UploadForm folderId={folderId} onAdded={onAdded} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function UploadForm(props: { folderId: string | null; onAdded: () => void; onClose: () => void }) {
  const { config } = useMe();
  const { data: folders = [] } = useLoad<Folder[]>(api.folders);
  const [folderId, setFolderId] = useState(props.folderId ?? "");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const nextKey = useRef(0);
  const busy = uploads.some((u) => !u.document && !u.error);

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = ""; // so the same file can be chosen again
    const added = files.map((file) => ({ file, key: nextKey.current++ }));
    setUploads((list) => [
      ...list,
      ...added.map(({ file, key }) => ({ key, name: file.name, percent: 0 })),
    ]);
    // One after the other, which is kinder to a slow phone connection.
    for (const { file, key } of added) {
      const change = (values: Partial<Upload>) =>
        setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...values } : u)));
      try {
        const document = await uploadFile(file, folderId || null, (percent) => change({ percent }));
        change({ document });
        props.onAdded();
      } catch (e) {
        change({ error: errorMessage(e) });
      }
    }
  }

  return (
    <div className="min-w-0 space-y-5">
      <DialogHeader>
        <DialogTitle className="text-2xl font-semibold">Add a document</DialogTitle>
        <DialogDescription className="text-base">
          PDF, JPG or PNG, up to 20 MB. For a photo, lay the paper flat in good light.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-2">
        <Label htmlFor="upload-folder" className="text-base">
          Folder
        </Label>
        <select
          id="upload-folder"
          className={selectClass}
          disabled={busy}
          value={folderId}
          onChange={(e) => setFolderId(e.target.value)}
        >
          <option value="">No folder</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </div>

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

      {uploads.length > 0 && (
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
                    onClick={props.onClose}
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
      )}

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
