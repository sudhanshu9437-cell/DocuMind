import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A section that comes and goes while the page is open. When it is added later it opens smoothly.
 * When it is there from the start it simply appears with the page.
 */
export function Reveal(props: {
  show: boolean;
  /** For content that always comes after the page, such as something that was just loaded. */
  later?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [fromStart, setFromStart] = useState(props.show && !props.later);
  // Once it was gone, the next time is a new arrival.
  if (fromStart && !props.show) setFromStart(false);
  if (!props.show) return null;
  return (
    <div
      className={cn(
        "grid grid-cols-[minmax(0,1fr)] grid-rows-[1fr]",
        !fromStart && "unfold",
        props.className,
      )}
    >
      <div className="min-h-0">{props.children}</div>
    </div>
  );
}
