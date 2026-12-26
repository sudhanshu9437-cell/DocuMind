import type { Me } from "@documind/shared";
import { cn } from "@/lib/utils";

/** First letters of the name, or of the email address when there is no name yet. */
function initials({ name, email }: Pick<Me, "name" | "email">) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0]!, words.at(-1)!] : [words[0] ?? email];
  return picked.map((word) => [...word][0]!.toUpperCase()).join("");
}

export function Avatar({ me, className }: { me: Me; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "bg-marigold text-[oklch(0.25_0.035_168)] grid size-10 shrink-0 place-items-center rounded-full font-semibold",
        className,
      )}
    >
      {initials(me)}
    </span>
  );
}
