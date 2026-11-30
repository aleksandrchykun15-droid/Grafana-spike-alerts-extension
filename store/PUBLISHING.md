# Publishing to the Chrome Web Store

Once this is set up, releasing a version is: bump `version` in `manifest.json`, push to `main`.
The GitHub Action builds the store package, uploads it and submits it for review. Google usually
reviews within hours to a few days; after that Chrome updates everyone automatically.

## 1. Developer account (once)

1. Open https://chrome.google.com/webstore/devconsole/ with the Google account that will own the
   extension. Two-step verification must be on for that account.
2. Pay the one-time $5 registration fee and fill in the publisher details (a contact email must be
   verified).

## 2. First version by hand (once)

The API can't create a new item, so the first upload is manual.

1. Build the package:
   ```powershell
   python scripts\build-store.py
   ```
   → `dist\grafana-site-watch-<version>.zip` (no updater scripts, no `nativeMessaging`).
2. Developer Dashboard → **Add new item** → upload that zip.
3. Fill in the tabs from `store/LISTING.md` (store listing, privacy practices, distribution =
   **Unlisted**). Images are in `store/assets/` (re-render with `store\assets\render.ps1`).
4. **Submit for review.**
5. Note the item ID (32 letters, on the item's Package tab). The install link is
   `https://chromewebstore.google.com/detail/<item-id>`.

## 3. Automatic publishing from GitHub (once)

1. Google Cloud Console (https://console.cloud.google.com): create or pick a project, search for
   **Chrome Web Store API** and enable it.
2. IAM & Admin → **Service accounts** → create one (no roles needed) → Keys → **Add key → JSON**.
   Keep the file safe; it goes only into the GitHub secret below.
3. Developer Dashboard → **Account** → add the service account's email (one per publisher).
4. Developer Dashboard → **Publisher → Settings**: copy the **publisher ID**.
5. GitHub repo → Settings → Secrets and variables → Actions → **New repository secret**:
   - `CWS_SERVICE_ACCOUNT_KEY` — the whole JSON key file
   - `CWS_PUBLISHER_ID` — the publisher ID
   - `CWS_EXTENSION_ID` — the item ID from step 2.5
6. Test: Actions → **Publish to Chrome Web Store** → Run workflow. (Without the secrets the
   workflow only builds the zip and attaches it to the run.)

## Releasing

1. Change the code, bump `version` in `manifest.json` (the store rejects an upload with the same
   or a lower version), push to `main`.
2. Watch the run under Actions. When it says "submitted", the version is in review; the dashboard
   shows its status.

## Notes

- The store build drops `nativeMessaging` and the `tools/` updater: Chrome updates store installs
  itself, and the popup's Update button stays hidden there.
- The repo version (Load unpacked + `tools/install-updater.ps1`) still works for development.
- If you install the store version, remove the unpacked copy from `chrome://extensions`, so you
  don't get every alert twice. Settings are not shared between the two (different extension IDs):
  copy your site list into the store version's Settings.
