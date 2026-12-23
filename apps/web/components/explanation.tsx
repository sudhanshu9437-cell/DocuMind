"use client";

import { LANGUAGE_KEYS, LANGUAGES, type Language } from "@documind/shared";
import { BookOpenText, Eye } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";
import { useMe } from "./app-shell";
import { ErrorText } from "./form";
import { Loading } from "./loading";
import type { Place } from "./page-view";
import { Button } from "./ui/button";

interface Props {
  documentId: string;
  onShowSource: (place: Place) => void;
}

/** Explains the document in the language the person reads best. */
export function ExplanationSection(props: Props) {
  const { me } = useMe();
  const [language, setLanguage] = useState<Language>(me.language);
  return (
    <section>
      <h2 className="text-2xl font-semibold">In simple words</h2>
      <fieldset className="mt-3 flex flex-wrap gap-2">
        <legend className="sr-only">Language</legend>
        {LANGUAGE_KEYS.map((key) => (
          <label
            key={key}
            lang={key}
            className={cn(
              "has-focus-visible:ring-ring/50 inline-flex min-h-11 cursor-pointer items-center rounded-lg border px-4 font-medium has-focus-visible:ring-3",
              key === language ? "border-primary bg-secondary" : "bg-card",
            )}
          >
            <input
              type="radio"
              name="explanation-language"
              className="sr-only"
              checked={key === language}
              onChange={() => setLanguage(key)}
            />
            {LANGUAGES[key].name}
          </label>
        ))}
      </fieldset>
      <InLanguage key={language} language={language} {...props} />
    </section>
  );
}

function InLanguage({ documentId, language, onShowSource }: Props & { language: Language }) {
  const { data, setData, error, reload } = useLoad(async () => ({
    explanation: await api.explanation(documentId, language),
  }));
  const write = useAction();
  if (!data) return <Loading error={error} onRetry={() => void reload()} />;
  const { explanation } = data;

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
    <div className="bg-card mt-3 rounded-xl border p-4 sm:p-5">
      <p lang={language} className="text-lg">
        {explanation.overview}
      </p>
      <ul className="mt-4 divide-y">
        {explanation.points.map((point, i) => (
          <li key={i} className="py-3">
            <h3 lang={language} className="text-lg font-semibold">
              {point.heading}
            </h3>
            <p lang={language}>{point.text}</p>
            {point.page && (
              <Button
                variant="ghost"
                className="-ml-2 px-2"
                onClick={() => onShowSource({ page: point.page!, boxes: [], snippet: point.quote })}
              >
                <Eye aria-hidden className="size-5" /> Show source
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground border-t pt-3 text-sm">
        Written by AI. Check important things in the document itself. This is not legal, medical or
        financial advice.
      </p>
    </div>
  );
}
