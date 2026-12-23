# Evaluation

Measures how well DocuMind reads documents, so a change to a prompt or model can be compared with
the last run.

```bash
pnpm evals --samples   # 12 made-up documents, works right away
pnpm evals             # your real documents
```

Each run saves a dated report in `evals/reports/`. It uses the AI chosen in `.env`.

## Adding real documents

Use only documents you own or have permission to use. `documents/`, `labels.json` and `reports/`
are **git-ignored** and must never be committed. With `AI_PROVIDER=gemini` the documents are sent
to Google, so use the paid tier for real ones.

1. Put the files in `evals/documents/`. Aim for about 100, with at least 15 of each type, and mix
   clean PDFs, scans and phone photos.
2. Describe the correct result in `evals/labels.json`:

```json
[
  {
    "file": "bill-01.pdf",
    "docType": "electricity_bill",
    "fields": { "amount_due": "1486.00", "due_date": "15/01/2027" },
    "questions": [
      { "ask": "When is the bill due?", "answer": "15 Jan 2027" },
      { "ask": "Who is the nominee?", "answer": null }
    ]
  }
]
```

- `docType` and the field names are listed in `packages/shared/src/documents.ts`.
- Leave out fields the document does not show.
- `"answer": null` means the document does not say, so the right reply is "not found".
