"use client";

import { Download, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, exportUrl } from "@/lib/api";
import { useMe } from "./app-shell";
import { ConfirmDelete } from "./confirm-delete";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export function AccountData() {
  const { me } = useMe();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  return (
    <section className="bg-card mt-6 max-w-lg rounded-xl border p-6">
      <h2 className="text-2xl font-semibold">Your data</h2>
      <p className="text-muted-foreground mt-1">
        Download a ZIP with your files and everything we know, or delete it all.{" "}
        <Link href="/privacy" className="underline">
          How we handle your data
        </Link>
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button asChild variant="outline">
          <a href={exportUrl} download>
            <Download aria-hidden className="size-5" /> Download my data
          </a>
        </Button>
        <Button variant="destructive" onClick={() => setOpen(true)}>
          <Trash2 aria-hidden className="size-5" /> Delete account
        </Button>
      </div>
      <ConfirmDelete
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          setEmail("");
        }}
        title="Delete your account?"
        description="All documents, folders, reminders and chats will be deleted for good. Download your data first if you want to keep it."
        confirmLabel="Delete everything"
        disabled={email.trim().toLowerCase() !== me.email.toLowerCase()}
        onConfirm={async () => {
          await api.deleteAccount(email);
          router.replace("/login");
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="confirm-email" className="text-base">
            Type your email address to confirm
          </Label>
          <Input
            id="confirm-email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
      </ConfirmDelete>
    </section>
  );
}
