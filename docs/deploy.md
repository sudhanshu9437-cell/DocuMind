# Going live

The code is the same as on your computer. Only the settings change. **These steps have not been
tried yet**, because they need your accounts. Check each service's current prices and plans first.

You need a domain, for example `example.in`, with two addresses:

- `app.example.in` for the website (Vercel)
- `api.example.in` for the API (Railway)

Both must be under **the same domain**. The login cookie does not work if the website is on
`vercel.app` and the API on `railway.app`.

## 1. Neon (database)

1. Create a project with PostgreSQL 17 in a region close to your users. Use the same region for Railway.
2. Copy the **direct** connection string (not the "pooled" one). This is `DATABASE_URL`.

## 2. Cloudflare R2 (files)

1. Create a bucket named `documind-prod`. Keep public access **off**.
2. Create an API token with "Object Read & Write" for this bucket only.
3. In the bucket's settings, add this CORS policy:

```json
[
  {
    "AllowedOrigins": ["https://app.example.in"],
    "AllowedMethods": ["PUT", "GET"],
    "AllowedHeaders": ["content-type"],
    "MaxAgeSeconds": 3600
  }
]
```

## 3. Resend (email)

Add your domain, create the DNS records it shows, wait until it is verified, then create an API key.

## 4. Railway (Redis, API, worker)

Create one project with a Redis service and two services from the GitHub repository. Keep the root
directory as `/`, because all packages are needed.

| Service | Start command                          |
| ------- | -------------------------------------- |
| api     | `pnpm --filter @documind/api start`    |
| worker  | `pnpm --filter @documind/worker start` |

For **both** services, set the build command to `echo "No build needed"`. They run the TypeScript files
directly. Without this, Railway runs the root `build` script, which also builds the website and fails
because `NEXT_PUBLIC_API_URL` is not set there.

For the **api** service, set the pre-deploy command to `pnpm db:migrate`, the health check path to
`/health`, and add the domain `api.example.in`. The worker needs at least 1 GB of memory.
Redis must not evict data: `maxmemory-policy noeviction`.

Give both services these variables:

```bash
NODE_ENV=production
APP_NAME=DocuMind
APP_URL=https://app.example.in
API_URL=https://api.example.in
API_PORT=4000
PORT=4000
DATABASE_URL=            # from Neon
REDIS_URL=               # from the Railway Redis service
EMAIL_PROVIDER=resend
RESEND_API_KEY=
EMAIL_FROM=DocuMind <no-reply@example.in>
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
S3_REGION=auto
S3_BUCKET=documind-prod
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=
AI_PROVIDER=gemini
AI_API_KEY=              # paid tier, because these are real documents
GOOGLE_CLIENT_ID=        # optional, for "Continue with Google"
GOOGLE_CLIENT_SECRET=
AUTH_SECRET=             # a new one, the same in both services: openssl rand -base64 32
TRUST_PROXY_HOPS=1
```

Keep a safe copy of `AUTH_SECRET`. It also encrypts the saved ID numbers: after a change they cannot be
read until each document is read again.

For Google login, add `https://api.example.in/api/auth/callback/google` as a redirect URI of the
Google client and publish the app in **Google Auth Platform > Audience**. See the README for the setup.

## 5. Vercel (website)

Import the repository, set the root directory to `apps/web`, add the domain `app.example.in`, and set:

```bash
NEXT_PUBLIC_API_URL=https://api.example.in
```

## 6. Check before inviting anyone

1. `https://api.example.in/health` says `"status":"ok"`.
2. Sign up on a phone. The code arrives in your real inbox.
3. Add a PDF **and** a photo. Open "Show source" and check that the page picture shows its text. If
   letters are missing in a PDF, the server has no fonts: add the `fonts-liberation` system package.
4. Add a reminder that is due tomorrow. The email should arrive within two minutes, and only once.
5. Ask for 6 email codes in a row. The last one must be refused. If it is not, `TRUST_PROXY_HOPS` is wrong.
6. Download your data, then delete the account. Check that the files are gone from R2.

## Not included yet

- **Error monitoring (Sentry).** Errors only go to Railway's logs, without document text.
- **Backups.** Check Neon's restore window. Files in R2 have no second copy.
- **Legal check.** The page `/privacy` explains data use in plain words, but is not legal advice.
  Have it checked for India's DPDP rules before real users join, and add a contact address.
