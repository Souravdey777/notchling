<p align="center">
  <img src="docs/images/icon.webp" width="128" height="128" alt="Bob the Notchling app icon">
</p>

<h1 align="center">Bob the Notchling</h1>

<p align="center">
  A small furry creature who lives in your Mac's notch.<br>
  He keeps an eye on your Claude Code sessions, does things on your Mac when you ask,<br>
  and types what you say wherever your cursor is.
</p>

<p align="center"><b>An open-source alternative to OpenAI's Skydive</b> that lives in your notch and runs on the model you choose, including one on your Mac.<br>
  <a href="https://notchling.souravdey.space">notchling.souravdey.space</a> · <a href="https://github.com/Souravdey777/notchling/releases/latest">Download for Mac</a> · <a href="CONTRIBUTING.md">Contribute</a></p>

<p align="center"><b>macOS</b> (Apple Silicon recommended), <b>Windows</b> preview · bring your own API key or use your Claude, ChatGPT or Google subscription · MIT</p>

<p align="center">
  <img src="docs/images/island.webp" width="880" alt="Bob's island in a MacBook notch, looping: hovering shows three Claude Code session tiles, then he texts Jev step by step in Contacts and Messages with a Stop button, asks Allow or Cancel before sending, and says Done">
</p>

- **Your Claude Code sessions, at a glance.** He reacts as each session reads, edits, runs and finishes. Only a question breaks through; hover the island for one card per session, named by what you asked it, with the ones that finished while you weren't looking kept until you open them. PR ready (until it's merged), tests or a deploy failing, a meeting about to start and your focus timer get cards too. What lasts, like the song playing or the minutes left in a focus block, stays on the right of the notch.
- **Hands.** Ask him to do something on your Mac and he does it while you watch, with his own cursor, asking **Allow / Cancel** before anything consequential.
- **Talk and dictate.** ⇧⌘Space to talk to him hands-free. Hold **Fn** anywhere to dictate: what you say is cleaned up for the app in front (an email, a chat message, a prompt) and typed where your caret is.
- **Bring your own key, or your subscription.** Speech is transcribed on your Mac; chat, hands and dictation clean-up use your Anthropic API key with Claude Haiku, which costs a typical user a few dollars a month or less. Already pay for Claude, ChatGPT or Google AI? Bob can think through Claude Code, Codex, Gemini CLI or OpenCode instead, with no key (see [Subscriptions](#subscriptions-instead-of-a-key)).

## A look at the island

*Captured from the app's own page on a 14" MacBook Pro screen, with sample events standing in for real tasks and sessions. To re-shoot them after a UI change, keep Bob running, have `cwebp` (`brew install webp`) and run `npx electron scripts/readme-shots/main.cjs` (add a name such as `working` for just one).*

**He does the task while you watch.** The island shows what his hands are doing now and which step he's on, with a **Stop** button. A blue ring around his face means he's working.

<p align="center"><img src="docs/images/working.webp" width="880" alt="Working: Pressing “Search” in Contacts, Step 3 · search for Jev in Contacts, a Stop button and a blue progress bar"></p>

**He asks before anything consequential.** **Return** allows and **Esc** cancels from any app. The orange bar runs out over 2 minutes; no answer counts as Cancel.

<p align="center"><img src="docs/images/asking.webp" width="880" alt="Asking: On your Mac, a question, and Cancel (esc) / Allow (↩) buttons over an orange countdown bar"></p>

**He tells you when it's done**, in one line beside the notch.

<p align="center"><img src="docs/images/done.webp" width="880" alt="Done: a green tick, Done · Jev's card is open, 6 steps"></p>

**Setup takes one click.** The first time, he lists the two permissions his hands need and ticks each one off as you allow it.

<p align="center"><img src="docs/images/setup.webp" width="880" alt="Setup: Accessibility and Screen Recording checklist with an Open Settings button"></p>

**Hover the island for your Claude Code sessions**, one tile each with its project's colour, the one that needs you first; PRs, failing builds and meetings get tiles too. They fold away 5 s after the pointer leaves, and the **×** on a tile dismisses it. Turn them off in the menu bar with **Show Claude Code sessions**.

<p align="center"><img src="docs/images/sessions.webp" width="880" alt="Claude Code session tiles under the island: a PR ready, two sessions working, and a meeting in 5 minutes"></p>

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

## Windows (preview)

Bob runs on Windows 10 and 11 and thinks through your Claude subscription, so there's no API key to buy. Install him with `npm run package:win` (it makes `dist/Bob-the-Notchling-<version>-Setup.exe`, a one-click install into your user folder, plus `latest.yml` for updates), or run him from source. The installed app updates itself: every 4 hours it checks the GitHub releases of `bob.updateRepo` in `package.json`, downloads a newer version in the background, and the tray and update tile offer **Restart to update** (or it goes in when you next quit). `npm run release` uploads the installer and `latest.yml` to the `v<version>` release with the GitHub CLI.

```powershell
npm install
npm run dev              # server on 127.0.0.1:4848 + the island at the top of the screen
npx bob install          # hook it into Claude Code
```

- **Brain.** With no `ANTHROPIC_API_KEY`, he uses Claude Code signed in to your Claude plan: the `claude.exe` on your PATH, from Claude Code's own installer, or from the newest Claude Code VS Code extension (`BOB_CLAUDE_PATH` picks another). Sign in once by running `claude` in a terminal. He asks Sonnet at low effort (about 1–2 s an answer), keeps one Claude Code process started and waiting for your next message, and starts the next one while he thinks, so nothing waits on Claude Code starting up. Nothing is used from your plan until you ask him something.
- **Talk.** Ctrl+Shift+Space to talk hands-free, or hold **Ctrl+Win** anywhere to dictate into the app in front. Speech is turned into text on your PC by Whisper (`server/whisper.ts`): the model downloads once, about 100 MB, then nothing leaves the machine. Whisper is told the names of the apps in your Start Menu (and any `"vocabulary"` words in config.json), so "open Brave" stays "open Brave". When it still mishears, what you said is marked as spoken and the brain works out what you meant from the sound, the conversation and your apps ("open room" becomes **Open Brave**); opening an app straight away, with no model, only happens when the name matches an installed app. `"whisper": "small"` in config.json is more accurate and about 3x slower.
- **Hands.** `native/hands-win.cs` speaks the same protocol as the Mac's `hands.swift`: SendInput for the mouse and keyboard, UI Automation for the buttons and fields of the front window, screenshots, and his blue drop with a bubble showing where he acts (kept out of his own screenshots). It's built on first use with the C# compiler that ships with Windows, so there's nothing to install and no permissions to grant. Esc twice stops a task.
- **Admin apps.** Windows doesn't let a normal app click or type into one running as administrator. When a task needs one, he asks first, then Windows asks you (UAC), and his hands run as administrator until you quit him; the tray's **Let Bob use admin apps** does the same up front. The elevated helper talks to Bob over a named pipe only your account can open, after a one-time secret.
- **Your name, and his.** The first time he starts, he asks your name and what you'd like to call him; say "call yourself Pip" any time, or use the tray's **Give Bob a name…**. Kept in `~/.bob/profile.json`.
- **Other subscriptions.** Tray › Bob's brain also takes a ChatGPT plan (Codex CLI: `npm i -g @openai/codex`, then `codex login`) or a Google plan (Gemini CLI: `npm i -g @google/gemini-cli`, then `gemini`), found on Windows through npm's own shims.
- **Sees and sounds alive.** The edge of the screen glows while he looks at it or works on it (never in his own screenshots); ask "how do I look?" and he takes one photo with your camera, with the mirror showing and a shutter sound; little chirps tell you he's listening, heard you, is thinking, is acting (a tick per step), is done or got stuck. Tray › Nudges and alerts › Sound effects turns them off.
- **Meetings.** Tray › Show under the island › **Connect Google Calendar…**, or paste the calendar's *Secret address in iCal format* into his chat. He reminds you 5 minutes before each meeting (repeating ones, time zones, moved and cancelled ones included), checks your camera 2 minutes before, joins the Meet/Zoom/Teams link from the tile, and answers "what's next on my calendar?". Outlook and iCloud iCal links work too. The address is stored only in `~/.bob/calendars.txt`.
- **Reading the screen.** "Copy the text on screen" reads it with Windows' own OCR (on your PC, no download) and puts it on the clipboard; "read the QR code on screen" finds every QR code (jsQR) and copies it.
- **Quick commands, no model:** lock the PC, turn the display off, dark/light mode, volume up/down/mute, empty the Recycle Bin (asks first), "what's on port 3000" and "kill port 3000" (asks first, only your own processes), play/pause/next.
- **Around you.** Battery, memory and disk warnings, a busy CPU, the Spotify song (with play/pause/next through the media keys), the focus timer, water and bedtime nudges, and keeping the PC awake while Claude Code works.
- **Not on Windows yet:** the mic mute shortcut, ejecting disks, and code signing: the first launch shows SmartScreen's "Windows protected your PC" (More info, then Run anyway). UAC prompts themselves can never be clicked by an app, by design.

## Linux (preview): Ubuntu 26.04, GNOME on Wayland

Bob runs on Ubuntu 26.04 (GNOME 50, Wayland only) and other GNOME-on-Wayland desktops (Ubuntu 24.04 and later, Fedora), and thinks through your Claude subscription like on Windows. Once, install the system pieces his hands use, then run him from source:

```sh
sh scripts/linux-setup.sh   # python3-gi, AT-SPI, PipeWire for GStreamer, wl-clipboard, tesseract; turns on GNOME's accessibility bus
npm install
npm run dev                 # server on 127.0.0.1:4848 + the island
npx bob install             # hook it into Claude Code
```

`npm run package:linux`, run on Ubuntu, makes a `.deb` (which pulls in those pieces itself) and an AppImage in `dist/`, plus `latest-linux.yml`. Both update in the app like on Windows: the AppImage replaces itself, the `.deb` installs through dpkg (Ubuntu asks for your password). `npm run release` on the Ubuntu machine adds them to the same release.

- **Wayland's way.** A Wayland app can't read the screen or send clicks and keys by itself, so Bob's hands (`native/hands-linux.py`, Python with GObject, nothing to build) go through GNOME's own portals: Remote Desktop for the mouse and keyboard, Screen Cast for the screen, Global Shortcuts for his keys. The first time he looks at or uses your screen, GNOME asks **Allow remote interaction?** and which screen; allow it once and he remembers (a restore token in `~/.bob/portal-token`; tray › Permissions › **Use and see your screen** forgets it so GNOME asks again). A small orange icon shows in the top bar while he can.
- **Keys.** **Ctrl+Super+Space** (hold) dictates into the app in front, **Ctrl+Shift+Space** talks hands-free, **Ctrl+Super+Esc** stops a task. GNOME asks you to confirm them the first time and lists them in Settings › Keyboard › Keyboard Shortcuts, where you can change them.
- **Buttons and fields.** He reads the front window's buttons and fields through AT-SPI (the accessibility bus) and presses them by name, so a click lands even where Wayland hides window positions; for everything else he clicks from the screenshot.
- **The island.** It runs through XWayland so it can stay on top at the top of the screen; his glow round the screen, his drop where he acts and his bubble are drawn in a see-through window over everything that never takes a click (`overlay.html`). Wayland never tells an app where your pointer is, so his drop waits in the corner until he acts.
- **Apps.** "Open Brave" finds it among your apps' .desktop files (yours, the system's, Flatpak's and Snap's) and starts it with `gio launch`; links and folders open with `gio open`. Whisper is told those app names, like on Windows.
- **The same as Windows:** the Claude, ChatGPT and Google subscription brains (`claude` found on your PATH, in `~/.local/bin`, npm's or nvm's folders, or the VS Code extension), naming him, his sounds and camera look, meetings from your calendar's iCal address, and the quick commands: lock (`loginctl`), display off, dark/light mode (GNOME's colour scheme), volume (`wpctl`), empty the trash (`gio`), "what's on port 3000" (`ss`), and the song from any player through MPRIS. Screen text comes from Tesseract; QR codes from jsQR.
- **Not on Linux yet:** admin apps (a Wayland portal can't type into a password prompt), ejecting disks, KDE and other non-GNOME desktops (their portals differ), and X11-only sessions. Tested here only for its logic: the portal flow needs a real GNOME session, so please report what breaks.

## Quick start

```bash
npm install
npm run dev              # server on 127.0.0.1:4848 + the island
npx bob install          # hook it into Claude Code (~/.claude/settings.json)
```

Put your key in `~/.bob/.env` as `ANTHROPIC_API_KEY=...`, or pick a subscription from the tray's **Bob's brain** menu. `npx bob install --project` writes to `./.claude/settings.json` instead. `npx bob uninstall` removes only Bob's entries. Both back the file up to `settings.json.bak-<timestamp>` first.

## How it works

```
Claude Code --(async command hook: curl POST, 1 s timeout)--> 127.0.0.1:4848/event
server      --(Server-Sent Events /stream)-------------------> three.js page
page        shown in a transparent, always-on-top Electron window (or any browser tab)
```

- **Never in Claude Code's way.** The hooks are async command hooks: they run in the background, and when Bob isn't running, `curl` fails silently and exits 0. (HTTP hooks would show a "hook error" notice in the session whenever the server is down.) The server answers every event with `200 {}` and never makes a decision.
- **Private.** The server binds to `127.0.0.1` only and never writes events to disk. Its one outbound call is chat (below), to the model you picked (the Anthropic API by default, or the CLI of your subscription), and only once you've set a key or signed in; when you ask him to look at or use your screen, that chat includes a screenshot (see Hands). Voice, in and out, stays on the Mac. Bubbles show basenames and the first 28 characters of commands, with anything like `token=…`, `--password …` or `Bearer …` masked.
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
| tray **Dance!**, `npm run fire -- dance` | a bouncy dance | dance break! |

## Away from Claude Code

The server also watches a few things on your Mac (`server/ambient.ts`, all local, polled every 15–60 s). He tells you with a bubble or a tile; his pose stays the same, and his brain knows what's going on (away > battery > hot > focus > music).

| When | Bubble |
|---|---|
| no keyboard/mouse for 3 min | |
| battery ≤ 10% and discharging | battery 9% |
| CPU load above 90% of your cores | |
| tray **Focus timer** on: 25 min, then 5 off | focus · 25 min / break · 5 min |
| Spotify or Apple Music playing | ♪ track — artist |
| a timed calendar event starts within 5 min | Standup in 5 |
| every 45 active minutes | water break |
| midnight to 5am, every 20 min | it's 1am… bed? |
 The first calendar check asks macOS for Calendar access, and the first music check asks for Automation access to the player. Both prompts name the app that launched the server, usually your terminal. Say no and that feature just stays quiet.

## Talk to him

Press **⇧⌘Space** and just talk (below), or tray → **Type to me**, type, Enter. He works on it and answers in a box above his head; Esc closes it. He knows the time, what's going on around you and what your Claude Code sessions did in the last 30 minutes.

- Needs `ANTHROPIC_API_KEY`, either in the server's environment or in `~/.bob/.env` (loaded at start; the environment wins), or a subscription (below). Without either he says so instead of answering. Replies use Claude Haiku 5.5, the cheapest Claude model (`server/brain.ts`).
- Personality and who you are: `~/.bob/soul.md` and `~/.bob/me.md`, re-read on every message (`BOB_HOME` moves the folder).
- The conversation (last 20 turns) is kept in memory only and forgotten when the server restarts.

### Subscriptions instead of a key

Tray → **Bob's brain** picks who thinks for him. Besides Claude (API key), Gemini (API key) and a model on this Mac, he can use a subscription you're already signed in to, by running its command-line tool for each answer (`server/cli.ts`):

| Brain | Signs in with | Needs | Pictures |
|---|---|---|---|
| Claude subscription | Claude Pro or Max | [Claude Code](https://claude.com/claude-code), signed in (`claude`) | yes |
| ChatGPT subscription | ChatGPT Plus, Pro or Team | [Codex CLI](https://github.com/openai/codex), signed in (`codex login`) | yes |
| Google subscription | Google account | [Gemini CLI](https://github.com/google-gemini/gemini-cli), signed in (`gemini`) | no: text only |
| OpenCode | whatever you connected to it | [OpenCode](https://opencode.ai), signed in (`opencode auth login`) | yes |

- `BOB_PROVIDER=claude-code` (or `codex`, `gemini-cli`, `opencode`) picks one without the menu. Models default to Haiku and Sonnet for Claude, Flash and Pro for Gemini, and the tool's own default for Codex and OpenCode; set them in `config.json` under `brain`, e.g. `"claude-code": { "fast": "haiku", "strong": "opus" }`.
- Each answer starts the tool once, so replies take a few seconds longer than with a key and don't stream. Usage counts against your plan's limits, the same limits as using the tool yourself. The tool doesn't need to be open: Bob starts it in the background with the sign-in it saved.
- **When a plan hits its limit he switches by himself.** The next brain you have takes the same request (Claude, then ChatGPT through Codex, then Gemini CLI, then an API key you added), he says so in a bubble and in the tray (*Limit hit · using ChatGPT until 3 pm*), and your choice is back once its limit resets (read from the tool's own "resets 3pm" message, else tried again after 30 minutes). `"fallback": ["claude-code", "gemini-cli"]` under `brain` in `config.json` changes the order; `"fallback": false` turns it off.
- **First start asks how he should think:** say "subscription" (he names the plans he found on this computer) or "API key" and paste it. A key pasted into his chat at any time is saved in `~/.bob/.env` and never sent to a model. Tray › Bob's brain › *Choose subscription or API key…* asks again.
- He runs each tool in an empty temporary folder, deleted after every answer: Claude Code with no tools, hooks or MCP servers and nothing saved, Codex in its read-only sandbox, OpenCode with its read-only plan agent. Claude Code never sees `ANTHROPIC_API_KEY` from Bob, so it uses your subscription.
- With Gemini CLI his hands work from the accessibility list alone, since it can't be sent a screenshot.

**By voice, hands-free.** Press **⇧⌘Space** (or the tray's *Listen hands-free*) once and just talk: an orange dot on the island shows he's listening and pulses with your voice. Each time you finish a sentence it goes to him, he answers, and he listens again; silence doesn't end it.

**How he knows you've finished, and keeps up.** After a 200 ms pause a small turn model on your computer ([Smart Turn v3](https://github.com/pipecat-ai/smart-turn), the one Pipecat voice agents use, 8.7 MB) judges from your words and your voice whether you've finished: if you have, he goes at once; if not ("open Brave and…"), he waits up to 3 s for the rest instead of cutting you off. The same pause starts writing down what you said, so the words are ready the moment you stop. He keeps listening while he thinks and works: what you add then ("…and play lo-fi") goes to the same request, restarting his thinking or reaching his hands at their next step, like OpenAI's Skydive. He stops listening while he speaks, so he never hears himself. On Windows and Linux, other apps' sound (music, a video) is turned down while he listens, because the mic's echo cancellation only removes his own voice, and put back after. Press **⇧⌘Space** again, or click the orange dot, to stop. The chat's mic button still asks one question at a time.

**Dictation: hold Fn.** Hold **Fn** (🌐) anywhere, talk, let go: what you said is typed where your caret is. It's transcribed on your Mac (Apple speech, or Whisper if you've installed it), then a small Claude model removes the ums and false starts and formats it for the app in front: an email in Mail, a chat message in Slack or Messages, a clear prompt in Claude or a terminal. Your clipboard is put back afterwards. Fn with another key (Fn+arrow) is left alone, and a quick tap does nothing. Set *System Settings › Keyboard › Press 🌐 key to* **Do Nothing** so macOS doesn't open its own picker. `"dictation": "raw"` in `config.json` pastes exactly what was heard, without the model.

- ⇧⌘Space while he's listening: send now, don't wait for the pause. While he's talking: interrupt him and talk.
- Start typing while he listens and it switches to text. Esc stops everything.

- **Listening is local and needs no setup:** Bob uses Apple's built-in speech recognition (macOS 26+). The first time, macOS may fetch Apple's model for your language once. Audio is transcribed on your Mac and deleted; only the text goes on. **More accurate (optional):** install `whisper-cli` (`brew install whisper-cpp`) and put a `ggml-*.bin` model in `~/.bob/models` (or set `BOB_WHISPER_MODEL`); Bob then uses Whisper instead. `ggml-large-v3-turbo.bin` from [huggingface.co/ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp/tree/main) is the most accurate. `"vocabulary": [...]` in `config.json` teaches Whisper your names and terms.
- **Spoken replies:** off by default, so replies show as text right away. Turn on tray › **Speak replies** to hear him too. His voice ships with the app: [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) (Apache 2.0), run on your Mac, no account or download. It loads in about 8 s once speaking is on, then speech starts about 1 s after the text; until it's ready he uses the macOS voice. `"kokoro": { "voice": "am_puck", "pitch": 1.12, "speed": 0.92 }` in `config.json` shapes him (pitch above 1 sounds smaller and brighter; `af_heart` is the clearest voice). With `"speak": true` and no desktop app, the same.
- **In a cloned voice, locally:** with `"voiceClone"` in `config.json` pointing at a 10–30 s recording of a voice, the server runs [Chatterbox Turbo](https://github.com/resemble-ai/chatterbox) on the Mac's GPU (`server/tts.py`) and clones that voice. Free, offline, no account. It loads for ~25–40 s when the server starts, then makes speech about as fast as it plays (he starts ~3–5 s into a reply) and uses ~2 GB of RAM. Setup, once:
  ```bash
  uv venv ~/.bob/tts --python 3.12
  uv pip install --python ~/.bob/tts/bin/python chatterbox-tts "setuptools<81"
  ~/.bob/tts/bin/hf download ResembleAI/chatterbox-turbo   # ~4 GB of weights, once
  ```
  After that it runs fully offline (`HF_HUB_OFFLINE=1`): no network calls, even to check for updates.
- Until the clone is ready, or if it fails, he uses the free macOS system voice named by `"voice"` (`Rishi`, Indian English, by default). Any English name from `say -v '?'` works; a **Premium** or **Enhanced** download of it (System Settings › Accessibility › Spoken Content › System Voice › Manage Voices) is picked up automatically.
- The first time you talk, macOS asks to let **Electron** (that's Bob) use the microphone. Said no? Tray → **Microphone access…** opens the setting; switch Electron on and restart Bob.

## Hands: he can use your Mac

Ask him to do something ("open my calendar and move standup to 3", "what's on my screen?") and he does it while you watch. A blue drop cursor glides to each spot just before he acts. The island shows each step; before anything consequential (sending, posting, deleting, paying, accepting terms, changing settings) it asks **Allow / Cancel**, and no answer in 2 minutes counts as Cancel.

- **How:** each step is one fresh request to Claude with the task, a short list of what he has done, the front app's **accessibility list** (the buttons, fields and labels macOS keeps for screen readers) and at most one screenshot. He presses and types into listed elements directly, without moving your pointer; he clicks by pixel only when something isn't in the list. Older screenshots are never resent, so step 20 costs about what step 1 does, and the fixed rules and tools are cached.
- **Models:** `claude-haiku-5-5` first (change it with `BOB_HANDS_MODEL`); if it fails twice or repeats itself, `claude-sonnet-5-5` takes over for the rest of the task. The terminal running Bob prints each step's tokens.
- **No model at all** for simple requests, not even the chat one: "open Safari", "open the Downloads folder", "scroll down", "next tab", "press cmd+t" go straight to his hands.
- **Risk check, in code:** every action passes `server/risk.ts` before it runs, so asking first doesn't depend on the model remembering to. Clicking or pressing anything named like Send, Delete, Pay, Order, Submit, Accept, Install or Share asks you first; so do ⌘Q and ⌘⌫. Pressing Return (outside a search field) gets a quick text-only yes/no from Haiku, about 1.5 s: Return in a chat sends a message, in a search box it just searches. He refuses to type into password or code fields. If you allowed his own question just before, he doesn't ask twice. Limit: an unnamed button clicked by pixel passes the check.
- **Streamed:** each action runs as soon as the model has finished writing it, while it writes the next one.
- **Parts:** the agent loop is `server/hands.ts`; `native/hands.swift` moves the mouse, types, reads the accessibility list and draws his cursor. It is built with `swiftc` the first time he needs it, so you need Xcode's command-line tools (`xcode-select --install`).
- **Permissions, once:** macOS asks for **Accessibility** (mouse and keyboard) and **Screen Recording** (screenshots) for the app that runs Bob (your terminal, or Bob's window). Allow both in System Settings → Privacy & Security, then ask him again.
- **Watching and stopping:** while he works, the island shows the step and what he's doing in plain words ("Pressing “Search”"), with a **Stop** button; **Esc twice** stops him too. When he asks, **Return** allows and **Esc** cancels from any app, and a bar shows the 2 minutes left. If a permission is missing, he opens the right Settings pane for you. A task also stops after 5 minutes or 30 steps, or when he goes in circles. One task at a time.
- **Limits:** when he clicks by pixel he uses your real pointer, so don't use the mouse while he works. Main display only. He never types passwords, card numbers or one-time codes: he stops and leaves those to you. Text he reads on screen is treated as data, not orders.
- **What leaves your Mac:** at most one screenshot of your main display per step (none when the accessibility list is enough) plus the names and values of buttons, fields and labels in the task app's windows (never other apps' windows, password fields, or password managers and Keychain Access), sent to the model you picked; and a screenshot when he looks at the screen for chat. Screenshots are deleted from disk right after they're sent and are not kept in his chat memory. Each step is a model call, so tasks cost more than chat.

## The island

Bob lives in a black island around the notch (or a small pill at the top of the screen on Macs without one), on every desktop, with no Dock icon. Clicks pass through everywhere except the island. Hover it for the cards; click a card to land on that session, PR, meeting link or app. A card stays until you dismiss it with its **×**; a PR's card clears itself once `gh pr merge` runs in any session.

The right side of the notch keeps what lasts, in this order: **Dictating** with a running time while you hold fn, a meeting starting now or soon, the focus timer, then the song that's playing. A new message takes that spot for 4 s and then gives it back. Text too long for the space scrolls. The tray menu has **Listen hands-free**, **Type to me**, **Focus timer**, **Speak replies**, **Show Claude Code sessions** (their tiles and questions; off leaves only his own), **Mute** (on by default), **Dance!**, **Show/Hide** and **Quit**.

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
| `npm test` | Vitest: event mapping, redaction, the animation queue, the settings merge |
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
