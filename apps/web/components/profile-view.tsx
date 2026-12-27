"use client";

import type { Profile } from "@documind/shared";
import { ChevronRight, KeyRound, LogOut, Mail, Settings, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { Avatar } from "./avatar";
import { ConfirmDelete } from "./confirm-delete";
import { ErrorText } from "./form";
import { Loading } from "./loading";
import { PasswordDialog } from "./password-dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export function ProfileView() {
  const { me, signOut } = useMe();
  const { data, error, reload } = useLoad(api.profile, undefined, "profile");
  const [signingOut, setSigningOut] = useState(false);

  return (
    <div className="max-w-2xl space-y-6">
      <header className="bg-panel text-panel-foreground folded-corner rounded-2xl p-6 sm:p-8">
        <div className="flex items-center gap-4 pr-10 sm:gap-5">
          <Avatar me={me} className="size-16 text-2xl sm:size-20 sm:text-3xl" />
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold break-words">{me.name || "Your profile"}</h1>
            <p className="break-all opacity-90">@{me.username}</p>
            <p className="break-all opacity-90">{me.email}</p>
            {data && <p className="mt-1 text-sm opacity-90">Member since {month(data)}</p>}
          </div>
        </div>
      </header>

      {!data ? (
        <Loading error={error} onRetry={() => void reload()} />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Friends" value={data.friends} href="/friends" />
            <Stat label="Documents" value={data.documents} />
            <Stat label="Folders" value={data.folders} />
            <Stat label="Reminders" value={data.reminders} />
          </dl>
          <NamesForm />
          <LoginMethods profile={data} onChanged={reload} />
        </>
      )}

      <section className="surface overflow-hidden">
        <Link
          href="/settings"
          className="hover:bg-muted focus-visible:ring-ring flex min-h-16 items-center gap-4 px-5 outline-none focus-visible:ring-3 focus-visible:ring-inset sm:px-6"
        >
          <Settings aria-hidden className="text-primary size-5" />
          <span className="flex-1 font-medium">Language, time zone and your data</span>
          <ChevronRight aria-hidden className="text-muted-foreground size-5" />
        </Link>
      </section>

      <Button
        variant="outline"
        size="lg"
        className="w-full sm:w-auto"
        onClick={() => setSigningOut(true)}
      >
        <LogOut aria-hidden className="size-5" /> Sign out
      </Button>
      <ConfirmDelete
        open={signingOut}
        onOpenChange={setSigningOut}
        title="Sign out?"
        description="Your documents stay safe. You will need to log in again to see them on this device."
        confirmLabel="Sign out"
        busyLabel="Signing out…"
        cancelLabel="Stay signed in"
        onConfirm={signOut}
      />
    </div>
  );
}

const month = ({ memberSince }: Profile) =>
  new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(
    new Date(memberSince),
  );

function Stat({ label, value, href }: { label: string; value: number; href?: string }) {
  return (
    <div className={cn("surface relative flex flex-col-reverse p-4", href && "lift")}>
      <dt className={href ? "text-primary font-medium" : "text-muted-foreground"}>
        {href ? (
          // The link covers the whole tile.
          <Link
            href={href}
            className="after:focus-visible:ring-ring flex items-center justify-between outline-none after:absolute after:inset-0 after:rounded-2xl after:focus-visible:ring-3"
          >
            {label} <ChevronRight aria-hidden className="size-5" />
          </Link>
        ) : (
          label
        )}
      </dt>
      <dd className="text-3xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function NamesForm() {
  const { me, setMe } = useMe();
  const [name, setName] = useState(me.name);
  const [username, setUsername] = useState(me.username);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    void run(async () => {
      const updated = await api.updateMe({ name, username });
      setMe(updated);
      setName(updated.name);
      setUsername(updated.username);
      setSaved(true);
    });
  }

  return (
    <form onSubmit={submit} className="surface space-y-5 p-5 sm:p-6">
      <div className="space-y-2">
        <Label htmlFor="name" className="text-base">
          Your name
        </Label>
        <Input
          id="name"
          maxLength={80}
          autoComplete="name"
          placeholder="What should we call you?"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setSaved(false);
          }}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="username" className="text-base">
          Username
        </Label>
        <Input
          id="username"
          aria-describedby="username-hint"
          required
          maxLength={21}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            setSaved(false);
          }}
        />
        <p id="username-hint" className="text-muted-foreground">
          Others use it to share documents with you. 3 to 20 letters, numbers or _.
        </p>
      </div>
      <ErrorText>{error}</ErrorText>
      <Button
        type="submit"
        disabled={busy || (name.trim() === me.name && username.trim() === me.username)}
      >
        {busy ? "Saving…" : "Save"}
      </Button>
      {saved && <p role="status">Saved.</p>}
    </form>
  );
}

function LoginMethods(props: { profile: Profile; onChanged: () => Promise<void> }) {
  const { config } = useMe();
  const { hasPassword, hasGoogle } = props.profile;
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(false);
  return (
    <section className="surface p-5 sm:p-6">
      <h2 className="text-xl font-semibold">How you log in</h2>
      <ul className="mt-2 divide-y">
        <Method
          icon={KeyRound}
          title="Email and password"
          text={hasPassword ? "Password is set" : "No password yet"}
        >
          <Button variant="outline" onClick={() => setOpen(true)}>
            {hasPassword ? "Change password" : "Set a password"}
          </Button>
        </Method>
        {(hasGoogle || config.googleEnabled) && (
          <Method
            icon={Mail}
            title="Google"
            text={
              hasGoogle
                ? "Connected"
                : "Not connected. Choose “Continue with Google” with this email address when you log in."
            }
          />
        )}
      </ul>
      {changed && (
        <p role="status" className="mt-2">
          Password saved. Your other devices were logged out.
        </p>
      )}
      <PasswordDialog
        open={open}
        onOpenChange={setOpen}
        onSaved={() => {
          setOpen(false);
          setChanged(true);
          void props.onChanged();
        }}
      />
    </section>
  );
}

function Method(props: { icon: LucideIcon; title: string; text: string; children?: ReactNode }) {
  const { icon: Icon } = props;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4 last:pb-0">
      <span className="bg-secondary text-primary grid size-11 place-items-center rounded-xl">
        <Icon aria-hidden className="size-5" />
      </span>
      <div className="min-w-40 flex-1">
        <h3 className="font-medium">{props.title}</h3>
        <p className="text-muted-foreground">{props.text}</p>
      </div>
      {props.children}
    </li>
  );
}
