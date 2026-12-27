"use client";

import type { Person } from "@documind/shared";
import { ChevronLeft, UserMinus, UsersRound } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/use-load";
import { ConfirmDelete } from "./confirm-delete";
import { Loading } from "./loading";
import { FindPeople, PersonRow, personName } from "./people";
import { Button } from "./ui/button";

export function Friends({ fromShared }: { fromShared: boolean }) {
  const { data, error, reload } = useLoad(api.friends, undefined, "friends");
  // The person stays set while the window closes, so its text does not change on the way out.
  const [person, setPerson] = useState<Person>();
  const [removing, setRemoving] = useState(false);
  return (
    <div className="max-w-2xl">
      <Link
        href={fromShared ? "/shared" : "/profile"}
        className="inline-flex min-h-11 items-center gap-1 font-medium"
      >
        <ChevronLeft aria-hidden className="size-5" /> {fromShared ? "Shared" : "Profile"}
      </Link>
      <h1 className="text-3xl font-semibold">Friends</h1>
      <FindPeople onAdded={() => void reload()}>
        {!data ? (
          <Loading error={error} onRetry={() => void reload()} />
        ) : data.length === 0 ? (
          <div className="surface mt-4 flex items-center gap-4 p-5">
            <span className="bg-secondary text-primary grid size-12 shrink-0 place-items-center rounded-2xl">
              <UsersRound aria-hidden className="size-6" />
            </span>
            <p className="text-muted-foreground">
              No friends yet. Search for someone by name or username and add them. Then you can
              share documents with them in one tap.
            </p>
          </div>
        ) : (
          <section className="mt-6">
            <h2 className="text-muted-foreground font-medium">
              {data.length} {data.length === 1 ? "friend" : "friends"}
            </h2>
            <ul className="surface mt-2 divide-y px-4 py-1 sm:px-5">
              {data.map((friend) => (
                <PersonRow key={friend.id} person={friend}>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${personName(friend)}`}
                    onClick={() => {
                      setPerson(friend);
                      setRemoving(true);
                    }}
                  >
                    <UserMinus aria-hidden className="text-muted-foreground size-5" />
                  </Button>
                </PersonRow>
              ))}
            </ul>
          </section>
        )}
      </FindPeople>
      <ConfirmDelete
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove ${person ? personName(person) : "this person"} from your friends?`}
        description="Documents you already share with each other stay shared. You can add them again at any time."
        confirmLabel="Remove"
        busyLabel="Removing…"
        onConfirm={async () => {
          await api.removeFriend(person!.id);
          await reload();
          setRemoving(false);
        }}
      />
    </div>
  );
}
