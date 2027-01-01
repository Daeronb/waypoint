# Waypoint

A personal planning app: what a pot pays each month (Engine), where that is enough to live (Match), what to do and when (Path),
and what to do if something happens (Playbooks).

Live data: the ECB deposit rate and ECB exchange rates, once a day. Yields and texts are stamped with a date.

## Files
- `data.js`: all content. `app.js`: all logic. `app.css`, `index.html`, `sw.js`, `manifest.webmanifest`, `icons/`.
- This repository is public. No balances, account details or purchase history belong in it.

## Updating
1. Upload the changed files to the top level of the repository.
2. Wait a minute, then reopen the app, or use Menu → Check for updates.

`APP_VERSION` (app.js), `DATA_VERSION` (data.js) and `CACHE` (sw.js) go up together.
Step ids in `PATH` never change: saved checkmarks hang on them.

Your dials, checkmarks and departure estimate live only in your browser. Menu → Backup and restore moves them.

Not financial, tax, legal or immigration advice.
