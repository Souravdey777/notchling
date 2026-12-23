# Changelog

All notable changes to Bob the Notchling are listed here, newest first.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).
Downloads are on [GitHub Releases](https://github.com/Souravdey777/notchling/releases). The same list is on the website at [notchling.souravdey.space/docs/changelog/](https://notchling.souravdey.space/docs/changelog/).

## [Unreleased]

## [0.0.5] - 2026-12-23

Bob asks before anything runs in a terminal, says only what he really did, and writes proper notes when you dictate.

### Fixed
- In a terminal or code editor, Bob asks before he presses Return, and shows you the whole command he typed. He also asks before a paste that could run something ([#62](https://github.com/Souravdey777/notchling/pull/62), reported in [#45](https://github.com/Souravdey777/notchling/issues/45)).
- Bob asks before he opens anything that can run or install, such as a script, a `.pkg` or an app from Downloads, and before he opens files outside your usual folders ([#62](https://github.com/Souravdey777/notchling/pull/62)).
- When you click Allow, it covers only what Bob asked about, and only his very next action. A long question scrolls, and you can allow it once you've reached the end ([#62](https://github.com/Souravdey777/notchling/pull/62)).
- With Gemini or a local model, a reply that says something is done ("Email sent!") is checked against what Bob really did. If nothing shows it, he says so first and lists the steps that did run ([#61](https://github.com/Souravdey777/notchling/pull/61), reported in [#57](https://github.com/Souravdey777/notchling/issues/57)).

### Added
- Dictate into a notes app and you get notes, with headings and lists where you listed things. This works in Notes, Notion, Obsidian, Bear, Craft, Pages and Word ([#25](https://github.com/Souravdey777/notchling/pull/25)).
- From the source folder, `npx bob status` tells you whether Bob's Claude Code hooks are installed and whether he's answering ([#26](https://github.com/Souravdey777/notchling/pull/26)).
- News about Bob: now and then a tile and one bubble, such as "Bob's on Peerlist". Click to open it, × to put it away for good. You can turn it off in **Nudges and alerts** ([#61](https://github.com/Souravdey777/notchling/pull/61)).
- For contributors: tests and type checks run on every pull request ([#12](https://github.com/Souravdey777/notchling/pull/12)), and there are forms for bug reports and feature requests ([#24](https://github.com/Souravdey777/notchling/pull/24)).

Thanks to @arbsaad, who wrote the terminal and file checks, @LuisMoreStudio, who found the gaps behind them, @headhunter-in-residence, who reported the false "Email sent!", @kapilchauhan77, who added notes dictation, `npx bob status` and the issue forms, and @DannyHasen, who set up the automatic checks.

## [0.0.4] - 2026-12-20

Your API key now works without a restart, and keypad Enter asks before it sends.

### Fixed
- An API key added with menu › Bob's brain › Add an API key… now works on your next message. You no longer have to quit and reopen Bob. This works for Claude and Gemini keys ([#37](https://github.com/Souravdey777/notchling/pull/37), reported in [#32](https://github.com/Souravdey777/notchling/issues/32)).
- New setups get a `~/.bob/.env` with the key lines ready to fill in, no longer commented out. Set up on 0.0.3 and your file says `# ANTHROPIC_API_KEY=sk-…`? Delete the `#` at the start of that line ([#37](https://github.com/Souravdey777/notchling/pull/37)).
- When Bob is using your Mac, a keypad Enter that would send a message now gets the same "is this consequential?" check as Return. Before, it could skip that check ([#38](https://github.com/Souravdey777/notchling/pull/38)).

### Added
- On the website: a [docs page](https://notchling.souravdey.space/docs/) with pictures, and a Homebrew install line ([#28](https://github.com/Souravdey777/notchling/pull/28)).

Thanks to @CoachSteff, who wrote both fixes with tests, and to @ruputpalpaul, who reported the API key bug.

## [0.0.3] - 2026-12-18

Bob watches more AI coding agents, gets a calmer notch, and runs many commands instantly with no model. He also tells you about new versions himself.

### Added
- Codex, Cursor, OpenCode and Copilot CLI sessions show as tiles too, with no setup. Bob finds their processes, so no hooks are needed ([#14](https://github.com/Souravdey777/notchling/pull/14)).
- The song playing gets its own tile: ▶ Playing in pink or ❚❚ Paused in grey. Click it to play or pause ([#15](https://github.com/Souravdey777/notchling/pull/15)).
- Camera check: about 2 minutes before a meeting, Bob shows your camera for 15 seconds ([#14](https://github.com/Souravdey777/notchling/pull/14)).
- Instant commands with no model: lock, dark mode, empty the trash, eject, desktop icons, music controls, and ports ("kill port 3000") ([#14](https://github.com/Souravdey777/notchling/pull/14)).
- Open any installed app by whatever name you call it: "chrome" opens Google Chrome, and "spotfy" still finds Spotify ([#13](https://github.com/Souravdey777/notchling/pull/13)).
- "Copy the text on screen" and "read the QR code", done on your Mac by Apple's Vision ([#14](https://github.com/Souravdey777/notchling/pull/14)).
- Keeps your Mac awake while an AI session is working, and a system-wide mic mute on ⌥⇧M ([#14](https://github.com/Souravdey777/notchling/pull/14)).
- Update notices: a bubble once per version, an update tile with the release's headline, and a one-click DMG download.

### Changed
- Eight clear states. Bob listens when you send a prompt, keeps working through a single failed tool, and shows Stopped when a turn ends in an error ([#18](https://github.com/Souravdey777/notchling/pull/18)).
- Tiles fold away 5 s after you use the notch. They stay while the pointer is on one, and each has a × to dismiss it.
- The right side of the notch keeps what lasts: dictation with a running time while you hold fn, a meeting starting now or soon, the focus timer, or the song playing. Messages take that spot for 4 s, and long text scrolls.
- A clearer hint under the island: "Click to talk", with real keycaps.
- A new menu bar menu: plain labels, one tick for AI coding sessions, and live rows for the song, focus and permissions. Demo mode is gone ([#14](https://github.com/Souravdey777/notchling/pull/14), [#19](https://github.com/Souravdey777/notchling/pull/19)).
- Subagents no longer add copies of Bob beside the island. He stays alone in the notch ([#17](https://github.com/Souravdey777/notchling/pull/17)).
- His own finished task leaves after 10 minutes.
- Releases and downloads now live in [Souravdey777/notchling](https://github.com/Souravdey777/notchling/releases).

### Fixed
- A PR's "ready" tile clears itself once `gh pr merge` runs in any session ([#21](https://github.com/Souravdey777/notchling/pull/21)).
- Tiles no longer blink under the pointer, and clicks beside a tile reach the app underneath.
- A spoken "pause" pauses and "play" plays, instead of toggling.

## [0.0.2] - 2026-12-17

A smaller download: 209 MB, down from 347 MB. The app is the same, with Bob's voice still built in.

### Changed
- Dev tools and files that only the website and docs use are no longer bundled, and the disk image uses stronger compression ([#10](https://github.com/Souravdey777/notchling/pull/10)).

### Added
- Install with Homebrew: `brew tap souravdey777/tap && brew trust souravdey777/tap && brew install --cask bob-the-notchling` ([#10](https://github.com/Souravdey777/notchling/pull/10)).

### Fixed
- Safer hands, from a security review ([#1](https://github.com/Souravdey777/notchling/pull/1)):
  - Bob always asks before he presses or types in a window that is not in front.
  - The model's own notes no longer reach the "is this consequential?" check.
  - Bob reads on-screen elements only from the app he is working in. He skips password fields, password managers and Keychain Access.

## [0.0.1] - 2026-12-16

First release, for Macs with Apple silicon.

### Added
- Your Claude Code sessions at a glance: Bob reacts as each session reads, edits, runs and finishes, and hovering the island shows one tile per session.
- Hands: ask Bob to do something on your Mac and he does it while you watch, asking Allow / Cancel before anything consequential.
- Talk and dictate: ⇧⌘Space to talk to him hands-free, or hold fn anywhere to dictate into the app in front.
- A one-click setup checklist for the permissions his hands need.

[Unreleased]: https://github.com/Souravdey777/notchling/compare/v0.0.5...HEAD
[0.0.5]: https://github.com/Souravdey777/notchling/releases/tag/v0.0.5
[0.0.4]: https://github.com/Souravdey777/notchling/releases/tag/v0.0.4
[0.0.3]: https://github.com/Souravdey777/notchling/releases/tag/v0.0.3
[0.0.2]: https://github.com/Souravdey777/notchling/releases/tag/v0.0.2
[0.0.1]: https://github.com/Souravdey777/notchling/releases/tag/v0.0.1
