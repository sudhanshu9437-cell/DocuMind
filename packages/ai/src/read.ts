import { existsSync } from "node:fs";
import { join } from "node:path";
import { MAX_PAGES, type FileMime } from "@documind/shared";
import sharp from "sharp";
import { getDocumentProxy, renderPageAsImage } from "unpdf";
import { DocumentError, type AiProvider } from "./provider.ts";

/** A piece of printed text and its place: x, y, width, height as fractions of the page. */
interface Item {
  start: number;
  end: number;
  box: [number, number, number, number];
}
export interface ReadPage {
  number: number;
  text: string;
  ocrUsed: boolean;
  image: Uint8Array;
  /** Empty for photos and scans, where positions are not known. */
  items: Item[];
}

const PAGE_WIDTH = 1240;
const PAGE_HEIGHT = 1754;
/** With fewer letters than this a PDF page is treated as a scan. */
const MIN_LETTERS = 20;

const letters = (text: string) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length;

export async function readFile(
  bytes: Uint8Array,
  mime: FileMime,
  provider: Pick<AiProvider, "readImage">,
): Promise<{ pages: ReadPage[]; thumbnail: Uint8Array }> {
  const pages =
    mime === "application/pdf"
      ? await readPdf(bytes, provider)
      : [await readPhoto(bytes, provider)];
  if (letters(pages.map((p) => p.text).join("")) < 5) throw new DocumentError("no_text");
  const thumbnail = await sharp(pages[0]!.image)
    .resize(320, 420, { fit: "cover", position: "top" })
    .webp({ quality: 70 })
    .toBuffer();
  return { pages, thumbnail };
}

async function readPhoto(
  bytes: Uint8Array,
  provider: Pick<AiProvider, "readImage">,
): Promise<ReadPage> {
  let upright: Buffer;
  try {
    // rotate() applies the camera's orientation. Re-encoding drops GPS and other metadata.
    upright = await sharp(bytes)
      .rotate()
      .resize(2200, 2200, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "white" })
      .jpeg({ quality: 88 })
      .toBuffer();
  } catch {
    throw new DocumentError("unreadable_file");
  }
  const image = await sharp(upright).webp({ quality: 80 }).toBuffer();
  const text = clean(await provider.readImage(upright));
  return { number: 1, text, ocrUsed: true, image, items: [] };
}

/**
 * Many PDFs name a common font without containing it. Servers often have no fonts at all, and the
 * page picture would then have no letters, so the fonts come with the app.
 */
function fontOptions() {
  const folder = [
    join(import.meta.dirname ?? "", "../node_modules/pdfjs-dist"),
    join(process.cwd(), "../../packages/ai/node_modules/pdfjs-dist"), // inside the website's build
  ].find((path) => existsSync(path));
  if (!folder) return {};
  return {
    useSystemFonts: false,
    standardFontDataUrl: `${join(folder, "standard_fonts")}/`,
    cMapUrl: `${join(folder, "cmaps")}/`,
    cMapPacked: true,
  };
}

async function readPdf(
  bytes: Uint8Array,
  provider: Pick<AiProvider, "readImage">,
): Promise<ReadPage[]> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    // pdf.js takes over the buffer it is given, so hand it a copy.
    pdf = await getDocumentProxy(bytes.slice(), fontOptions());
  } catch (error) {
    const locked = (error as Error).name === "PasswordException";
    throw new DocumentError(locked ? "password_protected" : "unreadable_file");
  }
  try {
    if (pdf.numPages > MAX_PAGES) throw new DocumentError("too_many_pages");
    const pages: ReadPage[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const view = page.getViewport({ scale: 1 });
      const layout = layoutText((await page.getTextContent()).items, view);
      // Fixed output size, so a page that claims to be enormous cannot use up all memory.
      const scale = Math.min(PAGE_WIDTH / view.width, PAGE_HEIGHT / view.height);
      const png = Buffer.from(
        await renderPageAsImage(pdf, number, {
          canvasImport: () => import("@napi-rs/canvas"),
          scale,
        }),
      );
      const image = await sharp(png).webp({ quality: 80 }).toBuffer();
      page.cleanup();
      if (letters(layout.text) >= MIN_LETTERS) {
        pages.push({ number, ...layout, ocrUsed: false, image });
        continue;
      }
      const jpeg = await sharp(png)
        .flatten({ background: "white" })
        .jpeg({ quality: 88 })
        .toBuffer();
      const blank = (await sharp(jpeg).stats()).channels.every((c) => c.stdev < 1);
      const text = blank ? layout.text : clean(await provider.readImage(jpeg));
      pages.push({ number, text, ocrUsed: !blank, image, items: [] });
    }
    return pages;
  } finally {
    await pdf.loadingTask.destroy();
  }
}

type TextItems = Awaited<
  ReturnType<
    Awaited<ReturnType<Awaited<ReturnType<typeof getDocumentProxy>>["getPage"]>>["getTextContent"]
  >
>["items"];

/** Joins the printed pieces into lines and remembers where each piece is on the page. */
function layoutText(
  raw: TextItems,
  view: {
    width: number;
    height: number;
    convertToViewportPoint(x: number, y: number): number[];
  },
): { text: string; items: Item[] } {
  let text = "";
  const items: Item[] = [];
  let last: { x: number; y: number; height: number } | undefined;
  for (const item of raw) {
    if (!("str" in item) || item.str === "") continue;
    const [x, y] = view.convertToViewportPoint(item.transform[4], item.transform[5]) as [
      number,
      number,
    ];
    const height = item.height || Math.abs(item.transform[3]) || 10;
    if (last) {
      const newLine = Math.abs(y - last.y) > Math.max(height, last.height) * 0.5;
      const gap = x - last.x;
      if (newLine) text += "\n";
      // Two spaces mark a new column, one space a normal gap.
      else if (gap > height * 1.5 && !text.endsWith("  ")) text += "  ";
      else if (gap > height * 0.15 && !/\s$/.test(text)) text += " ";
    }
    const str = clean(item.str, false);
    items.push({
      start: text.length,
      end: text.length + str.length,
      box: [
        x / view.width,
        (y - height) / view.height,
        item.width / view.width,
        (height * 1.25) / view.height,
      ],
    });
    text += str;
    last = { x: x + item.width, y, height };
  }
  return { text, items };
}

/** Removes characters PostgreSQL cannot store or that would break lines. */
function clean(text: string, trim = true): string {
  const result = text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ");
  return trim ? result.trim() : result;
}
