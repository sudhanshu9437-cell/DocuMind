"use client";

import { formatAmount, formatDate, type Field } from "@documind/shared";
import { Check, CircleHelp, Eye, Pencil, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { ErrorText } from "./form";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export const shownValue = ({ value, valueType }: Field) =>
  valueType === "date" ? formatDate(value) : valueType === "amount" ? formatAmount(value) : value;

/** One found fact. The person decides if it is right, always next to where it came from. */
export function Fact(props: {
  field: Field;
  onUpdate: (input: { action: "confirm"; value?: string } | { action: "reject" }) => Promise<void>;
  onShowSource: () => void;
}) {
  const { field, onUpdate } = props;
  const { busy, error, run } = useAction();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  // Only a decision made just now is animated, not the ones that were there before.
  const [firstStatus] = useState(field.status);
  const unsure = field.status === "suggested" && field.confidence < 0.6;

  function save(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await onUpdate({ action: "confirm", value });
      setEditing(false);
    });
  }

  return (
    <li
      className={cn(
        "bg-card rounded-xl border p-4 transition-colors duration-300",
        field.status === "suggested" && "border-marigold",
        field.status === "rejected" && "bg-muted",
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="text-muted-foreground">{field.label}</h3>
        {field.status === "confirmed" && (
          <p
            className={cn(
              "text-primary flex items-center gap-1 text-sm font-medium",
              firstStatus !== "confirmed" && "animate-pop",
            )}
          >
            <Check aria-hidden className="size-4" />
            {field.editedByUser ? "Corrected by you" : "Confirmed by you"}
          </p>
        )}
        {field.status === "rejected" && <p className="text-sm font-medium">Marked as wrong</p>}
        {unsure && (
          <p className="flex items-center gap-1 text-sm font-medium">
            <CircleHelp aria-hidden className="size-4" /> We are not sure about this
          </p>
        )}
      </div>

      {editing ? (
        <form onSubmit={save} className="mt-2 space-y-3">
          <Label htmlFor={`edit-${field.id}`} className="sr-only">
            {field.label}
          </Label>
          <Input
            id={`edit-${field.id}`}
            type={field.valueType === "date" ? "date" : "text"}
            inputMode={field.valueType === "amount" ? "decimal" : undefined}
            required
            autoFocus
            maxLength={300}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          {field.valueType === "id_masked" && (
            <p className="text-muted-foreground">We only keep the last 4 characters.</p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <p
              className={cn(
                "min-w-0 text-xl font-semibold break-words",
                field.status === "rejected" && "text-muted-foreground line-through",
              )}
            >
              {shownValue(field)}
            </p>
            {field.pageNumber && (
              <Button variant="ghost" className="shrink-0 px-2" onClick={props.onShowSource}>
                <Eye aria-hidden className="size-5" /> Show source
              </Button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-2 *:px-3">
            {field.status !== "confirmed" && (
              <Button disabled={busy} onClick={() => run(() => onUpdate({ action: "confirm" }))}>
                <Check aria-hidden className="size-5" /> Correct
              </Button>
            )}
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setValue(field.value);
                setEditing(true);
              }}
            >
              <Pencil aria-hidden className="size-4" /> Change
            </Button>
            {field.status === "suggested" && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => run(() => onUpdate({ action: "reject" }))}
              >
                <X aria-hidden className="size-5" /> Wrong
              </Button>
            )}
          </div>
        </>
      )}
      <ErrorText>{error}</ErrorText>
    </li>
  );
}
