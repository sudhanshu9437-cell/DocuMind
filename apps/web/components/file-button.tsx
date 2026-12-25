"use client";

import { Download, ExternalLink } from "lucide-react";
import { useAction } from "@/lib/use-action";
import { ErrorText } from "./form";
import { Button } from "./ui/button";

/** Opens a file in a new tab. The link is made on demand, because it only works for minutes. */
export function OpenOriginal({ getUrl }: { getUrl: () => Promise<string> }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => {
          // Opened before the request, otherwise the browser blocks the new tab.
          const tab = window.open("about:blank");
          void run(async () => {
            try {
              const url = await getUrl();
              if (tab) {
                tab.opener = null;
                tab.location.href = url;
              } else window.location.href = url;
            } catch (e) {
              tab?.close();
              throw e;
            }
          });
        }}
      >
        <ExternalLink aria-hidden className="size-5" /> Open original
      </Button>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

/** The link tells the browser to save the file, so this page stays open. */
export function DownloadButton({ getUrl }: { getUrl: () => Promise<string> }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => run(async () => window.location.assign(await getUrl()))}
      >
        <Download aria-hidden className="size-5" /> Download
      </Button>
      <ErrorText>{error}</ErrorText>
    </>
  );
}
