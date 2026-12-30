# Building and testing projects in Liftoff

[Back to Liftoff](../README.md) · [Architecture](architecture.md)

## Full-stack example

> Build a full-stack Pilates studio dashboard with a daily schedule, class capacity and a member check-in desk.

This sample pairs a React dashboard with an Express API. The dashboard reads the day's schedule from `GET /api/studio`. There are 12 bookings and four people have arrived.

![Forma Studio showing five classes, 12 bookings and four check-ins](images/studio.png)

### Edit code and see the result

Open **Code → src/App.tsx** and change `Studio overview` to `Today at Forma`. Click **Save**, then switch to **Preview**. The heading updates automatically without another AI request.

![Editing the dashboard heading in src/App.tsx with the Save button visible](images/studio-code.png)

### Check the data

Choose **Check in** next to Lena Ortiz. The app sends `POST /api/check-in/105` and updates the attendance count. Open **Database → Tables** to see the four collections that back the app. Each table represents an array in the running project's `.data/store.json`.

![Tables for classes, bookings, members and instructors, with row counts](images/studio-tables.png)

Open **bookings** and look for row 105. If the table was already open, use **Refresh data**. The booking count stays at 12 because checking in changes an existing record. These sample records last for the current session.

![Booking rows with member names, classes and attendance status](images/studio-bookings.png)

## API example

This example uses the Node starter and sample inventory data. Generated routes can vary. Use the paths shown in your own preview.

### 1. Decide what to build

![Signed-in project composer with Node API selected](images/new-project.png)

Choose **Node API** and try this prompt.

> Build a REST API for an inventory. Let me add items, list them and check the service health.

**Enhance** gives you an editable rewrite. You can keep the original. **Screenshot** attaches one PNG, JPEG or WebP reference to a message. Remove sensitive details first.

Choose **Plan** to get a proposal. Add “Reject blank item names” in **Plan only**, then use **Ask only** to ask how the data will be stored. Both leave the files alone. **Build this plan** uses the discussion so far. You can also switch to **Build** and send a final instruction.

### 2. Test the result

Green checks track generated files. Wait for the server to start before testing. If it fails, open **View error** and check the terminal. **Retry** restarts the preview. **Fix with AI** sends a diagnostic and selected source for a proposed edit.

![API explorer showing a successful POST with a 201 response and the new item](images/request.png)

1. Open **Preview → API explorer**. Select `POST /api/items`, enter `{"name":"Example"}` and choose **Send request**. The starter returns HTTP 201 and an ID.
2. Run `GET /api/items` to confirm the write. Use **New request** for unlisted paths or **Raw** to inspect the service index.
3. Open **Database → Refresh**. Choose the items table or inspect raw JSON. Records written to `.data/store.json` last for this running workspace. Reopening a saved project starts a fresh runtime.

For a React or full-stack project, **Preview** shows the site. Try a phone width, drag the edge or enter full screen. The site theme is independent of Liftoff’s theme. The starters support both light and dark unless you request a single mode.

### 3. Review a change

Ask Liftoff to “Filter items by name, ignoring case.” The first build runs automatically. Later file changes wait for review.

![Line diff adding a case-insensitive filter to GET /api/items](images/review.png)

Check each changed file, then **Apply changes** or **Discard** the proposal. For manual edits, save the file in **Code** before sending another request. Wait for **Saved** before leaving.

**Version history** lets you compare code, bookmark a checkpoint or restore its files and conversation. Restoring a different version preserves the previous code in history. **All projects** lets you search, filter, favorite, rename, duplicate or delete projects. Deleting a project also deletes its checkpoints.

### 4. Take the source with you

**Download ZIP** includes workspace files. Inspect the archive before sharing. **Publish** creates a new personal GitHub repository, private by default. Publishing is a one-time source upload. Later edits stay in Liftoff until you export them.

For the built-in publisher, [create a short-lived fine-grained token](https://github.com/settings/personal-access-tokens/new) under your personal account. The dialog uses **All repositories** to cover the new repository, which also grants access to existing ones. If that scope is too broad, use the ZIP instead.

| Permission | Access |
| --- | --- |
| [Repository creation](https://docs.github.com/en/rest/repos/repos#create-a-repository-for-the-authenticated-user) | Write |
| [Contents](https://docs.github.com/en/rest/git/trees#create-a-tree) | Read and write |
| Metadata | Read-only, automatic |

Review the file list. The publisher skips local environment files, runtime data, workflows and common credential paths. It does not apply custom `.gitignore` rules. The browser sends the token directly to GitHub. If creation succeeds but upload fails, retry in the same dialog.

To run an export locally, open the project directory and run `npm install` followed by `npm run dev`. For production, check the generated `package.json`. The React starter builds to `dist/`, the Node starter runs with `npm start`, and the full-stack starter uses `npm run build` followed by `npm start`. If the API writes to `.data/`, provide persistent storage or replace the file store before relying on it for real records.
