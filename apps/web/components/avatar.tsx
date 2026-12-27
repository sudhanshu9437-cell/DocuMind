import { cn } from "@/lib/utils";

/** Someone else's email address is never known. */
type Someone = { name: string; username: string; email?: string };

/** First letters of the name, or of the email address or username when there is no name yet. */
function initials({ name, email, username }: Someone) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0]!, words.at(-1)!] : [words[0] ?? email ?? username];
  return picked.map((word) => [...word][0]!.toUpperCase()).join("");
}

export function Avatar({ me, className }: { me: Someone; className?: string }) {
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
