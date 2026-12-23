"use client";

import { LANGUAGE_KEYS, LANGUAGES, type Language } from "@documind/shared";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { browserTimeZone } from "@/lib/auth-client";
import { useAction } from "@/lib/use-action";
import { useMe } from "./app-shell";
import { ErrorText, selectClass } from "./form";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

export function SettingsForm() {
  const { me, setMe } = useMe();
  const [name, setName] = useState(me.name);
  const [timezone, setTimezone] = useState(me.timezone);
  const [language, setLanguage] = useState<Language>(me.language);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  // Browsers may list a zone under an older name (Asia/Calcutta), so keep the saved one too.
  const zones = [
    ...new Set([me.timezone, browserTimeZone(), ...Intl.supportedValuesOf("timeZone")]),
  ].sort();

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      setMe(await api.updateMe({ name, timezone, language }));
      setSaved(true);
    });
  }

  return (
    <>
      <h1 className="text-3xl font-semibold">Settings</h1>
      <form
        onSubmit={submit}
        onChange={() => setSaved(false)}
        className="bg-card mt-6 max-w-lg space-y-5 rounded-xl border p-6"
      >
        <p>
          <span className="text-muted-foreground block">Logged in as</span>
          <span className="font-medium break-all">{me.email}</span>
        </p>
        <div className="space-y-2">
          <Label htmlFor="name" className="text-base">
            Your name
          </Label>
          <Input
            id="name"
            maxLength={80}
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="language" className="text-base">
            Language for explanations
          </Label>
          <select
            id="language"
            className={selectClass}
            value={language}
            onChange={(e) => setLanguage(e.target.value as Language)}
          >
            {LANGUAGE_KEYS.map((key) => (
              <option key={key} value={key} lang={key}>
                {LANGUAGES[key].name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="timezone" className="text-base">
            Time zone
          </Label>
          <select
            id="timezone"
            aria-describedby="timezone-help"
            className={selectClass}
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
          >
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replaceAll("_", " ")}
              </option>
            ))}
          </select>
          <p id="timezone-help" className="text-muted-foreground">
            Reminders will use this time zone.
          </p>
        </div>
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center gap-4">
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
          {saved && <p role="status">Saved.</p>}
        </div>
      </form>
    </>
  );
}
