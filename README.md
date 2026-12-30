# Liftoff · Dev Launchpad

Generate and edit React frontends, Node APIs and full-stack projects with Gemini. Preview them in a browser WebContainer, download a ZIP or publish to GitHub.

## What This Repo Provides

- Frontend and backend split for clean ownership.
- Patterns and prompts to keep development consistent.
- Documentation on architecture, optimizations, and implementation.

## Tech Stack

- Frontend: React + Vite + TypeScript + Tailwind
- Backend: Node.js + TypeScript

## Project Structure

- Backend: [backend/](backend)
- Frontend: [frontend/](frontend)
- Docs: [DOCUMENTATION_INDEX.md](DOCUMENTATION_INDEX.md)

## Getting Started

### Prerequisites

- Node.js 24+ for development and the test suite
- npm 9+

### Install

```bash
cd backend && npm install
cd ../frontend && npm install
```

### Run locally

Set `GEMINI_API_KEY` in `backend/.env`. The optional `GEMINI_MODEL` overrides the default model. Run the two commands in separate terminals from the repo root.

```bash
npm --prefix backend run dev
npm --prefix frontend run dev
```

The backend dev command watches TypeScript files and restarts on changes. If an older server is running, stop it before starting the watcher. Open the Vite URL in Chrome. The API defaults to port 3000. If you change backend `PORT`, set `VITE_API_URL` in `frontend/.env` to match. WebContainers require a secure context or localhost and cross-origin isolation. When hosting the frontend, send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.

### Accounts and saved projects

Use **Sign in → Create account** with your email and a password of at least 12 characters. You can draft a prompt before signing in. After signing in, submit it to start planning or building. The API requires a session cookie for `/template`, `/chat` and `/projects`.

Liftoff saves the latest project snapshot after completed conversations, file saves and renames. Wait for **Saved** before leaving. Use **Recent projects** on the home page to reopen a project or **View all** to search by title. Opening a project restores its files, template and conversation without resending the prompt. Recent history orders projects by last activity. It does not keep previous versions. Runtime processes, unsaved editor buffers and changes made only inside the running container are temporary.

The backend creates `backend/.data/liftoff.sqlite` on first start. Set `LIFTOFF_DB` to change its location. Mount persistent storage for this file and back it up. Source files and chat text are stored as plain data, including anything pasted into a prompt. Keep secrets out of both. Passwords use salted scrypt hashes. A seven-day session uses an HTTP-only cookie. Email verification and password recovery are not configured.

For deployment use HTTPS, set `NODE_ENV=production`, and configure `FRONTEND_ORIGIN` with the exact frontend origin (comma-separated for multiple origins). Keep frontend and API on the same site for session cookies. Registration is open. Restrict access or set usage limits before exposing a shared Gemini key to public signups.

### Google sign-in

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), configure the audience and create an OAuth client of type **Web application**. Add test accounts if your audience is in testing.
2. Register the exact authorized redirect URI `http://localhost:3000/auth/google/callback`. Use the backend HTTPS URL in production.
3. Set these values in `backend/.env` and restart the backend. Keep the client secret on the backend.

```dotenv
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_REDIRECT_URI=http://localhost:3000/auth/google/callback
```

Open `http://localhost:5173` and choose **Sign in → Continue with Google**. All three settings are required for the button to appear. Use the same hostname for the frontend and callback locally. Allow the sign-in tab to open. In production serve the frontend app at `/google-result` as well as the other client routes.

First-time Google users receive a Liftoff account. If you already registered with the same email, sign in with your password and select **Link Google** on the home page. Your projects stay on the original account. Liftoff requests only identity and email and stores the Google account identifier. Google access tokens are not saved.

### Generate and preview

Choose automatic detection or select a project type. Build streams the plan and generates files before starting Preview. Green checks reflect file generation. Check the terminal for install or server errors.

Choose **Plan** to start with a proposal. Refine it in **Plan only** or switch to **Ask only** for questions. Both modes skip the starter and file generation instructions. For existing projects they use summaries and file names in place of source code.

Every `POST /chat` request needs an explicit `mode` of `plan`, `ask` or `build`. Plan requests have a 768-token output budget. The API validates an overview and two to five steps, then returns the same plan markup for streaming and regular clients. Invalid plans fail without falling back to a build.

Click **Build this plan** or choose **Build** and send a message such as “Build this”. Both use the conversation, including revisions and answers. For a new plan, Liftoff loads the starter at this point and opens Preview once the generated files are ready.

Drag the dividers to resize messages, files and terminal output. The Preview toolbar supports phone and tablet widths, a draggable width handle, full screen and a relative path. React and full-stack starters include a theme switch. The preview selector and site switch sync through `site-theme`, independently of the workspace theme. Generated sites default to both modes unless you explicitly request light-only or dark-only. The terminal displays process output. The generated lockfile joins the workspace after installation.

