import { APP_NAME } from "@documind/config/web";
import { FolderCheck } from "lucide-react";
import Link from "next/link";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link
      href={href}
      className="focus-visible:ring-ring inline-flex min-h-11 items-center gap-2 rounded-lg text-xl font-semibold outline-none focus-visible:ring-3"
    >
      <span className="bg-primary text-primary-foreground grid size-9 place-items-center rounded-lg">
        <FolderCheck aria-hidden className="size-5" />
      </span>
      {APP_NAME}
    </Link>
  );
}
