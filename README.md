# Liftoff · Dev Launchpad

Build a React site, a Node.js API or a full-stack app from a prompt. Liftoff uses Gemini to generate the code and runs it in your browser with WebContainers.

[![Full-stack studio dashboard running in Liftoff with a class schedule and check-in desk](docs/images/studio.png)](docs/walkthrough.md#full-stack-example)

- **Plan, ask or build.** Attach a screenshot, refine a proposal or ask about existing code before making changes.
- **Edit and preview.** [Change a file in Code](docs/walkthrough.md#edit-code-and-see-the-result), save it and see the update in Preview. Test screen sizes, send API requests and inspect JSON data.
- **Keep your work.** Reopen saved projects, restore a version, download a ZIP or publish the source to a new GitHub repository.

[![New project prompt](docs/images/new-project.png)](docs/images/new-project.png) | [![Inventory service with three testable endpoints](docs/images/workspace.png)](docs/images/workspace.png)
:---:|:---:
Start a project | Explore an API
[![Editing the studio heading in App.tsx](docs/images/studio-code.png)](docs/images/studio-code.png) | [![Reviewing a proposed change to the inventory API](docs/images/review.png)](docs/images/review.png)
Edit code and save to update Preview | Review AI changes
[![Studio database tables](docs/images/studio-tables.png)](docs/images/studio-tables.png) | [![Booking records with check-in status](docs/images/studio-bookings.png)](docs/images/studio-bookings.png)
Browse tables | Inspect booking records

## Run locally

Use Node.js 24+, npm, Chrome and a [Gemini API key](https://aistudio.google.com/apikey). From the repository root, install both apps and create the backend configuration.

```sh
npm --prefix backend ci
npm --prefix frontend ci
cp -n backend/.env.example backend/.env
```

Set `GEMINI_API_KEY` in `backend/.env`. Start each command in a separate terminal from the repository root.

```sh
npm --prefix backend run dev
npm --prefix frontend run dev
```

Open [localhost:5173](http://localhost:5173), choose **Sign in → Create account** and use a password of at least 12 characters. The API runs on port 3000. Google sign-in and SMTP are optional locally.

Try **REST API → Plan → Plan project**, then **Build this plan**. Follow the [illustrated walkthrough](docs/walkthrough.md) to send your first request.

## Production

Serve `frontend/dist` over HTTPS with cross-origin isolation. Run the compiled API separately with persistent SQLite storage. Set `VITE_API_URL` **before** building the frontend. See the [production guide](docs/production.md) for commands, headers, account setup and release checks.

## How it works

- [Architecture and implementation](docs/architecture.md) — system diagram, request flow, runtime and storage.
- [Engineering challenges and tradeoffs](docs/tradeoffs.md) — how we reduced startup work, handled failures and kept AI requests small.
