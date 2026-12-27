# DocuMind: database schema and API contract (version 1)

Status: **approved.** Steps 1 to 9 are built. Step 10 (deployment) is described in [deploy.md](deploy.md). `DocuMind.md` remains the source of truth. This file adds the detail and the eight approved fixes.

## 1. Approved changes to the brief

| #   | Change                                                                                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Government ID numbers are masked in page text, snippets, summaries and chunks, not only in facts. The original file, and the AI's reading of a photo, still contain them. The privacy notice must say so. |
| 2   | The document row is created **before** the upload, with status `pending_upload`.                                                                                                                          |
| 3   | Password-protected PDFs fail with a clear message (`password_protected`).                                                                                                                                 |
| 4   | HEIC photos are rejected with a clear message in version 1.                                                                                                                                               |
| 5   | A small evaluation set starts in step 4 and grows to about 100 documents by step 8.                                                                                                                       |
| 6   | Login is by email and password, or Google. An emailed code proves the address when a password is set.                                                                                                     |
| 7   | Q&A may use unconfirmed facts, but labels them "not confirmed yet".                                                                                                                                       |
| 8   | Reminders default to 30, 7 and 1 days before the date, at 09:00 in the user's own time zone.                                                                                                              |

Local file storage is SeaweedFS.

## 2. Database schema

All IDs are UUIDs, all timestamps are `timestamptz`, and calendar dates (due, expiry) are `date` so time zones cannot shift them. Every user-owned table has an indexed `user_id`.

**Auth tables** (`users`, `sessions`, `accounts`, `verifications`) follow Better Auth's schema. `users` also has `language` (default `en`) and `timezone` (taken from the browser at signup, `Asia/Kolkata` if unknown, editable in Settings). A `rate_limits` table holds login rate limits.

| Table              | Columns                                                                                                                                                                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `folders`          | id, user_id, name, kind (`person`, `asset`, `general`), created_at                                                                                                                                                                             |
| `documents`        | id, user_id, folder_id (nullable), title, doc_type, doc_type_confidence, storage_key, mime_type, size_bytes, page_count, status, error_code, summary, created_at, updated_at                                                                   |
| `document_pages`   | document_id, user_id, page_number, text (masked), ocr_used. Primary key: document_id + page_number                                                                                                                                             |
| `extracted_fields` | id, document_id, user_id, key, raw_value, normalized_value, value_type (`date`, `amount`, `text`, `id_masked`), page_number, snippet, confidence, status (`suggested`, `confirmed`, `rejected`), edited_by_user, confirmed_at                  |
| `reminders`        | id, user_id, document_id, field_id (nullable), title, due_on, remind_at, recurrence (`none`, `monthly`, `quarterly`, `half_yearly`, `yearly`), status (`suggested`, `scheduled`, `sent`, `done`, `snoozed`), sent_at, idempotency_key (unique) |
| `chunks`           | id, user_id, document_id, page_number, chunk_index, content (masked), embedding `vector(768)`, embedding_model, tsv                                                                                                                            |
| `chat_threads`     | id, user_id, document_id (nullable = all documents), title, created_at                                                                                                                                                                         |
| `chat_messages`    | id, thread_id, user_id, role, content, citations (jsonb), created_at                                                                                                                                                                           |
| `processing_jobs`  | id, document_id, user_id, stage, attempts, last_error_code, updated_at                                                                                                                                                                         |
| `audit_events`     | id, user_id, event, created_at                                                                                                                                                                                                                 |

**Document status:** `pending_upload → uploaded → processing → ready`, or `failed` (can be retried).

**Rules**

- Folder names are unique per user, ignoring upper and lower case. A user can have up to 100 folders, so the folder list is not paged.
- A document's folder must belong to the same user. This is enforced with a composite foreign key, not only in code.
- Deleting a document cascades to its pages, facts, chunks, reminders and jobs. Citations pointing to it are removed from chat messages. Files are removed by a retried job.
- Reprocessing replaces `suggested` facts and never overwrites `confirmed` or user-edited ones.
- Vectors have 768 dimensions. `embedding_model` is stored with each one, because vectors of different models cannot be compared. After changing the AI provider, old documents are found by words only until they are read again.
- Full-text search uses the `simple` configuration, because Postgres has no built-in Hindi or Odia stemming.
- Abandoned `pending_upload` rows are deleted after 24 hours.

## 3. API contract

