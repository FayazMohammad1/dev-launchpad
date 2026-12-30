# Optimizations and tradeoffs

[README](../README.md) · [Implementation](architecture.md)

## Engineering challenges, in five questions

### 1. How did you reduce preview startup time?

**Per-mount boot → global singleton → one runtime per workspace.** Early versions started the container when a component mounted. A shared instance and a shared boot promise avoided duplicate startup work, but the server URL and installed dependencies could outlive the project they belonged to.

Today [the workspace](../frontend/src/hooks/useWebContainer.ts) starts booting as soon as files exist. For a direct build, the starter can mount while Gemini writes the app. A new plan has no files, so it costs no boot time. Switching between Code and Preview reuses the same container. Leaving the workspace tears it down.

### 2. Why was a small edit triggering so much work?

**Full setup → incremental updates.** [ProjectRuntime](../frontend/src/lib/runtime.ts) remembers mounted file contents and the last successfully installed `package.json`. It queues updates so a slower write cannot finish after a newer edit to the same file.

| Change | What happens |
| --- | --- |
| Edit a React component | Write the changed file and let Vite hot reload it. |
| Edit an Express route | Restart the server with the existing dependencies. |
| Change `package.json` | Run npm install again, then start the server. |
| Choose **Reinstall dependencies and restart** | Force the install even if the manifest matches. |

When installation is necessary, `npm install --prefer-offline` favors cached packages and can fetch missing ones. Skipping installation is a separate optimization. A matching manifest lets the workspace skip npm entirely during ordinary edits.

### 3. How can a user tell whether a build is stuck?

**Console-only feedback → visible milestones.** A green check means a file arrived. The preview reports mounting, installation and server startup separately. The runtime listens for `server-ready` before launching the process so a fast server cannot announce itself too early. After 60 seconds without a listening server, the user gets an error and can inspect the terminal.

### 4. What happens when the fast path fails?

**Recover at the point of failure.** A missing lockfile produces a log message and startup continues. A failed install stops startup and leaves the manifest unconfirmed. **Retry** forces a fresh install and restart when the runtime exists. If boot failed, it retries boot. For a source error, **Fix with AI** proposes a diff for approval. These choices avoid an automatic retry loop or repeated model charges.

### 5. Which state should survive a refresh?

**Separate project history from running state.** SQLite keeps source files, conversations and checkpoints. The browser keeps the live process, installed packages and temporary API records. Restoring the studio dashboard brings back its code. A check-in written only to its local JSON store disappears when the container closes. A deployed studio would need durable storage for attendance.

## Why follow-up builds changed

Imagine editing `server/api.js` by hand, then asking Liftoff to filter items by name. Which version of the file should Gemini see?

The [previous workspace](https://github.com/FayazMohammad1/dev-launchpad/blob/61d5873/frontend/src/pages/Workspace.tsx) sent the starter, earlier generated files and a separate block of manual edits. Gemini had to reconcile several copies of the same route. Today [context.ts](../frontend/src/lib/context.ts) selects the latest saved source and keeps a short description of earlier builds.

In a local Node starter example, the serialized follow-up messages went from **4,130 to 2,542 bytes**. The first turn changed the blank-name error in `server/api.js`. The second asked for filtering by name. This measures only the UTF-8 JSON message array. Token usage and latency vary with the project and model. A short conversation about a large file can still cost more than expected.

### How context is selected

- **Plan** skips starter code and file selection. The provider gets a 768-token output budget. If the plan is invalid, the request fails without starting a build.
- **Ask and follow-up builds** rank files by explicit path, filename, source matches and common entry points. The selector follows direct local imports from the top three candidates. It includes up to nine whole files within 18,000 characters for Ask or 48,000 for Build. The path index covers up to 300 files.
- **Long conversations** retain the latest 13 messages plus excerpts of the original request, earlier requirements and the latest older plan. Earlier code fences and generated file bodies are removed from model history. The complete working files remain in the project.

The selector can miss a dependency or skip an oversized file. Name the relevant path in the request and repeat any critical constraint from an old turn. Review the diff before accepting it.

## Other design decisions

| Earlier approach | Current behavior | Tradeoff |
| --- | --- | --- |
| A single response arrived at the end. | The workspace streams progress and waits for a complete response before applying files. | You can follow progress, but a partial build cannot be resumed. |
| Ask saw summaries and filenames. | Ask can read selected current source. | More useful answers cost additional input tokens. |
| Generated changes immediately replaced files. | The first build opens automatically. Later edits and repairs require approval. | Review adds a step. Approval applies the whole proposal. |
| Only the latest snapshot was saved. | Source changes create restorable checkpoints. Lockfile-only updates skip checkpoint creation. | Full snapshots simplify restoration but consume more disk as history grows. |
| A raw JSON index was the API preview. | The explorer reads the index and sends requests inside the container. | A stale index can hide routes. Use **New request** to try a path directly. |

## What to measure

Use **Account & usage** to compare requests and reported tokens by operation. Compare the same starter, task and model. Count repairs too. A smaller prompt that needs two retries may use more tokens overall.

For runtime changes, measure cold start and a second edit separately. A component edit should normally hot reload. A manifest change should install dependencies again. The [workspace tests](../tests/workspace.test.mjs) cover these decisions and interrupted streams. The [integration tests](../tests/starters.test.mjs) exercise real starter servers, persistence and account isolation.
