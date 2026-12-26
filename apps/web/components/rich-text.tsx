import { Fragment, type ReactNode } from "react";

const bold = (line: string): ReactNode[] =>
  line
    .split(/\*\*(.+?)\*\*/)
    .map((part, i) =>
      i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>,
    );

/** Shows the little formatting answers use: **bold** and lines that start with "- ". */
export function RichText({ children }: { children: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of children.split("\n")) {
    if (!line.trim()) {
      blocks.push({ list: false, lines: [] });
      continue;
    }
    const item = /^\s*[-*•]\s+(.*)/.exec(line);
    const last = blocks.at(-1);
    const list = Boolean(item);
    if (last && last.list === list && last.lines.length > 0) last.lines.push(item?.[1] ?? line);
    else blocks.push({ list, lines: [item?.[1] ?? line] });
  }
  return (
    <div className="space-y-2.5 text-lg break-words">
      {blocks
        .filter((b) => b.lines.length > 0)
        .map(({ list, lines }, i) =>
          list ? (
            <ul key={i} className="list-disc space-y-1 pl-6">
              {lines.map((line, n) => (
                <li key={n}>{bold(line)}</li>
              ))}
            </ul>
          ) : (
            <p key={i} className="whitespace-pre-wrap">
              {bold(lines.join("\n"))}
            </p>
          ),
        )}
    </div>
  );
}

/** The same text without formatting, for copying and reading aloud. */
export const plainText = (text: string) => text.replace(/\*\*(.+?)\*\*/g, "$1");
