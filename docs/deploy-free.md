# Going live for free

Everything runs in one Vercel project, so no computer has to stay on. Meant for a demo with light use.
For many users, see [deploy.md](deploy.md).

| Part                       | Where                                                     |
| -------------------------- | --------------------------------------------------------- |
| Website                    | Vercel                                                    |
| API                        | Vercel, `apps/web/pages/api/[...path].ts`                 |
| Reading documents          | Vercel Queues, `apps/web/app/jobs/read-document`          |
| Reminder emails, clean-up  | Vercel Schedules every 30 minutes, `app/jobs/maintenance` |
| Database and files         | Neon (Object Storage works like S3)                       |
| Limits on logins and codes | Upstash Redis, from the Vercel Marketplace                |

The same code still runs as separate servers elsewhere: the API and job routes answer 404 unless the
variable `VERCEL` is set, which Vercel does by itself.

## Settings in Vercel

The same variables as in [deploy.md](deploy.md), without `API_PORT` and `PORT` being used, and with:

- `APP_URL`, `API_URL` and `NEXT_PUBLIC_API_URL`: all three are the address of the website.
- `DATABASE_URL`: the direct connection string from Neon.
- `S3_ENDPOINT`, `S3_REGION` and the keys: from `neonctl env pull`.
- No `API_PROXY_URL`. While it is set, API requests go to that server instead.

Run `pnpm db:migrate` against the Neon database before deploying a version with new migrations.

## Limits

- Reading one document must finish within 5 minutes.
- Reminders can be up to 45 minutes late: every 30 minutes, plus up to 15 minutes of Vercel's own delay.
- Vercel Queues and Schedules are in beta.
- When a free monthly allowance is used up, the service pauses until the next month.
