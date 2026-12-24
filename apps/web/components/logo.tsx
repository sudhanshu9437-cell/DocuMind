import { APP_NAME } from "@documind/config/web";
import Link from "next/link";

/**
 * A "D" cut from a sheet of paper, with its corner folded down the way you mark a page you want
 * to remember. The same drawing is in app/icon.svg and the PNG icons.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 512 512" className={className}>
      <rect width="512" height="512" rx="128" className="fill-primary" />
      <path
        fill="#fff"
        fillRule="evenodd"
        d="M196 104h40a152 152 0 0 1 0 304h-88a24 24 0 0 1-24-24V176zM212 200a16 16 0 0 0-16 16v104a16 16 0 0 0 16 16h24a68 68 0 0 0 0-136z"
      />
      <path className="fill-marigold" d="M196 104v48a24 24 0 0 1-24 24h-48z" />
    </svg>
  );
}

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link
      href={href}
      className="focus-visible:ring-ring inline-flex min-h-11 items-center gap-2.5 rounded-lg text-xl font-semibold tracking-tight outline-none focus-visible:ring-3"
    >
      <LogoMark className="size-10" />
      {APP_NAME}
    </Link>
  );
}
