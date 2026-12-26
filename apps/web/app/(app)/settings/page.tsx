import type { Metadata } from "next";
import { AccountData } from "@/components/account-data";
import { SettingsForm } from "@/components/settings-form";
import { ThemeSettings } from "@/components/theme";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <SettingsForm />
      <ThemeSettings />
      <AccountData />
    </>
  );
}
