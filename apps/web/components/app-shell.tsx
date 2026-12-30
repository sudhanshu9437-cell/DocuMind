"use client";

import type { Me, Notices, PublicConfig } from "@documind/shared";
import { FolderOpen, House, MessageCircleQuestion, Settings, Share2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, ApiRequestError, errorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { forgetLoaded } from "@/lib/use-load";
import { cn } from "@/lib/utils";
import { Avatar } from "./avatar";
import { ErrorText } from "./form";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme";
import { Button } from "./ui/button";

const NAV = [
  { href: "/home", label: "Home", icon: House },
  { href: "/folders", label: "Folders", icon: FolderOpen },
  { href: "/shared", label: "Shared", icon: Share2 },
  { href: "/ask", label: "Ask", icon: MessageCircleQuestion },
  { href: "/settings", label: "Settings", icon: Settings },
];

const MeContext = createContext<{
  me: Me;
  setMe: (me: Me) => void;
  config: PublicConfig;
  /** Throws an error with a message for the user when it fails. */
  signOut: () => Promise<void>;
  notices: Notices;
  /** Asks again what is waiting for the user. Never fails: the last answer stays. */
  refreshNotices: () => Promise<void>;
} | null>(null);

/** The logged-in user. Only works on pages inside AppShell. */
export function useMe() {
  const value = useContext(MeContext);
  if (!value) throw new Error("useMe() must be used inside AppShell");
  return value;
}

const NO_NOTICES: Notices = { newDocuments: 0, addedBy: [] };

/** Keeps up with what is waiting: on every page, when the user comes back, and once a minute. */
function useNotices(pathname: string) {
  const [notices, setNotices] = useState<Notices>();
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++request.current;
    const result = await api.notices().catch(() => undefined);
    // An older, slower answer must not replace a newer one.
    if (mine === request.current) setNotices((last) => result ?? last ?? NO_NOTICES);
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh, pathname]);
  useEffect(() => {
    const whenVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(whenVisible, 60_000);
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  }, [refresh]);
  return [notices, refresh] as const;
}

const Badge = ({ count, className }: { count: number; className: string }) => (
  <span
    aria-hidden
    className={cn(
      "bg-marigold animate-pop grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs leading-none font-bold text-[oklch(0.25_0.035_168)] tabular-nums",
      className,
    )}
  >
    {count > 99 ? "99+" : count}
  </span>
);

