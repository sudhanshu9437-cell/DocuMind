"use client";

import { FlaskConical } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ExampleBill } from "@/components/example-bill";
import { ErrorText } from "@/components/form";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { authClient, browserTimeZone } from "@/lib/auth-client";

const OFFLINE = "Cannot reach the server. Check your connection and try again.";

export default function LoginPage() {
  const router = useRouter();
  const session = authClient.useSession();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [testInbox, setTestInbox] = useState<string | null>(null);

  useEffect(() => {
    // Only affects a hint, so a failure here can be ignored.
    api.config().then(
      (config) => setTestInbox(config.testInboxUrl),
      () => {},
    );
  }, []);
  useEffect(() => {
    if (session.data) router.replace("/home");
  }, [session.data, router]);

  /** Runs one request and returns true if it worked. */
  async function run(
    action: () => Promise<{ error: { status: number } | null }>,
    fallback: string,
  ) {
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const { error: failed } = await action();
      if (!failed) return true;
      setError(
        failed.status === 429
          ? "Too many attempts. Please wait a few minutes and try again."
          : fallback,
      );
    } catch {
      setError(OFFLINE);
    } finally {
      setBusy(false);
    }
    return false;
  }

  const sendCode = () =>
    run(
      () => authClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" }),
      "We could not send the code. Check the email address and try again.",
    );

  async function submitEmail(event: FormEvent) {
    event.preventDefault();
    if (await sendCode()) setStep("code");
  }

  async function logIn(otp: string) {
    if (busy) return;
    // The time zone is only saved when this creates a new account.
    const input = { email, otp, timezone: browserTimeZone() };
    const ok = await run(
      () => authClient.signIn.emailOtp(input),
      "That code is wrong or has expired. Check it, or ask for a new one.",
    );
    if (ok) router.replace("/home");
    else setCode("");
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <main className="mx-auto flex w-full max-w-md flex-col px-5 py-4">
        <Logo />
        <div className="flex flex-1 flex-col justify-center py-10">
          {step === "email" ? (
            <form onSubmit={submitEmail} className="space-y-5">
              <div>
                <h1 className="text-3xl font-semibold">Log in or sign up</h1>
                <p className="text-muted-foreground mt-1">
                  Enter your email and we will send a 6-digit code. No password needed.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="email" className="text-base">
                  Email address
                </Label>
                <Input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  className="bg-card"
                  value={email}
                  onChange={(e) => setEmail(e.target.value.trim())}
                />
              </div>
              <ErrorText>{error}</ErrorText>
              <Button type="submit" size="lg" disabled={busy} className="w-full">
                {busy ? "Sending…" : "Send login code"}
              </Button>
            </form>
          ) : (
            <form
              className="space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                void logIn(code);
              }}
            >
              <div>
                <h1 className="text-3xl font-semibold">Enter your code</h1>
                <p className="text-muted-foreground mt-1">
                  {testInbox ? "Code created for " : "We sent a 6-digit code to "}
                  <strong className="text-foreground break-all">{email}</strong>. It works for 5
                  minutes.
                </p>
              </div>
              {testInbox && <TestInboxNotice url={testInbox} />}
              <div className="space-y-2">
                <Label htmlFor="code" className="text-base">
                  Login code
                </Label>
                <InputOTP
                  id="code"
                  autoFocus
                  maxLength={6}
                  pattern="^[0-9]*$"
                  value={code}
                  onChange={setCode}
                  onComplete={logIn}
                  containerClassName="w-full"
                >
                  <InputOTPGroup className="w-full">
                    {Array.from({ length: 6 }, (_, i) => (
                      <InputOTPSlot key={i} index={i} />
                    ))}
                  </InputOTPGroup>
                </InputOTP>
              </div>
              <ErrorText>{error}</ErrorText>
              {notice && <p role="status">{notice}</p>}
              <Button type="submit" size="lg" disabled={busy || code.length < 6} className="w-full">
                {busy ? "Please wait…" : "Log in"}
              </Button>
              <div className="flex flex-wrap justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={async () => {
                    setCode("");
                    if (await sendCode()) setNotice("New code created. Use the latest one.");
                  }}
                >
                  Send a new code
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setStep("email");
                    setCode("");
                    setError(undefined);
                    setNotice(undefined);
                  }}
                >
                  Change email
                </Button>
              </div>
            </form>
          )}
        </div>
      </main>
      <aside className="bg-secondary hidden flex-col justify-center gap-8 p-12 lg:flex">
        <p className="text-secondary-foreground mx-auto max-w-md text-3xl leading-snug font-semibold text-balance">
          Your family’s paperwork, understood and remembered.
        </p>
        <ExampleBill />
      </aside>
    </div>
  );
}

function TestInboxNotice({ url }: { url: string }) {
  return (
    <div className="bg-marigold-soft space-y-3 rounded-xl p-4">
      <p className="flex gap-2">
        <FlaskConical aria-hidden className="mt-0.5 size-5 shrink-0" />
        <span>
          <strong>Test mode.</strong> This email was not sent to your real inbox. Your code is in
          the test inbox on this computer.
        </span>
      </p>
      <Button asChild variant="outline" className="w-full">
        <a href={url} target="_blank" rel="noreferrer">
          Open test inbox
        </a>
      </Button>
    </div>
  );
}
