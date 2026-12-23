# Contributing to Bob the Notchling

Thanks for wanting to help Bob. Small fixes, tests, docs and new moods are all welcome. If you're new here, start with an issue labelled [good first issue](https://github.com/Souravdey777/notchling/labels/good%20first%20issue).

## Run it

You need a Mac (Apple Silicon recommended), Node 24 or newer (the server runs TypeScript directly with `node`), and Xcode's command-line tools (`xcode-select --install`) if you work on his hands.

```bash
npm install
npm run dev        # Bob's server on 127.0.0.1:4848 + the island window
npm test           # Vitest
npm run typecheck  # tsc, no output means fine
```

- `npm run server` runs the server alone; open http://127.0.0.1:4848 in a browser to see Bob in a tab.
- `npm run fire -- Stop` (or any state or Claude Code hook event) sends him one fake event, and `npm run demo` cycles every state. You don't need Claude Code running to work on him.
- For chat, hands and dictation clean-up, [choose a provider](README.md#his-brain): Claude, Gemini, [Azure Foundry](README.md#azure-foundry) or a local model. Claude Code hooks are optional.
- `npm test -- test/azure.test.ts test/menu.test.ts` checks Azure request formats, tool replies, provider switching and the menu with mocked requests. No Azure credentials are needed.
- `BOB_PORT` moves the server off 4848 if you already run the installed app.
- Press `D` in the window for the debug overlay; `?state=typing` loops one state.

## Where things live

| Folder | What's in it |
|---|---|
| `server/` | The local server (Node, no framework): Claude Code events (`events.ts`), the ambient watchers (`ambient.ts`), model providers and Azure API routing (`llm.ts`), chat (`brain.ts`), dictation (`dictate.ts`, `voice.ts`), the hands agent loop (`hands.ts`) and its risk check (`risk.ts`). `index.ts` wires the HTTP routes and the `/stream` of Server-Sent Events. |
| `web/` | The page the island shows: three.js scene, the mascot and its animations (`mascot.ts`, `animations.ts`, `pose.ts`), the state queue (`controller.ts`), bubbles, session tiles and voice. Built with Vite. |
| `electron/` | The desktop shell: the transparent notch window, tray menu and global shortcuts (`main.mjs`). |
| `native/` | `hands.swift`: moves the mouse, types, reads the accessibility list and draws his cursor. Built with `swiftc` the first time it's needed. |
| `scripts/` | The `bob` CLI that installs the Claude Code hooks, `fire`/`demo`, packaging, and the scripts that re-shoot the README pictures and the site video. |
| `test/` | Vitest tests, one file per module (`test/risk.test.ts` tests `server/risk.ts`). |
| `site/` | The landing page at notchling.souravdey.space. |

## How we work

- **Small, focused changes.** One fix or feature per pull request. A short diff is easier to review and easier to undo.
- **Tests for logic.** Anything with a branch in it (event mapping, redaction, the risk check, parsing, settings merges) gets a test in `test/`. Pure UI tweaks don't need one, but say how you checked them.
- **Keep him calm and private.** The server binds to `127.0.0.1` only, never writes events to disk, and never blocks Claude Code. Changes that touch what leaves the Mac, or what his hands may do without asking, need a clear reason in the PR.
- **Plain style.** Match the code around you, prefer the standard library to a new dependency, and keep comments for the *why*.
- **Update the README** when you change something a user would notice.

## Send a pull request

1. Fork the repo and make a branch from `main`.
2. Make your change, then run `npm test` and `npm run typecheck`.
3. Open a pull request that says what changed and why, and how you checked it. A screenshot or short clip helps for anything on the island.
4. Link the issue it closes (`Closes #12`).

Found a bug or have an idea and no time to fix it? [Open an issue](https://github.com/Souravdey777/notchling/issues/new) with what you did, what you expected and what happened (`~/.bob/app.log` helps).

By contributing you agree that your work is released under the [MIT licence](LICENSE).