/**
 * Loads the current user, or sends visitors to the login page. This is only for
 * convenience: the API checks the session and the owner on every request.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const [me, setMe] = useState<Me>();
  const [config, setConfig] = useState<PublicConfig>();
  const [error, setError] = useState<string>();
  const [notices, refreshNotices] = useNotices(pathname);

  const load = useCallback(() => {
    api.config().then(setConfig, (e: unknown) => setError(errorMessage(e)));
    api.me().then(setMe, (e: unknown) => {
      if (e instanceof ApiRequestError && e.status === 401) router.replace("/login");
      else setError(errorMessage(e));
    });
  }, [router]);
  useEffect(load, [load]);
  useEffect(() => forgetLoaded, []);

  async function signOut() {
    const failed = await authClient.signOut().then(
      ({ error }) => Boolean(error),
      () => true,
    );
    if (failed) throw new ApiRequestError(0, "Could not sign out. Please try again.");
    router.replace("/login");
  }

  // Waiting for the notices too means that no badge or card pushes the page around later.
  if (!me || !config || !notices) {
    return (
      <main className="mx-auto max-w-md space-y-4 px-5 py-16">
        <Logo />
        {error ? (
          <>
            <ErrorText>{error}</ErrorText>
            <Button
              onClick={() => {
                setError(undefined);
                load();
              }}
            >
              Try again
            </Button>
          </>
        ) : (
          <p role="status">Loading…</p>
        )}
      </main>
    );
  }

  // The chat fills the screen exactly and only its messages scroll, so its text box never moves.
  const fillsScreen = pathname === "/ask";
  return (
    <MeContext value={{ me, setMe, config, signOut, notices, refreshNotices }}>
      <div
        className={cn(
          "md:grid md:grid-cols-[15rem_minmax(0,1fr)]",
          fillsScreen
            ? "flex h-dvh flex-col overflow-hidden md:grid-rows-[minmax(0,1fr)]"
            : "min-h-dvh",
        )}
      >
        <div className="bg-card flex shrink-0 items-center justify-between border-b px-4 py-2 md:sticky md:top-0 md:h-dvh md:flex-col md:items-stretch md:justify-start md:border-r md:border-b-0 md:p-4">
          <Logo href="/home" />
          <nav
            aria-label="Main"
            className="bg-card fixed inset-x-0 bottom-0 z-10 flex border-t pb-[env(safe-area-inset-bottom)] md:static md:mt-6 md:flex-1 md:flex-col md:gap-1 md:border-t-0"
          >
            {NAV.map(({ href, label, icon: Icon }) => {
              const active =
                pathname.startsWith(href) ||
                (href === "/folders" && pathname.startsWith("/documents")) ||
                (href === "/shared" && pathname.startsWith("/friends"));
              const news = href === "/shared" ? notices.newDocuments : 0;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "focus-visible:ring-ring flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg text-sm font-medium transition-colors outline-none focus-visible:ring-3 md:min-h-11 md:flex-none md:flex-row md:justify-start md:gap-3 md:px-3 md:text-base",
                    active
                      ? "text-primary md:bg-secondary"
                      : "text-muted-foreground md:hover:bg-muted",
                  )}
                >
                  <span
                    className={cn(
                      "grid h-7 w-14 place-items-center rounded-full transition-colors md:contents",
                      active && "bg-secondary",
                    )}
                  >
                    <span className="relative">
                      <Icon aria-hidden className="size-5" />
                      {news > 0 && (
                        <Badge
                          count={news}
                          className="ring-card absolute -top-1.5 left-4 ring-2 md:hidden"
                        />
                      )}
                    </span>
                  </span>
                  {label}
                  {news > 0 && (
                    <>
                      <span className="sr-only">, {news} new</span>
                      <Badge count={news} className="ml-auto hidden md:grid" />
                    </>
                  )}
                </Link>
              );
            })}
          </nav>
          <div className="flex items-center gap-1 md:flex-row-reverse">
            <ThemeToggle />
            <Link
              href="/profile"
              aria-label="Profile"
              aria-current={pathname === "/profile" ? "page" : undefined}
              className="focus-visible:ring-ring aria-[current]:md:bg-secondary md:hover:bg-muted flex min-w-0 items-center gap-3 rounded-full outline-none focus-visible:ring-3 md:flex-1 md:rounded-xl md:p-2"
            >
              <Avatar me={me} />
              <span className="hidden min-w-0 md:block">
                <span className="block truncate font-medium">{me.name || "Your profile"}</span>
                <span className="text-muted-foreground block truncate text-sm">@{me.username}</span>
              </span>
            </Link>
          </div>
        </div>
        <main
          className={cn(
            fillsScreen
              ? "flex min-h-0 min-w-0 flex-1 flex-col pb-[calc(4.1rem+env(safe-area-inset-bottom))] md:pb-0"
              : "mx-auto w-full max-w-5xl px-5 pt-6 pb-28 md:px-10 md:py-10",
          )}
        >
          <ErrorText>{error}</ErrorText>
          {/* The key makes the page arrive again each time another one is opened. */}
          <div
            key={pathname}
            className={
              fillsScreen
                ? "animate-in fade-in min-h-0 flex-1 duration-300"
                : cn("arrive-page arrive-list", pathname === "/home" && "arrive-gently")
            }
          >
            {children}
          </div>
        </main>
      </div>
    </MeContext>
  );
}
