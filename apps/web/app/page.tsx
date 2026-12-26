import { Car, HeartPulse, Lock, PlugZap, ReceiptText, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { ExampleBill } from "@/components/example-bill";
import { Intro } from "@/components/intro";
import { Logo } from "@/components/logo";
import { StartButton } from "@/components/start-button";
import { ThemeToggle } from "@/components/theme";

const STEPS = [
  {
    title: "Add a bill, policy or certificate",
    text: "Use a PDF or a phone photo. Keep each person's papers in their own folder.",
  },
  {
    title: "Check what we found",
    text: "Dates, amounts and policy details, each shown with the place it came from.",
  },
  {
    title: "Get reminded in time",
    text: "You confirm a date once. Reminders arrive before it is due, in your time zone.",
  },
];

const DOCUMENTS = [
  { icon: PlugZap, label: "Electricity bills" },
  { icon: HeartPulse, label: "Health insurance" },
  { icon: ShieldCheck, label: "Life insurance (LIC)" },
  { icon: Car, label: "Vehicle insurance and PUC" },
  { icon: ReceiptText, label: "Warranty cards" },
];

export default function LandingPage() {
  return (
    <div className="mx-auto max-w-6xl px-5">
      <Intro />
      <header className="flex items-center justify-between py-4">
        <Logo />
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <StartButton variant="outline" signedOutLabel="Log in" />
        </div>
      </header>

      <main>
        <section className="grid items-center gap-12 py-10 lg:grid-cols-[1.1fr_1fr] lg:py-20">
          <div>
            <h1 className="text-4xl leading-[1.08] font-semibold tracking-tight sm:text-5xl lg:text-6xl">
              Never miss a due date in your family’s paperwork
            </h1>
            <p className="text-muted-foreground mt-5 max-w-[52ch] text-lg">
              Bills, insurance, PUC and warranties for you and your parents, in one private place
              that reads them and remembers the dates.
            </p>
            <div className="mt-8">
              <StartButton size="lg" signedOutLabel="Add your first document" />
            </div>
          </div>
          <ExampleBill />
        </section>

        <section className="py-14">
          <h2 className="text-3xl font-semibold">How it works</h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="surface scroll-rise p-6">
                <span className="bg-marigold-soft grid size-10 place-items-center rounded-full text-lg font-semibold">
                  {i + 1}
                </span>
                <h3 className="mt-4 text-xl font-semibold">{step.title}</h3>
                <p className="text-muted-foreground mt-1">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="grid gap-10 py-14 md:grid-cols-2">
          <div>
            <h2 className="text-3xl font-semibold">Made for Indian documents</h2>
            <ul className="mt-6 grid gap-3">
              {DOCUMENTS.map(({ icon: Icon, label }) => (
                <li key={label} className="surface flex items-center gap-4 px-5 py-3.5 text-lg">
                  <Icon aria-hidden className="text-primary size-6" /> {label}
                </li>
              ))}
            </ul>
          </div>
          <div className="bg-panel text-panel-foreground folded-corner self-start rounded-2xl p-6 sm:p-8">
            <Lock aria-hidden className="size-7" />
            <h2 className="mt-3 text-2xl font-semibold">Private by default</h2>
            <p className="mt-2 max-w-[48ch]">
              Only you can open your folders. ID numbers are stored encrypted. You can download or
              delete everything at any time.
            </p>
            <Link href="/privacy" className="mt-3 inline-block py-2 font-medium underline">
              How we handle your data
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
