# Folio Studio

Folio Studio is an open-source editor for building a resume and portfolio from one professional profile. Open [Folio Studio](https://folio-studio.dynv6.net/) or use the [Render fallback](https://profile-studio-nwz9.onrender.com/).

## What you can do

- Edit the resume's contact details, headings, and body text, and drag sections to reorder them.
- Preview your resume and connect its sections to the portfolio template.
- Switch between light and dark mode inside the portfolio preview.
- Sign in to create a workspace or open your saved drafts.

Choose **Start from scratch** in the resume editor to open a separate blank draft. Add your name and resume content, then open **Portfolio** to match resume sections automatically. Once a section is matched, its connection survives edits to the heading. Review or override the sources in each portfolio section.

Click an editable element in the portfolio preview to open and focus its editor control. Click an editor field or section heading to bring its preview into view.

**Sync now** is available in both editors and saves their shared draft to Google Drive. Wait for **Synced to Google Drive** before continuing on another device. If both copies have changes, choose which copy to keep.

**Preview Portfolio** opens the current draft at full browser width in a separate tab. It updates while the editor stays open.

**Publish Portfolio Website** can prepare a ZIP or deploy to GitHub Pages or Cloudflare Pages. Include a local PDF or link to an individual Google Drive PDF shared with visitors.

## Run locally

```sh
npm install
npm run dev
```

The live resume preview shows the A4 PDF pages generated in your browser. **Download PDF** saves that same file directly to your device once the current preview is ready. Folio Studio v1 supports English-language resumes, including accented names and common punctuation. Other writing systems and emoji are outside the v1 export scope. A published portfolio can serve the one PDF included in its site ZIP.

## Repository layout

See the [development map](docs/development.md) for source entry points and focused checks by task.

- `src/` contains the editor, templates, and browser-side integrations.
- `pages/` contains the secondary HTML entry points for portfolio previews and resume exports. The main Vite entry point is `index.html`.
- `server/` contains the production HTTP server and publishing APIs.
- `build/` contains the Vite plugin that bundles the static portfolio for export and publishing.

## Connect your accounts

Copy **.env.example** to **.env.local** and set the real editor URL for `FOLIO_PUBLIC_ORIGIN`. Use that exact URL in the browser and in the provider settings. Restart after changing development settings. Rebuild after changing the Google client ID for a hosted build.

### Google Drive

1. In Google Cloud, enable the Google Drive API and create an OAuth client with type **Web application**.
2. Add the editor origin to **Authorized JavaScript origins**. For the default local setup, use `http://127.0.0.1:5173`. Add your Google account as a test user if the OAuth app is in testing.
3. Put the web client ID in `VITE_GOOGLE_CLIENT_ID`. Use **Continue with Google** to sign in and connect to Google Drive. Google may show a consent screen for `drive.file`. Folio Studio uses that permission to sync drafts, resume versions, and profile photos in its own folder. Signing out ends the in-browser session.
4. Open **Resume versions** and click **Save Version** to generate the PDF in the browser and save it directly to Drive with its editable resume. The private history keeps up to five versions. **Restore** changes the editor’s resume and leaves the published website alone until you publish again.
5. To upload a profile photo, open **Portfolio → Intro → Profile photo** and select **Upload photo to Google Drive**. The private Drive copy stays in the Folio Studio folder. A ZIP or published site embeds a public copy of the selected photo so visitors can see it without signing in.

### GitHub Pages

1. Register a GitHub App for Folio Studio. Set its user authorization callback to `<editor origin>/api/github/callback`, and disable webhooks for this integration.
2. Grant repository **Administration**, **Contents**, **Workflows**, **Pages**, and **Actions** read/write permissions. Keep the app private while testing on your own account. Set its slug, client ID, and client secret in the server configuration above.
3. In the Publish dialog select **GitHub Pages**. Install the GitHub App to the test account and connect GitHub. Choose a fresh portfolio repository name. Folio Studio creates a public repository and checks ownership and its management marker before later updates.
4. **Publish to GitHub Pages** commits the site files, starts the Pages workflow, and shows **Live** when GitHub reports success. Since the repository is public, include only content you intend to publish.

### Cloudflare Pages

1. In Cloudflare, open **Manage Account → OAuth clients** and register an authorization-code client with the `client_secret_post` token authentication method. Add `<editor origin>/api/cloudflare/callback` as a redirect URL. For local testing the default is `http://127.0.0.1:5173/api/cloudflare/callback`.
2. Select **Pages → Edit** and **Account Settings → Read** in the Cloudflare client. Folio Studio requests `page.write` and `account-settings.read` during authorization. Set `CLOUDFLARE_OAUTH_CLIENT_ID` and `CLOUDFLARE_OAUTH_CLIENT_SECRET` in `.env.local` or your host's server environment and restart the editor.
3. Open **Publish Portfolio Website → Cloudflare Pages → Publish directly → Connect Cloudflare**. Authorize your account, enter a project name, and click **Publish to Cloudflare Pages**. Publish to the same project name for updates. Folio Studio remembers the project per browser, account, and draft.
4. For public use, verify a domain you control and make the OAuth client public. A private client works for members of its Cloudflare account. **Upload a ZIP manually** is available under Cloudflare Pages without configuring OAuth in Folio Studio.

## Regression tests

For focused local browser checks and an editor launcher, see [local validation](docs/development.md#local-validation).

```sh
npm test
npx playwright install chromium
npm run test:browser
```

The browser suite builds and starts the production server on port 5190. It uses simulated Google and Drive responses and stub publishing accounts, so it needs no credentials or live deployments. The Node tests check resume matching and formatting along with the requests sent to GitHub and Cloudflare. The browser tests cover the editor, document previews, Drive sync and version history, photo controls, and publishing.

GitHub Actions runs lint and both suites on pull requests and pushes to `main`. When intentionally changing or removing a feature, update or remove the corresponding test in the same change. Before a release that changes provider setup, verify the live OAuth and publishing flow separately.

## Host the editor

Use Node.js 22.13 or newer for the built editor:

```sh
npm ci
npm run build
npm start
```

Set `PORT` to the port assigned by the host. Set `FOLIO_PUBLIC_ORIGIN` to the HTTPS URL and use the host’s secret settings for the GitHub and Cloudflare client secrets. Publishing sessions are held in process memory and expire after at most 45 minutes or on restart. Drafts and PDF history live in the user’s Drive.

The Node server responds to `GET /healthz` with `204 No Content`. Use it for host health checks or external uptime monitoring.
