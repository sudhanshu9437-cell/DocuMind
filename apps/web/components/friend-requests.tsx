"use client";

import type { Person } from "@documind/shared";
import { UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useMe } from "./app-shell";
import { ErrorText } from "./form";
import { PersonRow, personName } from "./people";
import { Reveal } from "./reveal";
import { Button } from "./ui/button";

/** People who added the user. Adding them back is a free choice, and skipping tells nobody. */
export function FriendRequests() {
  const { notices, refreshNotices } = useMe();
  // Answered people go at once, without waiting for the next answer from the server.
  const [answered, setAnswered] = useState<string[]>([]);
  const [added, setAdded] = useState<Person>();
  const { busy, error, run } = useAction();
  const waiting = notices.addedBy.filter((p) => !answered.includes(p.id));

  const answer = (person: Person, accept: boolean) =>
    run(async () => {
      await (accept ? api.addFriend(person.id) : api.skipFriend(person.id));
      setAnswered((ids) => [...ids, person.id]);
      setAdded(accept ? person : undefined);
      await refreshNotices();
      // From here on the server knows, so the same person may ask again another day.
      setAnswered((ids) => ids.filter((id) => id !== person.id));
    });

  return (
    <Reveal show={waiting.length > 0 || added !== undefined} className="mt-6">
      <section aria-labelledby="friend-requests" className="surface px-5 py-4">
        <h2 id="friend-requests" className="flex items-center gap-3 text-xl font-semibold">
          <span className="bg-marigold-soft grid size-10 shrink-0 place-items-center rounded-xl">
            <UserPlus aria-hidden className="size-5" />
          </span>
          {waiting.length === 0
            ? "Friend added"
            : waiting.length === 1
              ? "Someone added you as a friend"
              : `${waiting.length} people added you as a friend`}
        </h2>
        {waiting.length > 0 && (
          <>
            <p className="text-muted-foreground mt-2">
              Add them to your friends too? Then you can share documents with them in one tap.
            </p>
            <ul className="mt-1 divide-y">
              {waiting.map((person) => (
                <PersonRow
                  key={person.id}
                  person={person}
                  className="flex-wrap py-3 sm:flex-nowrap"
                >
                  {/* On a phone the buttons get their own line, so the name has room. */}
                  <span className="grid w-full shrink-0 grid-cols-2 gap-2 sm:flex sm:w-auto">
                    <Button
                      disabled={busy}
                      aria-label={`Add ${personName(person)} back`}
                      onClick={() => answer(person, true)}
                    >
                      Add back
                    </Button>
                    <Button
                      variant="outline"
                      disabled={busy}
                      aria-label={`Skip ${personName(person)}`}
                      onClick={() => answer(person, false)}
                    >
                      Skip
                    </Button>
                  </span>
                </PersonRow>
              ))}
            </ul>
          </>
        )}
        {added && (
          <p role="status" className="animate-in fade-in mt-2">
            <strong>{personName(added)}</strong> is now in{" "}
            <Link href="/friends" className="text-primary font-medium underline">
              your friends
            </Link>
            .
          </p>
        )}
        <ErrorText>{error}</ErrorText>
      </section>
    </Reveal>
  );
}
