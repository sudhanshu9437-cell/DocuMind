"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { authClient } from "@/lib/auth-client";
import { Button } from "./ui/button";

/** Goes to login, or straight to the home page when already logged in. */
export function StartButton({
  signedOutLabel,
  ...props
}: Pick<ComponentProps<typeof Button>, "variant" | "size"> & { signedOutLabel: string }) {
  const { data } = authClient.useSession();
  return (
    <Button asChild {...props}>
      {data ? (
        <Link href="/home">Open my papers</Link>
      ) : (
        <Link href="/login">{signedOutLabel}</Link>
      )}
    </Button>
  );
}
