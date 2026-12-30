# Architecture and implementation

[README](../README.md) · [Design tradeoffs](tradeoffs.md) · [Production](production.md)

## High-level architecture

Liftoff has two kinds of server. The **Liftoff API** manages accounts, projects and Gemini calls. A **generated server** runs inside the user's browser, alongside the project files. A request to the inventory API never needs to pass through the Liftoff API.

```mermaid
flowchart LR
  subgraph Browser
    UI["React workspace"]
    WC["WebContainer · npm and project files"]
    Preview["Site preview or API explorer"]
    UI -->|Accepted files| WC
    WC -->|Server URL and output| UI
    UI --> Preview
    Preview <-->|Project requests| WC
  end
  UI <-->|Session, saves and streamed replies| API["Express API"]
  API <--> DB[("SQLite")]
  API <--> Gemini
  API --> Auth["Google sign-in and SMTP"]
  UI -->|Publish source| GitHub
```

The browser owns the working copy. SQLite holds the latest saved copy and version checkpoints. Gemini receives context assembled for each request. It has no direct access to the running container.

## Low-level flow

The sequence below follows an edit to an existing project. A discarded edit leaves both the runtime and the saved project untouched.

```mermaid
sequenceDiagram
  participant W as Workspace
  participant A as Liftoff API
  participant G as Gemini
  participant R as ProjectRuntime
  W->>A: POST /chat with selected files and the request
  A->>G: Build instructions and context
  G-->>A: Generated text and usage
  A-->>W: Stream text events and a final done event
  W->>W: Validate files and show the diff
  opt User applies changes
    par Run the working copy
      W->>R: Sync changed files
      R-->>W: Preview status and process output
    and Save the snapshot
      W->>A: PUT /projects/:id with expected revision
      A-->>W: New revision or conflict
    end
  end
```

### From a message to files

1. [LandingPage](../frontend/src/pages/LandingPage.tsx) collects the prompt and optional screenshot. [Workspace](../frontend/src/pages/Workspace.tsx) coordinates follow-ups. `POST /enhance` rewrites text for review without starting a project.
2. On the first build, `POST /template` returns a starter from [defaults](../backend/src/defaults). Explicit project types skip model classification. With **Auto detect**, Gemini chooses the starter. A plan can be saved before a template exists.
3. [context.ts](../frontend/src/lib/context.ts) prepares the conversation. [The API](../backend/src/index.ts) checks the session, validates the mode, records usage and selects [instructions](../backend/src/prompts.ts). The three modes differ at the provider boundary.

| Mode | Input beyond the conversation | Result |
| --- | --- | --- |
| Plan | Project type and optional reference image | [Validated JSON](../backend/src/plan.ts) with an overview and 2–5 steps, converted to UI markup |
| Ask | Project index and selected current files when available | Markdown answer |
| Build | Starter on the first build, selected current files on revisions | Explanation, plan, complete changed files and summary |

4. `POST /chat` accepts `mode`, `messages`, `projectType` and optional `stream`, `image` and `repair`. Streaming uses newline-delimited JSON. [chat.ts](../frontend/src/lib/chat.ts) assembles text events, handles split lines and requires a final `done`. Errors stop the turn. Non-streaming callers receive a JSON `response`.
5. The file parser rejects incomplete tags, duplicate paths and unsafe paths. [Workspace](../frontend/src/pages/Workspace.tsx) checks changed package scripts and asks for approval on follow-up file changes. Accepted files update the working copy. Saving and running proceed independently.

### From files to a preview

[useWebContainer](../frontend/src/hooks/useWebContainer.ts) boots when files exist. [ProjectRuntime](../frontend/src/lib/runtime.ts) queues filesystem updates, mounts the initial tree, installs dependencies and starts the root `dev` or `start` script. It subscribes to `server-ready` before spawning the server. A 60-second listen timeout surfaces a failure.

| Starter | What runs inside the browser |
| --- | --- |
| React | Vite serves TypeScript, React and Tailwind. Client edits usually hot reload. |
| Node API | Express serves a JSON index at `/`. The [explorer](../frontend/src/lib/apiExplorer.ts) sends requests from inside the container to its loopback port. It limits responses to 512 KiB and requests to 20 seconds. |
| Full stack | Express handles `/api` and mounts Vite middleware on the same HTTP server. The exported production start script serves the compiled client. |

[Preview](../frontend/src/components/Preview.tsx) checks the iframe origin and sender for theme, diagnostic and thumbnail messages. [Database](../frontend/src/components/Database.tsx) reads the live JSON store or a selected project JSON file. Arrays of objects become tables.

### From a save to a checkpoint

[useProjectSave](../frontend/src/hooks/useProjectSave.ts) serializes saves. Each `PUT /projects/:id` sends a snapshot and its expected revision. [projects.ts](../backend/src/projects.ts) checks ownership and commits the snapshot and any new checkpoint in one SQLite transaction. A stale revision returns HTTP 409. Download local work before reloading a conflicted tab.

| Data | Where it lives |
| --- | --- |
| Identity and access | `users`, `profiles`, `google_accounts`, `sessions` and `mail_links`. [Accounts](../backend/src/accounts.ts) uses salted scrypt password hashes and seven-day HTTP-only session cookies. |
| Project state | `projects` stores the owner, latest snapshot, opened time and revision. `project_info` adds favorite status, modified time and an optional thumbnail. |
| History | `versions` stores checkpoint snapshots and bookmarks. Source changes create checkpoints. Chat-only saves and lockfile-only updates can advance the revision without creating one. |
| Usage | [generation_usage](../backend/src/generation.ts) records each admitted model request, its kind, model and reported token counts. |
| Temporary state | Unsaved editor buffers, processes, installed packages and runtime-only data disappear when the workspace closes. |

Reopening loads the saved snapshot without repeating generation. Restoring replaces the working files and conversation, then follows the normal save path. External GitHub commits and live API records are outside that restore operation.
