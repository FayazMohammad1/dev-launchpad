# Running Liftoff in production

[Local setup](../README.md) · [Architecture](architecture.md)

This guide deploys Liftoff itself. **Publish** in the workspace uploads a generated project's source to GitHub. Hosting that project is a separate step.

## 1. Build and test

Use Node.js 24+ and a clean checkout. Run from the repository root with development dependencies available. Replace the example API origin before building. Vite embeds it in the browser bundle.

```sh
npm --prefix backend ci
npm --prefix frontend ci
npm --prefix backend run build
npm --prefix frontend run typecheck
npm --prefix frontend run lint
VITE_API_URL=https://api.example.com npm --prefix frontend run build
node --test tests/*.test.mjs
```

Tests start temporary servers and use fixtures for external providers. They need no live keys. Release the matching frontend and backend together.

## 2. Run the API

Start with **one long-running Node process** and a writable persistent volume. Deploy `backend/dist`, `backend/package.json` and `backend/package-lock.json`. Inject secrets at runtime. From the deployment root, run the following commands.

```sh
npm --prefix backend ci --omit=dev
node backend/dist/index.js
```

For local dotenv loading, run `node dist/index.js` from `backend/`. If you change the local API port, update `VITE_API_URL` in `frontend/.env` and restart Vite. If you change the frontend port, update `FRONTEND_ORIGIN` and restart the API.

| Backend variable | Setting |
| --- | --- |
| `NODE_ENV` | `production` enables secure cookies and disables the development mail folder. |
| `PORT` | Defaults to `3000`. Forward the public API origin to this port. |
| `FRONTEND_ORIGIN` | Exact browser origin, e.g. `https://app.example.com`, without a trailing slash. For multiple origins, separate with commas. Email links use the first. |
| `LIFTOFF_DB` | Absolute path on durable storage, e.g. `/var/lib/liftoff/liftoff.sqlite`. Local default is `backend/.data/liftoff.sqlite`. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | The key is required. The model defaults to `gemini-2.5-flash`. Confirm the configured model is available to the key. |
| `SMTP_URL`, `MAIL_FROM` | Set both for verification and password reset mail. |
| `AI_REQUESTS_PER_MINUTE`, `DAILY_AI_REQUESTS`, `DAILY_AI_TOKENS` | Per-account defaults are 12, 100 and 500,000 respectively. Daily counters reset at midnight UTC. |

The request limit counts admitted calls, including automatic type detection and prompt enhancement. Token limits depend on provider usage reports and are checked before the next call. An in-flight request can exceed the remaining allowance. Registration is open and email verification is optional. Restrict access or set a provider spending limit before inviting public traffic.

## 3. Serve the frontend

Host `frontend/dist` over HTTPS. Keep the app and API on the same site for session cookies, for example `app.example.com` and `api.example.com`. Serve `index.html` for client routes including `/builder/*` and `/google-result`. Apply these [WebContainer headers](https://webcontainers.io/guides/configuring-headers) to frontend documents, including fallback responses.

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Preserve cookies and the browser's Origin header. Disable proxy buffering for streamed `/chat` replies. Allow long-lived responses and match the API body limits of 12 MiB for projects, 4 MiB for chat and 128 KiB elsewhere. Keep secrets out of all `VITE_*` variables.

## 4. Configure accounts

**Google sign-in is optional.** Create a [Google web OAuth client](https://console.cloud.google.com/auth/clients). Register the exact API callback, e.g. `https://api.example.com/auth/google/callback`. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` on the backend, then restart it. Locally use `http://localhost:3000/auth/google/callback` and open the app on `localhost` too. Existing password users sign in first and select **Account & usage → Link Google**.

**Email.** In **Account & usage**, request a verification link. It lasts 24 hours. **Forgot password?** issues a 30-minute link for a password account. Resetting revokes existing sessions. Each new link replaces the previous link for that purpose. Without SMTP, local development writes messages beside the database in `mail/` or the directory set by `MAIL_OUTBOX`. Treat these files as private.

## 5. Check the release

- Check `GET /session` on the API and `window.crossOriginIsolated === true` in the browser. If the browser calls localhost in production, rebuild with the correct `VITE_API_URL`.
- Create a test account, verify mail delivery and exercise Google sign-in if enabled. Build a small project and confirm the preview starts. Reload its direct URL and confirm the saved files return.
- Back up SQLite before upgrades and test restoration on a separate volume. Monitor disk growth, failed saves and HTTP 429 responses. Protect snapshots and backups as they can contain prompts, code, attachments and thumbnails.
- Keep the previous release available for rollback. Before adding replicas, address shared storage, in-memory Google sign-in attempts and process-local account throttling. Check how your proxy reports client IPs so users do not unintentionally share one throttle.
