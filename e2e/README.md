# Journeys in the real app

These tests start the release build of Logiq Studio and use it as a person does: real mouse and key events over
WebView2's local debug port, real programs, real files. The browser stand-in the interface tests use can't find
what only the real window shows (moving components in the designer never worked in 1.12.0, and nothing noticed).

```powershell
npm run e2e:build        # the test build, in e2e/app (about five minutes)
npm run e2e              # every journey
npm run e2e -- run git   # the journeys whose names contain "run" or "git"
```

Each journey gets a fresh copy of its project from `fixtures/` and a fresh WebView profile, starts the app, and
closes it at the end. Whatever the app's programs started must have ended by then. A journey that fails leaves a
screenshot in `e2e/out`. The `looks` journey leaves screenshots of the main views in light and dark and in all
four languages in `e2e/out/looks`, and fails when a text doesn't fit its button, tab or label.

## It never touches an installed copy

The test build has an identifier of its own (`com.voltiq.logiq-studio-e2e`), so Windows' single-instance check
can't hand its folders to an installed Logiq Studio, and its updater asks only `127.0.0.1`. The runner refuses an
exe that isn't a test build, refuses a debug port another program holds, and checks that the port it drives
belongs to the process it started. It closes only that process.

## Tools

A journey that needs a tool which isn't installed is skipped and says so. Where the tool must be there, as in CI,
`LOGIQ_NEED_TOOLS` lists it (`jdk,git,python`…) and the journey fails instead. Downloads (JUnit, the Java
language server) happen only with `LOGIQ_E2E_DOWNLOADS=1`; without it the Java language server is copied from an
installed Logiq Studio if there is one.

## After a release

`upgrade.mjs` installs the previous release, lets it update itself to the new one and checks that open tabs,
unsaved text and settings came through. It installs Logiq Studio for real, so it runs only in CI (the Release
workflow's last job).
