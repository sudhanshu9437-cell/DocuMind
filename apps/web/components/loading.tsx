import { ErrorText } from "./form";
import { Button } from "./ui/button";

/** Shown until data has arrived: grey blocks, or the problem and a way to try again. */
export function Loading({ error, onRetry }: { error?: string; onRetry: () => void }) {
  if (!error) {
    return (
      <div role="status" className="mt-6 space-y-4">
        <span className="sr-only">Loading…</span>
        <div className="bg-muted h-24 animate-pulse rounded-2xl" />
        <div className="bg-muted h-24 animate-pulse rounded-2xl" />
      </div>
    );
  }
  return (
    <div className="mt-8 space-y-3">
      <ErrorText>{error}</ErrorText>
      <Button onClick={onRetry}>Try again</Button>
    </div>
  );
}
