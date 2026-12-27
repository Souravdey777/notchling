<p align="center">
  <img src="docs/images/icon.webp" width="128" height="128" alt="Bob the Notchling app icon">
</p>

<h1 align="center">Bob the Notchling</h1>

<p align="center">
  <a href="https://peerlist.io/souravdey777/project/bob-the-notchling"><img src="site/media/peerlist-badge-dark.svg" width="245" height="72" alt="Bob the Notchling is live on Peerlist Launchpad"></a><br>
  🚀 Bob is on Peerlist Launchpad this week. If he lives in your notch, an upvote helps a lot.
</p>

<p align="center">
  A small furry creature who lives in your Mac's notch.<br>
  He keeps an eye on your AI coding sessions, does things on your Mac when you ask,<br>
  and types what you say wherever your cursor is.
</p>

<p align="center"><b>An open-source alternative to OpenAI's Skydive</b> that lives in your notch and runs on the model you choose, including one on your Mac.<br>
  <a href="https://notchling.souravdey.space">notchling.souravdey.space</a> · <a href="https://github.com/Souravdey777/notchling/releases/latest">Download for Mac</a> · <a href="CONTRIBUTING.md">Contribute</a></p>

<p align="center"><b>macOS only</b> (Apple Silicon recommended) · Claude, Gemini or a local model · MIT</p>

<p align="center">
  <img src="docs/images/island.webp" width="880" alt="Bob's island in a MacBook notch, looping: hovering shows the hint row (click to talk, ⇧⌘Space hands-free, hold fn to dictate) and three session tiles, then he texts Jev step by step in Contacts and Messages with a Stop button, asks Allow or Cancel before sending, and says Done">
</p>

