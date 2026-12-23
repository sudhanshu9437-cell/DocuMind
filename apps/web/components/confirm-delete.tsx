"use client";

import type { ReactNode } from "react";
import { useAction } from "@/lib/use-action";
import { ErrorText } from "./form";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";

export function ConfirmDelete(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  disabled?: boolean;
  children?: ReactNode;
  onConfirm: () => Promise<void>;
}) {
  const { busy, error, run } = useAction();
  return (
    <AlertDialog open={props.open} onOpenChange={props.onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-xl font-semibold break-words">
            {props.title}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-base">{props.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {props.children}
        <ErrorText>{error}</ErrorText>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Keep it</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={busy || props.disabled}
            onClick={() => run(props.onConfirm)}
          >
            {busy ? "Deleting…" : props.confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
