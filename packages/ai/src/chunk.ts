const SIZE = 900;
const OVERLAP = 150;

/** Splits page text into overlapping pieces for search, cutting at line ends if possible. */
export function chunkPages(pages: { number: number; text: string }[]) {
  const chunks: { pageNumber: number; content: string }[] = [];
  for (const { number, text } of pages) {
    let start = 0;
    while (start < text.length) {
      let end = Math.min(text.length, start + SIZE);
      if (end < text.length) {
        const cut = Math.max(text.lastIndexOf("\n", end), text.lastIndexOf(". ", end) + 1);
        if (cut > start + SIZE / 2) end = cut;
      }
      const content = text.slice(start, end).trim();
      if (/[\p{L}\p{N}]/u.test(content)) chunks.push({ pageNumber: number, content });
      if (end >= text.length) break;
      start = end - OVERLAP;
    }
  }
  return chunks;
}
