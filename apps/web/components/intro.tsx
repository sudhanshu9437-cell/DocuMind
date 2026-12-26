"use client";

import { APP_NAME } from "@documind/config/web";
import { Car, GraduationCap, HeartPulse, IdCard, PlugZap } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { Button } from "./ui/button";

/** Shown once per visit. Coming back to this page inside the app does not repeat it. */
let played = false;

/** Where each loose paper starts, relative to the middle of the screen. */
const PAPERS = [
  { x: "-42vw", y: "-30vh", r: "-28deg" },
  { x: "38vw", y: "-34vh", r: "22deg" },
  { x: "-34vw", y: "32vh", r: "18deg" },
  { x: "44vw", y: "26vh", r: "-16deg" },
  { x: "-4vw", y: "-48vh", r: "9deg" },
  { x: "6vw", y: "46vh", r: "-12deg" },
];
const PLACES = [PlugZap, HeartPulse, IdCard, Car, GraduationCap];

export function Intro() {
  const [visible, setVisible] = useState(() => !played);
  useEffect(() => {
    played = true;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setVisible(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!visible) return null;

  return (
    <div data-testid="intro" className="motion-reduce:hidden">
      {/* Follows a moment later, so the page seems to have a marigold edge while it turns. */}
      <div
        aria-hidden
        className="bg-marigold intro-leave fixed inset-0 z-50 [--leave:3000ms]"
        onAnimationEnd={() => setVisible(false)}
      />
      <div className="intro-leave fixed inset-0 z-50 grid place-items-center overflow-hidden bg-[oklch(0.17_0.03_167)] text-white">
        <div aria-hidden className="grid place-items-center">
          <div className="relative grid size-36 place-items-center sm:size-44">
            <span className="intro-glow absolute -inset-16 rounded-full bg-[radial-gradient(circle,oklch(0.8_0.16_76/0.35),oklch(0.55_0.12_164/0.25)_45%,transparent_70%)]" />
            {PAPERS.map((paper, i) => (
              <span
                key={i}
                className="intro-paper absolute flex h-28 w-20 flex-col gap-2 rounded-md bg-white p-3 shadow-2xl"
                style={
                  {
                    "--x": paper.x,
                    "--y": paper.y,
                    "--r": paper.r,
                    animationDelay: `${i * 55}ms`,
                  } as CSSProperties
                }
              >
                <span className="h-1.5 w-2/3 rounded-full bg-[oklch(0.45_0.08_164)]" />
                <span className="h-1 rounded-full bg-black/15" />
                <span className="h-1 rounded-full bg-black/15" />
                <span
                  className={
                    i % 2 ? "bg-marigold h-1.5 w-1/2 rounded-full" : "h-1 rounded-full bg-black/15"
                  }
                />
              </span>
            ))}
            <svg viewBox="84 64 344 384" className="relative size-full overflow-visible">
              <path
                className="intro-draw"
                pathLength={1}
                fill="#fff"
                stroke="#fff"
                strokeWidth={8}
                fillRule="evenodd"
                d="M196 104h40a152 152 0 0 1 0 304h-88a24 24 0 0 1-24-24V176zM212 200a16 16 0 0 0-16 16v104a16 16 0 0 0 16 16h24a68 68 0 0 0 0-136z"
              />
              <path className="fill-marigold intro-fold" d="M196 104v48a24 24 0 0 1-24 24h-48z" />
            </svg>
          </div>
          <p className="mt-5 flex overflow-hidden text-5xl font-semibold tracking-tight sm:text-6xl">
            {[...APP_NAME].map((letter, i) => (
              <span
                key={i}
                className="intro-letter"
                style={{ animationDelay: `${1450 + i * 45}ms` }}
              >
                {letter}
              </span>
            ))}
          </p>
          <div className="mt-6 flex gap-5">
            {PLACES.map((Icon, i) => (
              <Icon
                key={i}
                className="text-marigold intro-light size-6"
                style={{ animationDelay: `${1750 + i * 150}ms` }}
              />
            ))}
          </div>
        </div>
        <Button
          variant="ghost"
          className="absolute top-4 right-4 border-white/30 text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15"
          onClick={() => setVisible(false)}
        >
          Skip intro
        </Button>
      </div>
    </div>
  );
}
