"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { THEME_KEY } from "@/lib/theme-script";
import { Button } from "./ui/button";

type Theme = "light" | "dark" | "system";
const listeners = new Set<() => void>();
const deviceIsDark = () => window.matchMedia("(prefers-color-scheme: dark)");

function savedTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system"; // storage can be blocked
  }
}

function apply() {
  const theme = savedTheme();
  const dark = theme === "dark" || (theme === "system" && deviceIsDark().matches);
  document.documentElement.classList.toggle("dark", dark);
  listeners.forEach((listener) => listener());
}

function setTheme(theme: Theme) {
  try {
    if (theme === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Without storage the choice cannot be kept.
  }
  apply();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const device = deviceIsDark();
  device.addEventListener("change", apply);
  window.addEventListener("storage", apply); // changed in another tab
  return () => {
    listeners.delete(listener);
    device.removeEventListener("change", apply);
    window.removeEventListener("storage", apply);
  };
}

/** Switches between light and dark. The icons follow the page, so nothing flickers on load. */
export function ThemeToggle() {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Switch between light and dark"
      onClick={() =>
        setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark")
      }
    >
      <Moon aria-hidden className="size-5 dark:hidden" />
      <Sun aria-hidden className="hidden size-5 dark:block" />
    </Button>
  );
}

const CHOICES = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Same as device", icon: Monitor },
] as const;

export function ThemeSettings() {
  const theme = useSyncExternalStore<Theme>(subscribe, savedTheme, () => "system");
  return (
    <fieldset className="surface mt-6 max-w-2xl p-5 sm:p-6">
      <legend className="float-left mb-3 text-xl font-semibold">Theme</legend>
      <div className="clear-both grid grid-cols-3 gap-2">
        {CHOICES.map(({ value, label, icon: Icon }) => (
          <label
            key={value}
            className="has-checked:border-primary has-checked:bg-secondary has-focus-visible:ring-ring/50 flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border p-2 text-center leading-tight has-focus-visible:ring-3"
          >
            <input
              type="radio"
              name="theme"
              className="sr-only"
              checked={theme === value}
              onChange={() => setTheme(value)}
            />
            <Icon aria-hidden className="size-6" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
