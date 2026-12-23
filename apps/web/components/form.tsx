import type { ReactNode } from "react";

export const selectClass =
  "border-input bg-card focus-visible:border-ring focus-visible:ring-ring/50 h-11 w-full rounded-lg border px-3 text-base outline-none focus-visible:ring-3";

export const textareaClass =
  "border-input bg-card focus-visible:border-ring focus-visible:ring-ring/50 w-full resize-none rounded-lg border px-3 py-2.5 text-base outline-none focus-visible:ring-3";

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="text-destructive font-medium">
      {children}
    </p>
  ) : null;
}
