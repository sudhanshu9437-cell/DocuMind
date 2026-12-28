"use client";

import { LANGUAGES, OTHER_LANGUAGES, textDirection, type Language } from "@documind/shared";
import { BookOpenText, ChevronDown, Eye } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { ErrorText } from "./form";
import { Loading } from "./loading";
import type { Place } from "./page-view";
import { Reveal } from "./reveal";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

const chosen = "border-primary bg-secondary";

interface Props {
  documentId: string;
  onShowSource: (place: Place) => void;
}

/** Explains the document in the language the person reads best. */
export function ExplanationSection(props: Props) {
  const { me } = useMe();
  const [language, setLanguage] = useState<Language>(me.language);
  const isOther = OTHER_LANGUAGES.includes(language);
  return (
    <section>
      <h2 className="text-2xl font-semibold">In simple words</h2>
      <div role="group" aria-label="Language" className="mt-3 flex flex-wrap gap-2">
        {(["en", "hi"] as const).map((key) => (
          <Button
            key={key}
            variant="outline"
            lang={key}
            aria-pressed={key === language}
            className={cn("px-4", key === language ? chosen : "bg-card")}
            onClick={() => setLanguage(key)}
          >
            {LANGUAGES[key].name}
          </Button>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className={cn("px-4", isOther ? chosen : "bg-card")}>
              {isOther ? (
                <>
                  <span lang={language}>{LANGUAGES[language].name}</span>
                  <span className="sr-only">, other languages</span>
                </>
              ) : (
                "Other languages"
              )}
              <ChevronDown aria-hidden className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 w-64">
            <DropdownMenuRadioGroup
              value={language}
              onValueChange={(value) => setLanguage(value as Language)}
            >
              {OTHER_LANGUAGES.map((key) => (
                <DropdownMenuRadioItem key={key} value={key} className="min-h-11 text-base">
                  <span className="flex-1">{LANGUAGES[key].english}</span>
                  <span lang={key} className="text-muted-foreground">
                    {LANGUAGES[key].name}
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <InLanguage key={language} language={language} {...props} />
    </section>
  );
}

function InLanguage({ documentId, language, onShowSource }: Props & { language: Language }) {
  const { data, setData, error, reload } = useLoad(async () => ({
    explanation: await api.explanation(documentId, language),
  }));
  const write = useAction();
  if (!data && !error) {
    // As high as the button that usually follows, so the facts below stay where they are.
    return (
      <div role="status" className="mt-3 h-11">
        <span className="sr-only">Loading…</span>
      </div>
    );
  }
  if (!data) return <Loading error={error} onRetry={() => void reload()} />;
  const { explanation } = data;
  const written = { lang: language, dir: textDirection(language) };

  if (!explanation) {
    return (
      <div className="mt-3">
        <Button
          disabled={write.busy}
          onClick={() =>
            write.run(async () => setData({ explanation: await api.explain(documentId, language) }))
          }
        >
          <BookOpenText aria-hidden className="size-5" />
          {write.busy ? "Writing…" : `Explain in ${LANGUAGES[language].english}`}
        </Button>
        {write.busy && (
          <p role="status" className="text-muted-foreground mt-2">
            This can take half a minute.
          </p>
        )}
        <ErrorText>{write.error}</ErrorText>
      </div>
    );
  }
  return (
    <Reveal later show className="mt-3">
      <div className="bg-card rounded-xl border p-4 sm:p-5">
        <p {...written} className="text-lg">
          {explanation.overview}
        </p>
        <ul className="mt-4 divide-y">
          {explanation.points.map((point, i) => (
            <li key={i} className="py-3">
              <h3 {...written} className="text-lg font-semibold">
                {point.heading}
              </h3>
              <p {...written}>{point.text}</p>
              {point.page && (
                <Button
                  variant="ghost"
                  className="-ml-2 px-2"
                  onClick={() =>
                    onShowSource({ page: point.page!, boxes: [], snippet: point.quote })
                  }
                >
                  <Eye aria-hidden className="size-5" /> Show source
                </Button>
              )}
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground border-t pt-3 text-sm">
          Written by AI. Check important things in the document itself. This is not legal, medical
          or financial advice.
        </p>
      </div>
    </Reveal>
  );
}
