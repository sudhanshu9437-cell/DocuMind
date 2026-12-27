"use client";

import {
  cleanPeopleSearch,
  MIN_PEOPLE_SEARCH,
  type FoundPerson,
  type Person,
} from "@documind/shared";
import { Check, Search, UserPlus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { Avatar } from "./avatar";
import { ErrorText } from "./form";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export const personName = ({ name, username }: Pick<Person, "name" | "username">) =>
  name || `@${username}`;

/** One person in a list, with what can be done on the right. */
export function PersonRow(props: { person: Person; className?: string; children?: ReactNode }) {
  const { person, children } = props;
  return (
    <li className={cn("flex min-h-16 items-center gap-3 py-2", props.className)}>
      <Avatar me={person} className="bg-secondary text-secondary-foreground size-11" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{personName(person)}</span>
        {person.name && (
          <span className="text-muted-foreground block truncate text-sm">@{person.username}</span>
        )}
      </span>
      {children}
    </li>
  );
}

/**
 * A search bar for everyone who uses the app. While something is typed the results take the place
 * of the children, which stay mounted so that they come back exactly as they were.
 */
export function FindPeople(props: { onAdded?: () => void; children: ReactNode }) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const clean = cleanPeopleSearch(text);
  const searching = text.trim() !== "";
  return (
    <>
      <div role="search" className="relative mt-5">
        <Search
          aria-hidden
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2"
        />
        <Input
          ref={input}
          type="search"
          aria-label="Find people by name or username"
          placeholder="Search by name or username"
          maxLength={80}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          className="bg-card h-13 rounded-2xl pr-13 pl-12 text-ellipsis shadow-xs [&::-webkit-search-cancel-button]:hidden"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setText("");
            // The results are already there, so this only puts the phone's keyboard away.
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
        {searching && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Clear search"
            className="absolute top-1 right-1 rounded-xl"
            onClick={() => {
              setText("");
              input.current?.focus();
            }}
          >
            <X aria-hidden className="size-5" />
          </Button>
        )}
      </div>
      {searching && <Results text={clean} onAdded={props.onAdded} />}
      <div hidden={searching}>{props.children}</div>
    </>
  );
}

function Results({ text, onAdded }: { text: string; onAdded?: () => void }) {
  const [found, setFound] = useState<{ text: string; people: FoundPerson[] }>();
  const [error, setError] = useState<string>();
  const long = text.length >= MIN_PEOPLE_SEARCH;

  useEffect(() => {
    if (!long) return;
    let current = true;
    // Waits for a short pause in typing. The last results stay until the new ones are here.
    const timer = setTimeout(async () => {
      try {
        const people = await api.findPeople(text);
        if (!current) return;
        setFound({ text, people });
        setError(undefined);
      } catch (e) {
        if (current) setError(errorMessage(e));
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text, long]);

  const added = (id: string) => {
    setFound(
      (last) =>
        last && {
          ...last,
          people: last.people.map((p) => (p.id === id ? { ...p, isFriend: true } : p)),
        },
    );
    onAdded?.();
  };

  return (
    <section
      aria-label="People"
      className="surface animate-in fade-in mt-3 px-4 py-2 duration-200 sm:px-5"
    >
      {!long ? (
        <Note>Type at least {MIN_PEOPLE_SEARCH} letters.</Note>
      ) : error ? (
        <div className="py-3">
          <ErrorText>{error}</ErrorText>
        </div>
      ) : !found ? (
        <Note>Searching…</Note>
      ) : found.people.length === 0 ? (
        <Note>Nobody found for “{found.text}”. Check the spelling, or ask for their username.</Note>
      ) : (
        <ul className="divide-y">
          {found.people.map((person) => (
            <PersonRow key={person.id} person={person}>
              <AddFriend person={person} onAdded={() => added(person.id)} />
            </PersonRow>
          ))}
        </ul>
      )}
    </section>
  );
}

const Note = ({ children }: { children: ReactNode }) => (
  <p role="status" className="text-muted-foreground py-3">
    {children}
  </p>
);

function AddFriend({ person, onAdded }: { person: FoundPerson; onAdded: () => void }) {
  const { refreshNotices } = useMe();
  const { busy, error, run } = useAction();
  if (person.isFriend) {
    return (
      <span
        role="status"
        className="text-primary animate-in fade-in flex h-11 shrink-0 items-center gap-1.5 px-2 font-medium"
      >
        <Check aria-hidden className="size-5" /> Friend
      </span>
    );
  }
  return (
    <span className="flex max-w-1/2 shrink-0 flex-col items-end">
      <Button
        variant="secondary"
        disabled={busy}
        aria-label={`Add ${personName(person)} as a friend`}
        onClick={() =>
          run(async () => {
            await api.addFriend(person.id);
            onAdded();
            void refreshNotices();
          })
        }
      >
        <UserPlus aria-hidden className="size-5" /> Add
      </Button>
      <span className="text-right text-sm">
        <ErrorText>{error}</ErrorText>
      </span>
    </span>
  );
}
