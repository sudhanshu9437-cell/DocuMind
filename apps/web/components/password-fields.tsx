"use client";

import { PASSWORD_MAX, PASSWORD_MIN } from "@documind/shared";
import { Eye, EyeOff, FlaskConical } from "lucide-react";
import { useState } from "react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "./ui/input-otp";
import { Label } from "./ui/label";

export function PasswordField(props: {
  isNew: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="space-y-2">
      <Label htmlFor="password" className="text-base">
        {/* Same label in every form, so password managers and screen readers find it. */}
        Password
      </Label>
      <div className="relative">
        <Input
          id="password"
          type={visible ? "text" : "password"}
          required
          minLength={props.isNew ? PASSWORD_MIN : undefined}
          maxLength={PASSWORD_MAX}
          autoComplete={props.isNew ? "new-password" : "current-password"}
          aria-describedby={props.isNew ? "password-hint" : undefined}
          className="bg-card pr-12 [&::-ms-reveal]:hidden"
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={visible ? "Hide password" : "Show password"}
          className="absolute top-0 right-0"
          onClick={() => setVisible(!visible)}
        >
          <Icon aria-hidden className="size-5" />
        </Button>
      </div>
      {props.isNew && (
        <p id="password-hint" className="text-muted-foreground">
          At least {PASSWORD_MIN} characters.
        </p>
      )}
    </div>
  );
}

/** Six boxes for the emailed code. Needs a label with htmlFor="code". */
export function CodeInput(props: {
  value: string;
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
}) {
  return (
    <InputOTP
      id="code"
      autoFocus
      maxLength={6}
      pattern="^[0-9]*$"
      containerClassName="w-full"
      {...props}
    >
      <InputOTPGroup className="w-full">
        {Array.from({ length: 6 }, (_, i) => (
          <InputOTPSlot key={i} index={i} />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}

export function TestInboxNotice({ url }: { url: string }) {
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
