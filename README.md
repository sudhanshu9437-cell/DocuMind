# DocuMind

Your family's paperwork, understood and remembered. See [DocuMind.md](DocuMind.md) for the brief and [docs/design.md](docs/design.md) for the database and API design.

**Status:** version 1 is built and runs locally. Version 2 has started: explanations in English and the 22 official languages of India. Still open: deployment, and an evaluation on real documents.

## What it does

1. Add a PDF or photo of a bill, policy, PUC certificate or warranty card.
2. It finds the type, dates and amounts, and marks where each one is on the page.
3. You confirm, change or reject each fact. A confirmed due date offers a reminder.
4. Reminder emails arrive 30, 7 and 1 days before, at 09:00 in your time zone.
5. Ask questions by typing or speaking, in all documents or just one. Answers come only from your
   documents, with the document attached. Ask for a PAN, Aadhaar or policy number and get it in full.
   Edit a question, answer again, stop, rename chats, or set a reminder from an answer.

6. Find people by name or username and add them as friends. They are told on their Home page and can
   add you back or skip.
7. Share a document with a friend in one tap, with anyone by username, or by email address if they
   have no account yet. The Shared page lists what you received and sent, and its badge counts
   received documents you have not opened. The other person can read a document, download it
   or save their own copy. They cannot change yours. The Share window also has a WhatsApp button that
   sends the original file: through the share menu of the phone or computer, without downloading it.
8. With Gemini on, read any document in simple English, Hindi or one of 21 other Indian languages, and ask in them.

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
- Email codes, reminders and all other test emails (Mailpit): http://localhost:8025

## Better reading with Gemini (optional)

Without a key, DocuMind uses simple built-in rules. They work for clearly printed English documents
with labels such as "Due Date: 15/01/2027", and miss a lot in real documents. For Hindi, Odia and
real-life layouts, get a key at https://aistudio.google.com/apikey and change these lines in `.env`:

```bash
AI_PROVIDER=gemini
AI_API_KEY=your-key
```

`AI_MODEL` reads documents. `AI_FAST_MODEL` answers questions, and takes over when the other one is
overloaded.

Restart `pnpm dev`, then choose "Read again" on documents you added before. On Google's free tier
your documents may be used to improve Google's products, so use it for test documents only.

## Logging in

Sign up with email and password, then type the 6-digit code from the email. After that, log in with
email and password, or with Google. "Forgot password?" sends a code to choose a new one. Accounts made
before passwords existed, or with Google, can use it to add a password.

## Email codes in a real inbox (optional)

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

## Continue with Google (optional)

The login page shows "Continue with Google" once these two values are in `.env`:

1. Open https://console.cloud.google.com and create a project.
2. In **Google Auth Platform**, fill in the app name and your email address, and choose **External**.
3. While the app is in testing, only the addresses you add under **Audience > Test users** can log in.
4. Under **Clients**, create a client of type **Web application** with this authorized redirect URI:
   `http://localhost:4000/api/auth/callback/google`
5. Copy the client ID and secret into `.env` and restart `pnpm dev`:

```bash
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
```

Someone who signed up by email gets the same account when Google has the same email address.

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

See [docs/deploy.md](docs/deploy.md), or [docs/deploy-free.md](docs/deploy-free.md) for a free demo on Vercel.
