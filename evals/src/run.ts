import { existsSync } from "node:fs";
import { mkdir, readFile as readBytes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { answerQuestion, createAiProvider, normalize, type Source } from "@documind/ai";
import { chunkPages, readFile, understand } from "@documind/ai/pipeline";
import { samplePdf, samplePhoto, SAMPLES } from "@documind/ai/samples";
import { env } from "@documind/config";
import {
  dateIn,
  detectFileType,
  DOCUMENT_TYPES,
  documentTypeSchema,
  formatAmount,
  formatDate,
} from "@documind/shared";
import { z } from "zod";

const root = join(import.meta.dirname, "..");

const labelsSchema = z.array(
  z.object({
    file: z.string(),
    docType: documentTypeSchema,
    /** The correct value per field. Leave out fields the document does not show. */
    fields: z.record(z.string(), z.string()).default({}),
    /** `answer` is text the answer must contain, or null if the document does not say. */
    questions: z.array(z.object({ ask: z.string(), answer: z.string().nullable() })).default([]),
  }),
);
type Label = z.infer<typeof labelsSchema>[number];
interface Case extends Label {
  bytes: Uint8Array;
}

async function realDocuments(): Promise<Case[]> {
  const file = join(root, "labels.json");
  if (!existsSync(file)) throw new Error("evals/labels.json is missing. See evals/README.md.");
  const labels = labelsSchema.parse(JSON.parse(await readBytes(file, "utf8")));
  return Promise.all(
    labels.map(async (l) => ({ ...l, bytes: await readBytes(join(root, "documents", l.file)) })),
  );
}

/** Made-up documents. They are easy, so these numbers only show that nothing is broken. */
async function samples(): Promise<Case[]> {
  const cases = await Promise.all(
    SAMPLES.map(async ({ name, docType, lines, expected }) => {
      const [key, value] = Object.entries(expected).at(-1)!;
      const definition = DOCUMENT_TYPES[documentTypeSchema.parse(docType)].fields[key];
      const label = {
        docType: documentTypeSchema.parse(docType),
        fields: expected,
        questions: [
          ...(definition?.type === "date"
            ? [{ ask: `When is the ${definition.label}?`, answer: formatDate(value) }]
            : []),
          { ask: "What is the name of the family doctor?", answer: null },
        ],
      };
      return [
        { ...label, file: `${name}.pdf`, bytes: await samplePdf(lines) },
        { ...label, file: `${name}.jpg`, bytes: await samplePhoto(lines) },
      ];
    }),
  );
  return cases.flat();
}

const useSamples = process.argv.includes("--samples");
const cases = useSamples ? await samples() : await realDocuments();
const ai = createAiProvider(env);
const today = dateIn("Asia/Kolkata");

const score = {
  types: [] as boolean[],
  /** Found and right, out of all labelled fields. */
  fields: {} as Record<string, boolean[]>,
  wrong: 0,
  missing: 0,
  citations: [] as boolean[],
  answers: [] as boolean[],
  abstentions: [] as boolean[],
  seconds: [] as number[],
  failed: [] as string[],
};
const problems: string[] = [];

for (const doc of cases) {
  try {
    const started = performance.now();
    const type = detectFileType(doc.bytes);
    if (!type || type === "heic") throw new Error("not a PDF, JPG or PNG");
    const { pages } = await readFile(doc.bytes, type, ai);
    const result = await understand(pages, ai);
    score.seconds.push((performance.now() - started) / 1000);

    score.types.push(result.docType === doc.docType);
    if (result.docType !== doc.docType) problems.push(`${doc.file}: type ${result.docType}`);
    for (const [key, expected] of Object.entries(doc.fields)) {
      const type = DOCUMENT_TYPES[doc.docType].fields[key]?.type;
      const wanted = (type && normalize(type, expected)) ?? expected;
      const got = result.facts.find((f) => f.key === key)?.normalizedValue;
      const same = (s = "") =>
        s
          .replace(/[\s,.]+/g, " ")
          .trim()
          .toLowerCase();
      const correct = same(got) === same(wanted);
      (score.fields[`${doc.docType}.${key}`] ??= []).push(correct);
      if (!correct) {
        if (got) score.wrong++;
        else score.missing++;
        problems.push(`${doc.file}: ${key} ${got ? "wrong" : "missing"}`);
      }
    }
    // A citation is right when the quoted text really is on the page it names.
    for (const fact of result.facts) {
      const page = result.pages.find((p) => p.number === fact.pageNumber);
      score.citations.push(Boolean(fact.snippet && page?.text.includes(fact.snippet)));
    }

    const about = { documentId: doc.file, documentTitle: result.title, confirmed: true };
    const sources: Source[] = [
      ...result.facts.map((f) => ({
        ...about,
        kind: "fact" as const,
        page: f.pageNumber,
        text: `${DOCUMENT_TYPES[result.docType].label}, ${f.label}: ${
          f.valueType === "date"
            ? formatDate(f.normalizedValue)
            : f.valueType === "amount"
              ? formatAmount(f.normalizedValue)
              : f.normalizedValue
        }`,
      })),
      ...chunkPages(result.pages).map((c) => ({
        ...about,
        kind: "passage" as const,
        page: c.pageNumber,
        text: c.content,
      })),
    ].map((s, i) => ({ ...s, id: `S${i + 1}` }));
    for (const { ask, answer } of doc.questions) {
      const reply = await answerQuestion(ai, { question: ask, sources, history: [], today });
      const right =
        answer === null
          ? reply.status === "not_found"
          : reply.answer.toLowerCase().includes(answer.toLowerCase());
      (answer === null ? score.abstentions : score.answers).push(right);
      if (!right) problems.push(`${doc.file}: wrong answer to "${ask}"`);
    }
  } catch (error) {
    // The message can hold document text, so only the kind of error is reported.
    score.failed.push(`${doc.file} (${error instanceof Error ? error.name : "error"})`);
  }
}
const tokens = ai.usage();
await ai.close();

const share = (list: boolean[]) =>
  list.length === 0
    ? "not measured"
    : `${((list.filter(Boolean).length / list.length) * 100).toFixed(1)}% (${list.filter(Boolean).length} of ${list.length})`;
const times = score.seconds.toSorted((a, b) => a - b);
const at = (p: number) => times[Math.min(times.length - 1, Math.floor(times.length * p))] ?? 0;
const provider = env.AI_PROVIDER === "gemini" ? env.AI_MODEL : "built-in rules (no AI)";

const report = `# Evaluation ${today}

- Documents: ${cases.length} ${useSamples ? "**made-up samples, not real documents**" : "real documents"}
- Read by: ${provider}

| Measure | Result |
| --- | --- |
| Document type | ${share(score.types)} |
| Fields correct | ${share(Object.values(score.fields).flat())} |
| Fields wrong / missing | ${score.wrong} / ${score.missing} |
| Citation is on the named page | ${share(score.citations)} |
| Questions answered correctly | ${share(score.answers)} |
| Says "not found" when it should | ${share(score.abstentions)} |
| Seconds per document (middle / slowest 5%) | ${at(0.5).toFixed(1)} / ${at(0.95).toFixed(1)} |
| Tokens per document (in / out) | ${Math.round(tokens.input / cases.length)} / ${Math.round(tokens.output / cases.length)} |
| Could not be read | ${score.failed.length} |

## Per field

| Field | Correct |
| --- | --- |
${Object.entries(score.fields)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([key, list]) => `| ${key} | ${share(list)} |`)
  .join("\n")}

## Problems

${[...score.failed.map((f) => `could not read ${f}`), ...problems].map((p) => `- ${p}`).join("\n") || "None."}
`;
await mkdir(join(root, "reports"), { recursive: true });
const name = `${today}-${env.AI_PROVIDER}${useSamples ? "-samples" : ""}.md`;
await writeFile(join(root, "reports", name), report);
console.log(`${report}\nSaved to evals/reports/${name}`);