- React uses Vite, TypeScript and Tailwind.
- Node uses Express with a JSON route index at `/` and a health check at `/api/health`. Preview opens an API explorer that reads the index. Select an endpoint or choose **New request**, edit the path, query string, JSON headers and body, then select **Send request**. Writes affect the running project. The explorer shows status, timing, headers and up to 512 KB of response text. Switch to **Raw** for the original preview.
- Full stack serves React and Express on one port. Browser calls use relative `/api` paths. After downloading, run `npm install`, `npm run build` and `npm start` for the production build.

Database reads the starter’s local `.data/store.json` and project JSON files. Arrays of records appear as searchable tables. Use JSON for other data and Refresh for the latest snapshot. It is a session snapshot, separate from the exported source files. Refreshing or leaving the workspace resets the running container. Save editor changes before leaving. Keep credentials out of prompts and generated files.

### GitHub publishing

Select **Publish to GitHub** and review the files. The dialog creates a new personal repository, private by default. Create a [short-lived fine-grained token](https://github.com/settings/personal-access-tokens/new) for your personal account. Choose **All repositories** to include newly created repositories. This also covers existing repositories. Set **Repository creation** and **Contents** to write access and leave **Metadata** read-only. For fine-grained tokens see GitHub’s [repository creation permissions](https://docs.github.com/en/rest/repos/repos#create-a-repository-for-the-authenticated-user) and [Git tree permissions](https://docs.github.com/en/rest/git/trees#create-a-tree). The token goes directly to GitHub. If upload fails after creation, retry from the open dialog.

The upload excludes local environment files, runtime data, workflow files and several common credential formats. It does not evaluate arbitrary .gitignore patterns. Inspect the selected files for sensitive content. Publishing uploads source code and does not deploy a live service.

### Verification

Run from the repository root after installing both apps. Tests use installed packages, temporary local servers and mocked GitHub and WebContainer calls. They need no API keys.

```bash
npm --prefix backend run build
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend run build
node --test tests/*.test.mjs
```

## Commit Message Guidelines

This project follows the **Conventional Commits** standard to maintain a clean, readable, and professional commit history.
Use the categories below when writing commit messages.

### 1. feat — New Features

Examples:

```bash
feat: integrate Google GenAI SDK
feat: add user authentication flow
```

### 2. fix — Bug Fixes

Examples:

```bash
fix: resolve API key undefined error
fix: correct JWT token validation issue
```

### 3. refactor — Code Restructuring (No Behavior Change)

Examples:

```bash
refactor: simplify API response logic
refactor: reorganize services into modules
```

### 4. perf — Performance Improvements

Examples:

```bash
perf: optimize database queries with indexing
perf: reduce bundle size by removing unused imports
```

### 5. test — Adding or Updating Tests

Examples:

```bash
test: add unit tests for auth controller
test: create integration tests for API endpoints
```

### 6. chore — Maintenance Tasks & Config Updates

Examples:

```bash
chore: update dependencies to latest versions
chore: add ESLint and Prettier configuration
```

### 7. docs — Documentation Updates

Examples:

```bash
docs: update README with setup instructions
docs: add API documentation for integrations
```

### 8. style — Code/Formatting Changes (No Logic Change)

Examples:

```bash
style: fix lint warnings and formatting
style: update button styles for consistency
```

### 9. db — Database Changes

Examples:

```bash
db: add migration for session table
db: update schema with new foreign keys
```

### 10. security — Security Fixes & Improvements

Examples:

```bash
security: sanitize user input to prevent XSS
security: update password hashing to stronger algorithm
```

## Code Quality Principles

- Favor clarity over cleverness.
- Keep functions small and single-purpose.
- Name things explicitly; avoid ambiguous abbreviations.
- Avoid premature optimization; measure before optimizing.
- Prefer immutable data where practical.
- Fail fast and handle errors at the boundary.
- Keep logic close to the data it operates on.
- Avoid duplication; extract shared behavior early.
- Write tests for critical paths and edge cases.
- Keep dependencies minimal and well-audited.

## Production-Grade Practices

- Linting and formatting enforced in CI.
- Type-safe contracts between frontend and backend.
- Configuration via environment variables, not code.
- Secrets managed with a vault or CI secrets store.
- Structured logging with correlation IDs.
- Health checks for backend services.
- Rate limiting and input validation on APIs.
- Monitoring and alerting for error rates and latency.
- Automated backups for stateful services.
- Documented deployment steps and rollback strategy.

## Security Guidelines

- Validate and sanitize all user input.
- Never log secrets or tokens.
- Use least-privilege for service credentials.
- Keep dependencies patched and audited.

## Documentation

Start with [DOCUMENTATION_INDEX.md](DOCUMENTATION_INDEX.md) for architecture, patterns, and implementation details.

test