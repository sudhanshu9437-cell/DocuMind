"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ExampleBill } from "@/components/example-bill";
import { ErrorText } from "@/components/form";
import { Logo } from "@/components/logo";
import { CodeInput, PasswordField, TestInboxNotice } from "@/components/password-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { authClient, browserTimeZone } from "@/lib/auth-client";

/** Turns the ?error= code that a failed Google login comes back with into a message. */
function googleError(code: string) {
  if (code === "access_denied") return "Google login was cancelled.";
  // The second code means that an account with this email address already exists.
  if (code === "email_not_verified" || code === "account_not_linked") {
    return "Google has not verified this email address. Create an account with email and password instead.";
  }
  return "Google login did not work. Try again, or use your email and password.";
}

type Mode = "login" | "signup" | "forgot";

const TEXT: Record<Mode, { title: string; hint: string; submit: string; finish: string }> = {
  login: {
    title: "Log in",
    hint: "Welcome back. Use your email and password.",
    submit: "Log in",
    finish: "Log in",
  },
  signup: {
    title: "Create your account",
    hint: "We will send a 6-digit code to check that the email address is yours.",
    submit: "Create account",
    finish: "Finish",
  },
  forgot: {
    title: "Choose a new password",
    hint: "We will send a 6-digit code to your email. Your other devices will be logged out.",
    submit: "Send code",
    finish: "Save password",
  },
};

const OFFLINE = "Cannot reach the server. Check your connection and try again.";

export default function LoginPage() {
  const router = useRouter();
  const session = authClient.useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<Mode>("login");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"form" | "code">("form");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [testInbox, setTestInbox] = useState<string | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);

  useEffect(() => {
    // Email login works without these settings, so a failure here can be ignored.
    api.config().then(
      (config) => {
        setTestInbox(config.testInboxUrl);
        setGoogleEnabled(config.googleEnabled);
      },
      () => {},
    );
  }, []);
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("error");
    if (!code) return;
    setError(googleError(code));
    window.history.replaceState(null, "", "/login"); // so a reload does not show it again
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

  /** Leaves this page for Google, which then sends the browser to /home. */
  const continueWithGoogle = () =>
    run(
      () =>
        authClient.signIn.social({
          provider: "google",
          callbackURL: `${window.location.origin}/home`,
          errorCallbackURL: `${window.location.origin}/login`,
          additionalData: { timezone: browserTimeZone() },
        }),
      googleError("unknown"),
    );

  /** Changes to another form. The email address stays filled in. */
  function open(next: Mode) {
    setMode(next);
    setStep("form");
    setPassword("");
    setCode("");
    setError(undefined);
    setNotice(undefined);
  }

  async function submitForm(event: FormEvent) {
    event.preventDefault();
    if (mode !== "login") {
      if (await sendCode()) setStep("code");
      return;
    }
    const ok = await run(
      () => authClient.signIn.email({ email, password }),
      "Wrong email or password. If you have not set a password yet, choose “Forgot password?”.",
    );
    if (ok) router.replace("/home");
  }

  /** The server saves the password only together with the right code. */
  async function submitCode(otp: string) {
    if (busy) return;
    // The time zone is only saved when this creates a new account.
    const input = { email, otp, password, timezone: browserTimeZone() };
    const ok = await run(
      () => authClient.signIn.emailOtp(input),
      "That code is wrong or has expired. Check it, or ask for a new one.",
    );
    if (ok) router.replace("/home");
    else setCode("");
  }

  const text = TEXT[mode];

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <main className="mx-auto flex w-full max-w-md flex-col px-5 py-4">
        <Logo />
        <div className="flex flex-1 flex-col justify-center py-10">
          {step === "form" ? (
            <form onSubmit={submitForm} className="space-y-5">
              <div>
                <h1 className="text-3xl font-semibold">{text.title}</h1>
                <p className="text-muted-foreground mt-1">{text.hint}</p>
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
              <PasswordField isNew={mode !== "login"} value={password} onChange={setPassword} />
              {mode === "login" && (
                <Button
                  type="button"
                  variant="link"
                  className="-mt-3 px-0"
                  onClick={() => open("forgot")}
                >
                  Forgot password?
                </Button>
              )}
              <ErrorText>{error}</ErrorText>
              <Button type="submit" size="lg" disabled={busy} className="w-full">
                {busy ? "Please wait…" : text.submit}
              </Button>
              {googleEnabled && mode !== "forgot" && (
                <>
                  <p className="text-muted-foreground before:bg-border after:bg-border flex items-center gap-3 before:h-px before:flex-1 after:h-px after:flex-1">
                    or
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={busy}
                    onClick={continueWithGoogle}
                    className="w-full"
                  >
                    <GoogleLogo />
                    Continue with Google
                  </Button>
                </>
              )}
              <p className="flex flex-wrap items-center justify-center gap-x-2">
                {mode === "login" ? "New here?" : "Already have an account?"}
                <Button
                  type="button"
                  variant="link"
                  className="px-0"
                  onClick={() => open(mode === "login" ? "signup" : "login")}
                >
                  {mode === "login" ? "Create an account" : "Back to login"}
                </Button>
              </p>
            </form>
          ) : (
            <form
              className="space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                void submitCode(code);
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
              {testInbox ? (
                <TestInboxNotice url={testInbox} />
              ) : (
                <p className="bg-secondary rounded-lg p-3">
                  Not there after a minute? Look in your <strong>spam</strong> folder and check that
                  the address above is right.
                </p>
              )}
              <div className="space-y-2">
                <Label htmlFor="code" className="text-base">
                  6-digit code
                </Label>
                <CodeInput value={code} onChange={setCode} onComplete={submitCode} />
              </div>
              <ErrorText>{error}</ErrorText>
              {notice && <p role="status">{notice}</p>}
              <Button type="submit" size="lg" disabled={busy || code.length < 6} className="w-full">
                {busy ? "Please wait…" : text.finish}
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
                    setStep("form");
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
      <aside className="bg-primary hidden flex-col justify-center gap-8 p-12 lg:flex">
        <p className="text-primary-foreground mx-auto max-w-md text-4xl leading-snug font-semibold text-balance">
          Your family’s paperwork, understood and remembered.
        </p>
        <ExampleBill onDark />
      </aside>
    </div>
  );
}

function GoogleLogo() {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="size-5">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}