Base path `/api/v1`. JSON only. Login uses a secure session cookie. Lists use `?cursor=&limit=`.

Errors always look like `{ "error": { "code": "not_found", "message": "Not found." } }`. Asking for another user's item returns **404**, so its existence is not revealed.

| Method and path                                           | Purpose                                                                                                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /health`                                             | Database, Redis and storage status (no login, outside the base path)                                                                             |
| `GET /config`                                             | Public settings for the login page: the test inbox address, or null when emails are real                                                         |
| `/api/auth/*`                                             | Better Auth: send code, set a password with the code, password login, Google login, session, sign out. Every other Better Auth route returns 404 |
| `GET /me`, `PATCH /me`                                    | Profile, language                                                                                                                                |
| `GET /me/notices`                                         | Number of received documents never opened, and people who added the user and wait for an answer                                                  |
| `GET /friends`, `POST /friends`, `DELETE /friends/:id`    | The user's own friend list                                                                                                                       |
| `GET /friends/search?q=`                                  | Finds anyone by name or username, never by email address                                                                                         |
| `POST /friends/:id/skip`                                  | Do not add someone back                                                                                                                          |
| `GET /me/profile`                                         | Counts, join date and ways to log in, for the profile page                                                                                       |
| `GET /folders`, `POST /folders`                           | List, create                                                                                                                                     |
| `PATCH /folders/:id`, `DELETE /folders/:id`               | Rename, delete (its documents become unfiled)                                                                                                    |
| `POST /documents`                                         | Body: filename, mimeType, sizeBytes, folderId. Returns the document and a signed upload URL                                                      |
| `POST /documents/:id/complete`                            | Checks size and file signature, then queues processing                                                                                           |
| `GET /documents`, `GET /documents/:id`                    | List (filter by folder, type, status), detail with status                                                                                        |
| `PATCH /documents/:id`                                    | Title, folder, document type                                                                                                                     |
| `POST /documents/:id/retry`                               | Retry a failed document                                                                                                                          |
| `DELETE /documents/:id`                                   | Delete everywhere                                                                                                                                |
| `GET /documents/:id/file`                                 | Short-lived signed URL for the original                                                                                                          |
| `GET /documents/:id/pages/:n`                             | Page text and signed image URL                                                                                                                   |
| (part of `GET /documents/:id`)                            | Facts with evidence                                                                                                                              |
| `PATCH /fields/:id`                                       | Confirm, edit or reject                                                                                                                          |
| `GET /radar?days=90`                                      | Everything due or expiring                                                                                                                       |
| `GET /reminders`, `POST /reminders`                       | List, create                                                                                                                                     |
| `PATCH /reminders/:id`, `DELETE /reminders/:id`           | Confirm, snooze, mark done, delete                                                                                                               |
| `GET /threads`, `POST /threads`                           | Chats                                                                                                                                            |
| `GET /threads/:id/messages`, `POST /threads/:id/messages` | History, ask a question. The answer has `status` (`answered`, `not_found`), citations and a `confirmed` flag                                     |
| `GET`, `POST /documents/:id/shares`                       | For the owner: who can see a document, share it with a username or email address                                                                 |
| `DELETE /documents/:id/shares/:shareId`                   | Stop sharing                                                                                                                                     |
| `GET /shared`, `GET /shared/:id`                          | For the other person: documents shared with them. The id is the share's, not the document's                                                      |
| `GET /shared/sent`                                        | What the user shared, one entry per person                                                                                                       |
| `GET /shared/:id/file`, `GET /shared/:id/pages/:n`        | Original file (`?download=1` to save it) and pages                                                                                               |
| `POST /shared/:id/save`                                   | Save an own copy, once                                                                                                                           |
| `DELETE /shared/:id`                                      | Remove it from their list                                                                                                                        |
| `GET /account/export`                                     | Download a ZIP with all data (JSON) and original files                                                                                           |
| `DELETE /account`                                         | Delete the account and all data                                                                                                                  |

**Limits (starting values):** 20 MB per file, 50 pages per document, signed URLs valid for 5 minutes, and rate limits on email codes, passwords, uploads and questions. Passwords: 8 to 128 characters, 10 attempts per 15 minutes per email address. Email codes: valid 5 minutes, 3 guesses, 5 requests a minute per IP address and 5 codes per 15 minutes per email address.

## 4. When each table is built

| Step | Tables                                    |
| ---- | ----------------------------------------- |
| 1    | Auth tables, `folders`, `audit_events`    |
| 2    | `documents`, `processing_jobs`            |
| 3    | `document_pages`                          |
| 4    | `extracted_fields`                        |
| 6    | `reminders`                               |
| 7    | `chunks`, `chat_threads`, `chat_messages` |

## 5. Tables added while building

| Table                 | Why                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `reminder_deliveries` | One row per reminder, due date and day. It is claimed before sending, so a reminder is never sent twice, even with two workers |
| `file_deletions`      | Files that still have to be deleted from storage. Written in the same transaction as the delete, so files cannot be forgotten  |

## 6. How reading and answering work

1. The worker reads the text of each page (or uses text recognition for photos and scans), and hides Aadhaar, PAN, passport and voter numbers **before** any text goes to an AI service. Photos and scans are the exception: the picture itself is sent.
2. The AI finds the type and the facts. Code then checks every fact: is the value valid, is the quoted text really on the page, does it contain the value, are the dates in a sensible order? A fact that fails is shown as "We are not sure about this".
3. Each reading has a `run_id`. A job with an old one stops without saving anything. Facts the user confirmed or rejected are never overwritten.
4. For questions, facts come first, then passages found by words and by meaning, always filtered by `user_id` in SQL. An answer is thrown away if it cites an unknown source, a quote that does not exist, or a number that is not in its sources. After two failures the reply is "not found".

`AI_PROVIDER=local` (called `mock` in the brief) uses simple rules and Tesseract. It is free and private, and also used by all tests.

**ID numbers.** The worker saves full numbers in `id_numbers`, encrypted with a key made from `AUTH_SECRET` (`packages/db/src/vault.ts`). Changing `AUTH_SECRET` makes them unreadable until documents are read again. A question that only asks for a number is answered in `apps/api/src/id-numbers.ts` without any AI service. Chats store the masked number, and the API puts the full one in when it sends the chat to its owner. Bank card numbers are not kept. Documents read before this was added need "Read again" once.

**Asking.** `POST /threads/:id/messages` with `Accept: application/x-ndjson` reports progress line by line. `replaces` replaces an earlier question and everything after it. `PATCH /threads/:id` renames or pins a chat. `GET /threads` lists chats by their last message, pinned ones first, and `q` searches in names and messages. The web app keeps the open chat in the address and in `sessionStorage`, so Ask opens it again. `GET /documents` also takes `q` and `starred=true`.

## 7. Version 2

| Part                                | Status                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------- |
| Explanations in 23 Indian languages | Built                                                                       |
| More document types                 | Next                                                                        |
| Comparing two documents             | Open                                                                        |
| Web push reminders                  | Open. Best tested after going live, because phones need HTTPS               |
| Sharing from WhatsApp into the app  | Open. Needs the installed app on HTTPS, so after going live                 |
| Sharing a document                  | Built                                                                       |
| Voice                               | Open. Needs an account for speech in Hindi and Odia (Sarvam AI or Bhashini) |

**Explanations.** `POST /documents/:id/explanation` writes one, `GET` returns the saved one or null. They are kept in `document_explanations`, one per document and language, with a fingerprint (`basis`) of the facts and text they came from. When a fact is corrected or the document is read again, the fingerprint differs and the old text is no longer shown. Every point must quote a source, use only its numbers and be in the chosen language. Points that fail are left out.

**Sharing.** Every user has a unique `username`, made at sign-up from the first name plus digits and changeable on the profile page. `document_shares` has one row per document and person: either an account (`recipient_id`, found by username) or an email address. Neither side is shown an email address that they did not type. Access is read-only and goes through `/shared`; every `/documents` route still needs the owner. Login proves an email address, so a document can be shared before the person has an account, and the reply never says whether they have one. Shared documents are not used for the other person's questions or reminders. For that they save a copy, which is a separate document that is read again. It stays when the owner stops sharing. `seen_at` is set when the other person first opens the document; until then it counts in the badge on Shared.

**Friends.** `friendships` has one row per direction: `user_id` has `friend_id` in their list. Adding someone needs no permission and gives no access to anything; it only makes sharing quicker. The other person sees a notice on Home while `notice_open` is true and they have not added the user back. Skipping or removing closes it without telling anyone. The web app asks for `/me/notices` on every page change, when its tab becomes visible, and once a minute. Any logged-in user can find others by name or username; searches are limited per hour.
