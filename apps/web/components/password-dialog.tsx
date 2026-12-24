"use client";

import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { useMe } from "./app-shell";
import { ErrorText } from "./form";
import { CodeInput, PasswordField, TestInboxNotice } from "./password-fields";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Label } from "./ui/label";

/** Sets a new password for the logged-in user. The server only accepts it with an emailed code. */
export function PasswordDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="p-6 text-base">
        <PasswordForm onSaved={props.onSaved} />
      </DialogContent>
    </Dialog>
  );
}

function PasswordForm({ onSaved }: { onSaved: () => void }) {
  const { me, config } = useMe();
  const [step, setStep] = useState<"password" | "code">("password");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function run(
    action: () => Promise<{ error: { status: number } | null }>,
    fallback: string,
  ) {
    setBusy(true);
    setError(undefined);
    try {
      const { error: failed } = await action();
      if (!failed) return true;
      setError(
        failed.status === 429
          ? "Too many attempts. Please wait a few minutes and try again."
          : fallback,
      );
    } catch {
      setError("Cannot reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
    return false;
  }

  async function save(otp: string) {
    if (busy) return;
    const ok = await run(
      () => authClient.signIn.emailOtp({ email: me.email, otp, ...{ password } }),
      "That code is wrong or has expired. Close this window and try again.",
    );
    if (ok) onSaved();
    else setCode("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (step === "code") return save(code);
    const ok = await run(
      () => authClient.emailOtp.sendVerificationOtp({ email: me.email, type: "sign-in" }),
      "We could not send the code. Please try again.",
    );
    if (ok) setStep("code");
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle className="text-2xl font-semibold">Choose a new password</DialogTitle>
        <DialogDescription className="text-base">
          {step === "password"
            ? "We will send a 6-digit code to your email to check that it is you."
            : `Enter the code for ${me.email}. It works for 5 minutes.`}
        </DialogDescription>
      </DialogHeader>
      {step === "password" ? (
        <PasswordField isNew value={password} onChange={setPassword} />
      ) : (
        <>
          {config.testInboxUrl && <TestInboxNotice url={config.testInboxUrl} />}
          <div className="space-y-2">
            <Label htmlFor="code" className="text-base">
              6-digit code
            </Label>
            <CodeInput value={code} onChange={setCode} onComplete={save} />
          </div>
        </>
      )}
      <ErrorText>{error}</ErrorText>
      <Button
        type="submit"
        size="lg"
        className="w-full"
        disabled={busy || (step === "code" && code.length < 6)}
      >
        {busy ? "Please wait…" : step === "password" ? "Send code" : "Save password"}
      </Button>
    </form>
  );
}
