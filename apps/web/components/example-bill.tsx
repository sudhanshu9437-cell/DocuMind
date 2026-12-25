import { BellRing, Check } from "lucide-react";
import { cn } from "@/lib/utils";

/** Shows the main idea of the product: a date on paper is marked, then becomes a reminder. */
export function ExampleBill({ onDark = false }: { onDark?: boolean }) {
  return (
    <figure className="mx-auto w-full max-w-md">
      <div className="bg-card relative rotate-[-1.5deg] rounded-md border p-6 pb-24 shadow-[0_18px_40px_-24px_oklch(0.25_0.035_168/0.5)]">
        <div className="flex items-baseline justify-between border-b pb-3">
          <p className="text-lg font-semibold">Electricity bill</p>
          <p className="text-muted-foreground text-sm">December 2026</p>
        </div>
        <dl className="mt-4 space-y-2.5">
          <Row label="Consumer number" value="•••• 4821" />
          <Row label="Units used" value="214" />
          <Row label="Amount due" value="₹1,486" />
          <div className="marker -mx-2 flex [animation-delay:500ms] justify-between rounded px-2 py-1 font-semibold">
            <dt>Due date</dt>
            <dd className="tabular-nums">15 Jan 2027</dd>
          </div>
        </dl>
      </div>
      <div
        className={cn(
          "animate-in fade-in slide-in-from-bottom-6 fill-mode-backwards relative -mt-16 ml-auto w-[88%] rounded-xl p-4 shadow-lg delay-1000 duration-500",
          onDark ? "bg-secondary text-secondary-foreground" : "bg-primary text-primary-foreground",
        )}
      >
        <div className="flex items-start gap-3">
          <BellRing
            aria-hidden
            className={cn(
              "animate-ring-bell mt-0.5 size-6 shrink-0 origin-top",
              !onDark && "text-marigold",
            )}
          />
          <div>
            <p className="text-lg leading-snug font-semibold">Pay the electricity bill</p>
            <p className="opacity-90">Due 15 Jan. We remind you on 8 Jan and 14 Jan.</p>
            <p className="mt-2 inline-flex items-center gap-1.5 text-sm opacity-90">
              <Check aria-hidden className="size-4" /> Found on page 1, confirmed by you
            </p>
          </div>
        </div>
      </div>
      <figcaption
        className={cn(
          "mt-3 text-right text-sm",
          onDark ? "text-primary-foreground" : "text-muted-foreground",
        )}
      >
        Example
      </figcaption>
    </figure>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
