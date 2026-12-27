import { schema, type Db } from "@documind/db";
import {
  addFriendSchema,
  MAX_FRIENDS,
  peopleSearchSchema,
  type FoundPerson,
  type Person,
} from "@documind/shared";
import { and, asc, desc, eq, ilike, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Router } from "express";
import { HttpError, notFound } from "../errors.ts";
import { enforce, type Limits } from "../limits.ts";
import { currentUser } from "../session.ts";
import { likePattern, parseId } from "./helpers.ts";

const { users, friendships } = schema;

/** The only things users may learn about each other. */
const person = { id: users.id, name: users.name, username: users.username };
const byName = [asc(sql`lower(coalesce(nullif(${users.name}, ''), ${users.username}))`)];

const pair = (userId: string, friendId: string) =>
  and(eq(friendships.userId, userId), eq(friendships.friendId, friendId));

/** People who added the user and are neither added back nor skipped. */
export function peopleWaiting(db: Db, userId: string): Promise<Person[]> {
  const back = alias(friendships, "back");
  return db
    .select(person)
    .from(friendships)
    .innerJoin(users, eq(users.id, friendships.userId))
    .leftJoin(back, and(eq(back.userId, userId), eq(back.friendId, friendships.userId)))
    .where(
      and(eq(friendships.friendId, userId), eq(friendships.noticeOpen, true), isNull(back.userId)),
    )
    .orderBy(desc(friendships.createdAt))
    .limit(20);
}

export function friendRoutes({ db, limits }: { db: Db; limits: Limits }) {
  const router = Router();

  router.get("/", async (_req, res) => {
    const friends: Person[] = await db
      .select(person)
      .from(friendships)
      .innerJoin(users, eq(users.id, friendships.friendId))
      .where(eq(friendships.userId, currentUser(res).id))
      .orderBy(...byName);
    res.json({ friends });
  });

  /** Finds anyone by name or username. Email addresses are neither searched nor returned. */
  router.get("/search", async (req, res) => {
    const { id } = currentUser(res);
    const text = peopleSearchSchema.parse(req.query.q);
    await enforce(limits.people, id);
    const anywhere = likePattern(text);
    const start = anywhere.slice(1);
    const isFriend = isNotNull(friendships.userId);
    const people: FoundPerson[] = await db
      .select({ ...person, isFriend: sql<boolean>`${isFriend}` })
      .from(users)
      .leftJoin(friendships, and(eq(friendships.userId, id), eq(friendships.friendId, users.id)))
      .where(
        and(ne(users.id, id), or(ilike(users.name, anywhere), ilike(users.username, anywhere))),
      )
      .orderBy(
        desc(eq(users.username, text.toLowerCase())),
        desc(sql`${or(ilike(users.name, start), ilike(users.username, start))}`),
        desc(isFriend),
        ...byName,
        asc(users.username),
      )
      .limit(20);
    res.json({ people });
  });

  /** Adds someone to the user's own list. The other person is told, unless they did it first. */
  router.post("/", async (req, res) => {
    const { id } = currentUser(res);
    const friendId = addFriendSchema.parse(req.body).id;
    if (friendId === id) throw new HttpError(400, "own_account", "This is you.");
    await enforce(limits.friend, id);
    const [friend] = await db.select(person).from(users).where(eq(users.id, friendId));
    if (!friend) throw notFound();
    if ((await db.$count(friendships, eq(friendships.userId, id))) >= MAX_FRIENDS) {
      throw new HttpError(409, "too_many_friends", `You can have up to ${MAX_FRIENDS} friends.`);
    }
    await db.transaction(async (tx) => {
      const answered = await tx
        .update(friendships)
        .set({ noticeOpen: false })
        .where(pair(friendId, id))
        .returning({ userId: friendships.userId });
      await tx
        .insert(friendships)
        .values({ userId: id, friendId, noticeOpen: answered.length === 0 })
        .onConflictDoNothing();
    });
    res.status(201).json(friend);
  });

  /** Answers "they added you" with no. The other person keeps the user in their own list. */
  router.post("/:id/skip", async (req, res) => {
    await db
      .update(friendships)
      .set({ noticeOpen: false })
      .where(pair(parseId(req.params.id), currentUser(res).id));
    res.status(204).end();
  });

  router.delete("/:id", async (req, res) => {
    const { id } = currentUser(res);
    const friendId = parseId(req.params.id);
    await db.transaction(async (tx) => {
      const removed = await tx
        .delete(friendships)
        .where(pair(id, friendId))
        .returning({ userId: friendships.userId });
      if (removed.length === 0) throw notFound();
      // Someone the user just removed must not come back as a question.
      await tx.update(friendships).set({ noticeOpen: false }).where(pair(friendId, id));
    });
    res.status(204).end();
  });

  return router;
}
