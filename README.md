# Dev Launchpad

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

Open the Vite URL in Chrome. The API defaults to port 3000. If you change backend `PORT`, set `VITE_API_URL` in `frontend/.env` to match. WebContainers require a secure context or localhost and cross-origin isolation. When hosting the frontend, send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.

### Generate and preview

Choose automatic detection or select a project type. Open Preview to install dependencies and start the root dev script. The terminal displays process output. The generated lockfile joins the workspace after installation.

- React uses Vite, TypeScript and Tailwind.
- Node uses Express with a JSON route index at `/` and a health check at `/api/health`.
- Full stack serves React and Express on one port. Browser calls use relative `/api` paths. After downloading, run `npm install`, `npm run build` and `npm start` for the production build.

Database reads the starter’s local `.data/store.json`. It is a session snapshot, separate from the exported source files. Refreshing or leaving the workspace resets the running container. Save and export edits before leaving. Keep credentials out of prompts and generated files.

### GitHub publishing

Select **Publish to GitHub** and review the files. The dialog creates a new personal repository, private by default. Use a short-lived GitHub token authorized to create the repository and write its contents. For fine-grained tokens see GitHub’s [repository creation permissions](https://docs.github.com/en/rest/repos/repos#create-a-repository-for-the-authenticated-user) and [Git tree permissions](https://docs.github.com/en/rest/git/trees#create-a-tree). The token goes directly to GitHub. If upload fails after creation, retry from the open dialog.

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