- **Your AI coding sessions, at a glance.** Claude Code through its hooks; Codex, Cursor's agent, OpenCode and Copilot CLI found by a process scan, no setup. He reacts as each session reads, edits, runs and finishes. Only a question breaks through; hover the island for one card per session, named by what you asked it, with the ones that finished while you weren't looking kept until you open them. PR ready (until it's merged), tests or a deploy failing, a meeting about to start and your focus timer get cards too. What lasts, like the song playing or the minutes left in a focus block, stays on the right of the notch.
- **Hands.** Ask him to do something on your Mac and he does it while you watch, with his own cursor, asking **Allow / Cancel** before anything consequential. Simple things (lock the screen, dark mode, what's on port 3000, pause the music, copy the text on screen) need no model at all.
- **Talk and dictate.** ⇧⌘Space to talk to him hands-free. Hold **Fn** anywhere to dictate: what you say is cleaned up for the place you're in (an email, a chat message, notes, a prompt, a subject line), websites included, and typed where your caret is.
- **Your model, your choice.** Speech is transcribed on your Mac. Chat, hands and dictation clean-up run on your ChatGPT Plus or Pro plan, on Claude or Gemini with your own API key, or on a model in Ollama or LM Studio on your Mac, where nothing leaves it. With Claude, chat and dictation use Haiku, which costs a typical user a few dollars a month or less; a local model costs nothing.

<p align="center"><a href="https://notchling.souravdey.space/#film"><img src="site/media/film-poster.webp" width="640" alt="Meet Bob: the poster of the launch film. Click to watch it, 1:36 with sound, on the website"></a><br>
  <b><a href="https://notchling.souravdey.space/#film">▶ Watch the film</a></b> (1:36): talking, dictating, and doing things across your apps.</p>

## A look at the island

*Captured from the app's own page on a 14" MacBook Pro screen, with sample events standing in for real tasks and sessions. To re-shoot them after a UI change, keep Bob running, have `cwebp` (`brew install webp`) and run `npx electron scripts/readme-shots/main.cjs` (add a name such as `working` for just one).*

**He does the task while you watch.** The island shows what his hands are doing now and which step he's on, with a **Stop** button. A blue ring around his face means he's working.

<p align="center"><img src="docs/images/working.webp" width="880" alt="Working: Pressing “Search” in Contacts, Step 3 · search for Jev in Contacts, a Stop button and a blue progress bar"></p>

**He asks before anything consequential.** **Return** allows and **Esc** cancels from any app. The orange bar runs out over 2 minutes; no answer counts as Cancel.

<p align="center"><img src="docs/images/asking.webp" width="880" alt="Asking: On your Mac, a question, and Cancel (esc) / Allow (↩) buttons over an orange countdown bar"></p>

**He tells you when it's done**, in one line beside the notch.

<p align="center"><img src="docs/images/done.webp" width="880" alt="Done: a green tick, Done · Jev's card is open, 6 steps"></p>

**Setup takes one click.** The first time, he asks what to think with: your ChatGPT plan, an API key you paste, or a model on this Mac. Then he lists the two permissions his hands need and ticks each one off as you allow it.

<p align="center"><img src="docs/images/setup.webp" width="880" alt="Setup: Accessibility and Screen Recording checklist with an Open Settings button"></p>

**Hover the island for your Claude Code sessions**, one tile each with its project's colour, the one that needs you first; Codex, Cursor, OpenCode and Copilot CLI sessions get tiles too, and so do PRs, failing builds and meetings. They fold away 5 s after the pointer leaves, and the **×** on a tile dismisses it. Turn them off in the menu bar under **Show under the notch › AI coding sessions**.

<p align="center"><img src="docs/images/sessions.webp" width="880" alt="Claude Code session tiles under the island: a PR ready, two sessions working, and a meeting in 5 minutes"></p>

**Only a question breaks through.** The island shows it with an **Open** button; the other sessions, Codex among them, wait in their tiles.

<p align="center"><img src="docs/images/states.webp" width="880" alt="A question on the island, needs your OK: running npm test, with an Open button; tiles below: one needs you, two working (one of them Codex), one stopped"></p>

**What lasts sits on the right of the notch**, like the song playing; hover for its tile, click it to play or pause.

<p align="center"><img src="docs/images/music.webp" width="880" alt="The song in the notch, Midnight City by M83, its tile under the island saying Playing, and the hint row: click to talk, ⇧⌘Space hands-free, hold fn to dictate"></p>

## Install the app

Download the .dmg from [Releases](https://github.com/Souravdey777/notchling/releases/latest), or install it with Homebrew:

```bash
brew tap souravdey777/tap && brew trust souravdey777/tap && brew install --cask bob-the-notchling
```

Bob isn't notarized by Apple yet, so the first time, right-click him in Applications and choose Open. `brew upgrade --cask bob-the-notchling` updates him.

To build it yourself:

```bash
npm install
npm run package -- --install   # builds "Bob the Notchling.app" and puts it in /Applications
npm run package -- --dmg       # also makes dist/Bob-the-Notchling-<version>-arm64.dmg to share
```

Open it from Applications: Bob starts his own server, lives in the notch with his face in the menu bar, and logs to `~/.bob/app.log`. Then hook him into Claude Code with `npx bob install`. `npm run icons` rebuilds the app and menu bar icons from `assets/concept/view-front.png`.

## Quick start

```bash
npm install
npm run dev              # server on 127.0.0.1:4848 + the island
npx bob install          # hook it into Claude Code (~/.claude/settings.json)
```

Put your key in `~/.bob/.env` as `ANTHROPIC_API_KEY=...` or `GEMINI_API_KEY=...`, or run Ollama (see [His brain](#his-brain-claude-gemini-or-a-local-model)). `npx bob install --project` writes to `./.claude/settings.json` instead. `npx bob uninstall` removes only Bob's entries. Both back the file up to `settings.json.bak-<timestamp>` first. `npx bob status` tells you whether his hooks are in `~/.claude/settings.json` and `./.claude/settings.json`, and whether his server answers where they send.

**Let Claude Code talk through Bob** (optional), once, in a terminal:

```bash
claude mcp add --scope user --transport http bob http://127.0.0.1:4848/mcp
```

New sessions then have two tools: **say** shows a short line on the island (spoken only if "Read replies out loud" is on), and **ask** shows a question with 2 to 4 buttons and gives Claude your answer. Try "ask me on Bob which one I prefer". Both are labelled as Claude Code's. You answer by clicking; after 2 minutes without a click, Claude is told you didn't answer. They can't use Bob's hands, and an answer never counts as an Allow for something Bob is doing. `claude mcp remove --scope user bob` takes them out.

## How it works

```
Claude Code --(async command hook: curl POST, 1 s timeout)--> 127.0.0.1:4848/event
server      --(Server-Sent Events /stream)-------------------> three.js page
page        shown in a transparent, always-on-top Electron window (or any browser tab)
```

- **Never in Claude Code's way.** The hooks are async command hooks: they run in the background, and when Bob isn't running, `curl` fails silently and exits 0. (HTTP hooks would show a "hook error" notice in the session whenever the server is down.) The server answers every event with `200 {}` and never makes a decision.
- **Private.** The server binds to `127.0.0.1` only and never writes events to disk. Its one outbound call is to the model you picked (below): Anthropic, OpenAI, Google or the service you named once you've set a key, or nothing at all with a local model. When you ask him to look at or use your screen, that call includes a screenshot (see Hands). Voice, in and out, stays on the Mac. Bubbles show basenames and the first 28 characters of commands, with anything like `token=…`, `--password …` or `Bearer …` masked.
- **Calm.** Every state shows for at least 1.2 s, repeats collapse (five Reads = one "reading"), and when events pile up the highest-priority one wins: needs you > failed > done > working > idle. He drops back to idle after 20 s of quiet, renders at 30 fps while idle, and stops rendering when the window is hidden. `prefers-reduced-motion` gives smaller, slower moves.

## States

He has eight states: idle, listening, working, needs you, done, failed, sleep and dance.

| Claude Code event | He… | Bubble |
|---|---|---|
| `UserPromptSubmit` | listens, with a little hop | on it |
| `PreToolUse` (any tool), `SubagentStart` | works away | reading Header.tsx / editing Header.tsx / running npm test / calling in help |
| `PostToolUseFailure` | keeps working: one failed tool isn't a failed turn | that didn't work |
| `PermissionRequest`, `Notification` | hops and waves until you answer | needs your OK: … / waiting for you |
| `Stop` | two happy hops, arms up | done |
| `StopFailure` | a startled wobble; the session's tile says Stopped | hit an error |
| 5 min with no events | plops down and dozes | zzz |
| menu **Make Bob dance**, `npm run fire -- dance` | a bouncy dance | dance break! |

## Away from Claude Code

The server also watches a few things on your Mac (`server/ambient.ts`, all local, polled every 15–60 s). Each one can be turned off in the menu under **Show under the notch** or **Nudges and alerts**. He tells you with a bubble or a tile; his pose stays the same, and his brain knows what's going on (away > battery > hot > focus > music).

| When | Bubble |
|---|---|
| no keyboard/mouse for 3 min | |
| battery ≤ 10% and discharging | battery 9% |
| CPU load above 90% of your cores | |
| memory free below 10% | memory's tight |
| under 10 GB free on the startup disk (once a day) | disk almost full · 8 GB left |
| menu **Start a focus session**: 25 min, then 5 off | focus · 25 min / break · 5 min |
| Spotify or Apple Music playing | ♪ track — artist |
| a timed calendar event starts within 5 min | Standup in 5 |
| about 2 min before a calendar event | camera check (your camera shows for a few seconds) |
| every 45 active minutes | water break |
| midnight to 5am, every 20 min | it's 1am… bed? |

**News about Bob.** Every 4 hours the app reads one small file, [`site/news.json`](site/news.json) on the website, and sends nothing. If there's news he says it once and keeps a tile that opens the link, until you click it, close it or it's over. Untick **Nudges and alerts › News about Bob** and the file is never read. To post news, edit that file and deploy the site: a new `id` for each item, `title` (the tile fits about 18 characters, the bubble 60), `note` (the second line, about 14 fit), an https `url`, and `until`, when it goes away. `{}` means no news. `BOB_NEWS=http://… npm run dev` tries a file before it's live.

With **Keep Mac awake while AI works** on (the default), macOS's `caffeinate` keeps the Mac from idle sleep while any coding session is working, and lets it sleep once they've all been quiet. **Mute my mic** (⌥⇧M) mutes the microphone for every app and gives the old level back when you unmute.

The first calendar check asks macOS for Calendar access, and the first music check asks for Automation access to the player. Both prompts name the app that launched the server, usually your terminal. Say no and that feature just stays quiet.

## His brain: Claude, Gemini or a local model

Pick one in the menu bar under **Bob's brain**; it switches at once (`server/llm.ts`). Each has a fast model, for chat, dictation clean-up and the risk check, and a strong one for his hands.

| Brain | What it needs | Fast / strong model |
|---|---|---|
| **Claude** (default) | `ANTHROPIC_API_KEY` | `claude-haiku-5-5` / `claude-sonnet-5-5` |
| **ChatGPT** | A ChatGPT Plus or Pro plan, no key | `gpt-6.2-sol` for both |
| **Gemini** | `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) | `gemini-flash-latest` / `gemini-pro-latest` |
| **This Mac (private)** | Ollama or LM Studio running | `qwen3-vl:8b-instruct` for both |
| **Another AI service** | `AI_URL`, `AI_API_KEY`, `AI_MODEL` | `AI_MODEL` for both |

- Keys go in `~/.bob/.env`, read again whenever the file changes, so no restart is needed (the environment wins). **Bob's brain › Add an API key…** opens that file. With no key he asks on the island, where you can paste a Claude or Gemini key; he saves it there, readable only by you.
- **ChatGPT** opens your browser to sign in and approve Bob; he never sees your password. What you ask, and screenshots while he uses your Mac, go to OpenAI and count towards your plan's limits. The sign-in is kept in `~/.bob/chatgpt.json`, readable only by you. **Bob's brain › Sign out of ChatGPT** removes it. This uses an OpenAI preview, so it may change.
- **Another AI service** is any that speaks the OpenAI chat format. Put its address (up to `/v1`), key and model in `~/.bob/.env`. His hands send screenshots, so pick a model that can see images and use tools. Your messages and those screenshots go to that service, so its address has to be `https` (plain `http` works only for this Mac), and check that its terms allow an app like Bob.
- A local model talks the OpenAI chat format at `http://localhost:11434/v1/` (Ollama) by default. For LM Studio or llama.cpp, set `"brain": { "local": { "url": "http://localhost:1234/v1/" } }` in `config.json` or `BOB_LOCAL_URL`. His hands send screenshots, so pick a model that can see images; `ollama pull qwen3-vl:8b-instruct` gets the default. With a local model nothing he hears or sees leaves your Mac.
- Small models sometimes say "sent!" without doing anything. With Gemini or a local model, a reply that reports something done is checked against the record of what his hands did (`server/claims.ts`, one or two more short model calls); if nothing shows it, he says so in front of the reply. It's a model's check, so it can miss one, or doubt a true one.
- `config.json`'s `"brain"` sets the default provider and the model names (`"gemini": { "fast", "strong" }`, `"local": { "fast", "strong" }`); `BOB_PROVIDER=gemini` overrides it for one run.

## Talk to him

Press **⇧⌘Space** and just talk (below), or menu → **Type to Bob**, type, Enter. He works on it and answers in a box above his head; Esc closes it. He knows the time, what's going on around you and what your Claude Code sessions did in the last 30 minutes.

- Needs a brain (above): a key for Claude or Gemini, or a local model running. Without one he says so instead of answering. With Claude, replies use Claude Haiku 5.5, the cheapest Claude model (`server/brain.ts`).
- Personality and who you are: `~/.bob/soul.md` and `~/.bob/me.md`, re-read on every message (`BOB_HOME` moves the folder).
- The conversation (last 20 turns) is kept in memory only and forgotten when the server restarts.

**By voice, hands-free.** Press **⇧⌘Space** (or the menu's *Bob is listening*) once and just talk: an orange dot on the island shows he's listening and pulses with your voice. Each time you finish a sentence (about a second of quiet, measured against your room's own background noise) it goes to him, he answers, and he listens again; silence doesn't end it. He keeps listening while he works and talks: say "yes" or "no" when he asks (only what you say after the question counts), "stop" to end a task, or talk over him. Anything else you say during a task comes next. Press **⇧⌘Space** again, or click the orange dot, to stop. The chat's mic button still asks one question at a time.

**Dictation: hold Fn.** Hold **Fn** (🌐) anywhere, talk, let go: what you said is typed where your caret is. It's transcribed on your Mac (Apple speech, or Whisper if you've installed it), then the fast model of the brain you picked removes the ums and false starts and formats it for the place you're in: an email in Mail or Gmail, a chat message in Slack, Messages or WhatsApp, notes with headings and lists in Notes, Notion, Obsidian, Bear, Craft, Pages, Word or Google Docs, a clear prompt in Claude, ChatGPT or a terminal, a comment on GitHub, and one short line in a subject or search box. In a browser he goes by the website's name, or the end of the tab's title if the browser doesn't share it; neither leaves your Mac. Your clipboard is put back afterwards. Fn with another key (Fn+arrow) is left alone, and a quick tap does nothing. Set *System Settings › Keyboard › Press 🌐 key to* **Do Nothing** so macOS doesn't open its own picker. `"dictation": "raw"` in `config.json` pastes exactly what was heard, without the model.

- ⇧⌘Space while he's listening: send now, don't wait for the pause. While he's talking: interrupt him and talk.
- Start typing while he listens and it switches to text. Esc stops everything.

- **Listening is local and needs no setup:** Bob uses Apple's built-in speech recognition (macOS 26+). The first time, macOS may fetch Apple's model for your language once. Audio is transcribed on your Mac and deleted; only the text goes on. **More accurate (optional):** install `whisper-cli` (`brew install whisper-cpp`) and put a `ggml-*.bin` model in `~/.bob/models` (or set `BOB_WHISPER_MODEL`); Bob then uses Whisper instead. `ggml-large-v3-turbo.bin` from [huggingface.co/ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp/tree/main) is the most accurate. `"vocabulary": [...]` in `config.json` teaches Whisper your names and terms.
- **Spoken replies:** off by default, so replies show as text right away. Turn on menu › **Read replies out loud** to hear him too. His voice ships with the app: [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) (Apache 2.0), run on your Mac, no account or download. It loads in about 8 s once speaking is on, then speech starts about 1 s after the text; until it's ready he uses the macOS voice. `"kokoro": { "voice": "am_puck", "pitch": 1.12, "speed": 0.92 }` in `config.json` shapes him (pitch above 1 sounds smaller and brighter; `af_heart` is the clearest voice). With `"speak": true` and no desktop app, the same.
- **In a cloned voice, locally:** with `"voiceClone"` in `config.json` pointing at a 10–30 s recording of a voice, the server runs [Chatterbox Turbo](https://github.com/resemble-ai/chatterbox) on the Mac's GPU (`server/tts.py`) and clones that voice. Free, offline, no account. It loads for ~25–40 s when the server starts, then makes speech about as fast as it plays (he starts ~3–5 s into a reply) and uses ~2 GB of RAM. Setup, once:
  ```bash
  uv venv ~/.bob/tts --python 3.12
  uv pip install --python ~/.bob/tts/bin/python chatterbox-tts "setuptools<81"
  ~/.bob/tts/bin/hf download ResembleAI/chatterbox-turbo   # ~4 GB of weights, once
  ```
  After that it runs fully offline (`HF_HUB_OFFLINE=1`): no network calls, even to check for updates.
- Until the clone is ready, or if it fails, he uses the free macOS system voice named by `"voice"` (`Rishi`, Indian English, by default). Any English name from `say -v '?'` works; a **Premium** or **Enhanced** download of it (System Settings › Accessibility › Spoken Content › System Voice › Manage Voices) is picked up automatically.
- The first time you talk, macOS asks to let **Electron** (that's Bob) use the microphone. Said no? Menu → **Permissions › Microphone** opens the setting; switch Electron on and restart Bob.

## Hands: he can use your Mac

Ask him to do something ("open my calendar and move standup to 3", "what's on my screen?") and he does it while you watch. A blue drop cursor glides to each spot just before he acts. The island shows each step; before anything consequential (sending, posting, deleting, paying, accepting terms, changing settings) it asks **Allow / Cancel**, and no answer in 2 minutes counts as Cancel.

- **How:** each step is one fresh request to the model with the task, a short list of what he has done, the front app's **accessibility list** (the buttons, fields and labels macOS keeps for screen readers) and at most one screenshot. He presses and types into listed elements directly, without moving your pointer; he clicks by pixel only when something isn't in the list. Older screenshots are never resent, so step 20 costs about what step 1 does, and with Claude the fixed rules and tools are cached.
- **Models:** the brain's strong model does every step (`claude-sonnet-5-5`, `gemini-pro-latest`), because the fast one lost its way on longer tasks. It costs more per step than chat does. With Claude, `BOB_HANDS_MODEL` picks another, and chat then uses it too. The terminal running Bob prints each step's tokens.
- **No model at all** for simple requests, not even the chat one: "open Safari", "open the Downloads folder", "scroll down", "next tab", "press cmd+t" go straight to his hands. "Open chrome" or "open vs code" finds the installed app by what you call it, even a letter or two off. So do these Mac commands (`server/mac.ts`): lock the screen, turn off the display, dark or light mode, hide or show the desktop icons (asks first, since it restarts Finder), eject all (asks first), empty the trash (asks first), pause / play / next / previous song in Spotify or Apple Music, "what's on port 3000" and "kill port 3000" (asks first, and only your own processes). "Copy the text on screen" and "read the QR code" put it on your clipboard, read by Apple's Vision on your Mac. The menu's **What can Bob do?** has a few to try.
- **Risk check, in code:** every action passes `server/risk.ts` before it runs, so asking first doesn't depend on the model remembering to. Clicking or pressing anything named like Send, Delete, Pay, Order, Submit, Accept, Install or Share asks you first; so do ⌘Q and ⌘⌫, and opening something that can run or install (`.app`, `.command`, `.sh`, `.pkg`, `.dmg` and the like) or a path outside your usual folders (Desktop, Documents, Downloads, iCloud Drive…). Installed apps, web links and ordinary documents just open. Pressing Return (outside a search field) gets a quick text-only yes/no from the fast model (with Claude, Haiku, about 1.5 s): Return in a chat sends a message, in a search box it just searches. In a terminal or code editor, Return always asks, and shows you what he typed and which other keys he pressed; so does a paste that could run something. He refuses to type into password or code fields. If you allowed his own question just before, he doesn't ask twice; that Allow covers only the very next action, only if it's what he asked about, and never a terminal command or a file to open. Limit: an unnamed button clicked by pixel passes the check.
- **Streamed:** each action runs as soon as the model has finished writing it, while it writes the next one.
- **Parts:** the agent loop is `server/hands.ts`; `native/hands.swift` moves the mouse, types, reads the accessibility list and draws his cursor. It is built with `swiftc` the first time he needs it, so you need Xcode's command-line tools (`xcode-select --install`).
- **Permissions, once:** macOS asks for **Accessibility** (mouse and keyboard) and **Screen Recording** (screenshots) for the app that runs Bob (your terminal, or Bob's window). Allow both in System Settings → Privacy & Security, then ask him again.
- **Watching and stopping:** while he works, the island shows the step and what he's doing in plain words ("Pressing “Search”"), with a **Stop** button; **Esc twice** stops him too. When he asks, **Return** allows and **Esc** cancels from any app, and a bar shows the 2 minutes left. If a permission is missing, he opens the right Settings pane for you. A task also stops after 5 minutes or 30 steps, or when he goes in circles. One task at a time.
- **Limits:** when he clicks by pixel he uses your real pointer, so don't use the mouse while he works. Main display only. He never types passwords, card numbers or one-time codes: he stops and leaves those to you. Text he reads on screen is treated as data, not orders.
- **What leaves your Mac:** at most one screenshot of your main display per step (none when the accessibility list is enough) plus the names and values of buttons, fields and labels in the task app's windows (never other apps' windows, password fields, or password managers and Keychain Access), sent to the model you picked; and a screenshot when he looks at the screen for chat. Screenshots are deleted from disk right after they're sent and are not kept in his chat memory. Each step is a model call, so tasks cost more than chat.

## The island

Bob lives in a black island around the notch (or a small pill at the top of the screen on Macs without one), on every desktop, with no Dock icon. Clicks pass through everywhere except the island. Hover it for the cards; click a card to land on that session, PR, meeting link or app. A card stays until you dismiss it with its **×**; a PR's card clears itself once `gh pr merge` runs in any session.

The right side of the notch keeps what lasts, in this order: **Dictating** with a running time while you hold fn, a meeting starting now or soon, the focus timer, then the song that's playing. A new message takes that spot for 4 s and then gives it back. Text too long for the space scrolls. The menu (his face in the menu bar) has **Bob is listening** (⇧⌘Space), **Type to Bob**, **What can Bob do?**, the song playing with play/pause, next and previous, **Mute my mic** (⌥⇧M), **Start a focus session**, **Keep Mac awake while AI works**, **Open Bob at login** (installed app only, off by default; macOS may want your OK in Login Items), **Show under the notch** (AI coding sessions, meetings, what's playing), **Nudges and alerts** (battery, memory and disk; water; bedtime; news about Bob; sound effects, off by default), **Bob's brain**, **Shortcuts** (pick another for talking and for the mic, or turn them off, if one clashes with another app), **Read replies out loud**, **Permissions** (microphone, Accessibility, screen, camera, each with a way to allow it), **Make Bob dance**, **Help and more** (website, GitHub, report a problem, the log, the test lab), **Hide Bob** and **Quit**. When a new version is out, an **Update** row appears at the top.

If a Bob server is already running, `npm run dev` just opens the window against it.

## Scripts and dev tools

| | |
|---|---|
| `npm run dev` | server + desktop window |
| `npm run server` | server only; open http://127.0.0.1:4848 in a browser |
| `npm run demo` | cycles every state every 3 s (for recordings) |
| `npx electron scripts/readme-shots/main.cjs` | re-captures the README pictures in `docs/images` from the running app |
| `npx electron scripts/site-video/record.cjs` | records `site/media/hero.mp4`; the animated `docs/images/island.webp` at the top is made from it (24 fps, 1760 px wide, `img2webp -lossy -q 85`) |
| `npm run fire -- <state or HookEvent>` | sends one fake hook payload, e.g. `npm run fire -- Stop` |
| `npm test` | Vitest: event mapping, redaction, the animation queue, the settings merge, the menu, the risk check, hands and the model adapter |
| `D` | debug overlay: last 10 events, current state, FPS |
| `?state=typing` | loops one state |
| `?lab` | test lab: every feature of the notch on a button, with a tour; it runs in the page, so your real Bob is untouched |
| `?rig` / `?face` | skeleton check / face shape-key lab |
| `?model=path.glb` | try another model without editing `config.json` |

## The model

`config.json` points at the GLB (`"model": "assets/mascot.glb"`), a rigged model made from the concept art in `assets/concept/`. `"anims": "mascot"` gives him moves made for a round body; `"frame"` sets how the island's camera frames his face. Meshy and Mixamo rigs both work: bones are matched by name and missing ones are skipped, so you can swap in your own character with `?model=path.glb`.

## Contributing

Bug fixes, tests, new moods and docs are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers running Bob from source, where things live and how to send a pull request; issues labelled [good first issue](https://github.com/Souravdey777/notchling/labels/good%20first%20issue) are a good place to start.

## Licence

MIT
