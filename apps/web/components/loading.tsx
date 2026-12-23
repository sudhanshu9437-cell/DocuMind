import { ErrorText } from "./form";
import { Button } from "./ui/button";

/** Shown until data has arrived: "Loading…", or the problem and a way to try again. */
export function Loading({ error, onRetry }: { error?: string; onRetry: () => void }) {
  if (!error) {
    return (
      <p role="status" className="mt-8">
        Loading…
      </p>
    );
  }
  return (
    <div className="mt-8 space-y-3">
      <ErrorText>{error}</ErrorText>
      <Button onClick={onRetry}>Try again</Button>
    </div>
  );
}
