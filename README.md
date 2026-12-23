# DocuMind

Your family's paperwork, understood and remembered. See [DocuMind.md](DocuMind.md) for the brief and [docs/design.md](docs/design.md) for the database and API design.

**Status:** version 1 is built and runs locally. Version 2 has started: explanations in English, Hindi and Odia. Still open: deployment, and an evaluation on real documents.

## What it does

1. Add a PDF or photo of a bill, policy, PUC certificate or warranty card.
2. It finds the type, dates and amounts, and marks where each one is on the page.
3. You confirm, change or reject each fact. A confirmed due date offers a reminder.
4. Reminder emails arrive 30, 7 and 1 days before, at 09:00 in your time zone.
5. Ask questions. Answers come only from your documents, with their source.

6. With Gemini on, read any document in simple English, Hindi or Odia, and ask in those languages.

## First-time setup

Needs Node 24 or newer (developed on Node 25), pnpm 12 and Docker Desktop (running).

```bash
cp .env.example .env
pnpm install
```

## Every day

```bash
pnpm dev          # starts the services, then web, API and worker
pnpm infra:stop   # when finished
```

- Web: http://localhost:3000
- API health: http://localhost:4000/health
- Login codes, reminders and all other test emails (Mailpit): http://localhost:8025

## Better reading with Gemini (optional)

Without a key, DocuMind uses simple built-in rules. They work for clearly printed English documents
with labels such as "Due Date: 15/01/2027", and miss a lot in real documents. For Hindi, Odia and
real-life layouts, get a key at https://aistudio.google.com/apikey and change these lines in `.env`:

```bash
AI_PROVIDER=gemini
AI_API_KEY=your-key
```

Restart `pnpm dev`, then choose "Read again" on documents you added before. On Google's free tier
your documents may be used to improve Google's products, so use it for test documents only.

## Login codes in a real inbox (optional)

By default no email leaves your computer: codes appear in Mailpit. To send real emails with
Gmail, turn on 2-Step Verification, create an app password at
https://myaccount.google.com/apppasswords, and change these lines in `.env`:

```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=you@gmail.com
SMTP_PASSWORD=your-16-letter-app-password
EMAIL_FROM=DocuMind <you@gmail.com>
```

Save the file and restart `pnpm dev`. Set `SMTP_HOST=localhost`, `SMTP_PORT=1025` and empty the
user and password to go back.

## Checks

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test         # needs infra running
pnpm build
pnpm test:e2e     # real browser test, uses Microsoft Edge locally
```

The browser tests start their own copy of the app (ports 3100 and 4100, own database), so `pnpm dev`
can stay open. `E2E_AI=gemini pnpm test:e2e` (in Git Bash) runs the tests that need real AI and uses your key.

`pnpm evals --samples` measures reading quality on made-up documents. See [evals/README.md](evals/README.md)
for real ones.

| Date       | Documents          | Read by        | Type | Fields |
| ---------- | ------------------ | -------------- | ---- | ------ |
| 2026-12-23 | 12 made-up samples | built-in rules | 100% | 100%   |

The rules were written with these samples in mind, so this only shows that nothing is broken. It
says **nothing** about real documents.

## Going live

See [docs/deploy.md](docs/deploy.md).
