# Bob 2.0: plan

Written Friday 25 December 2026, 20:00 IST. Updated Sunday 27 December. **Status: scope approved. Safety fixes done. ChatGPT sign-in works on a Plus account. Next: try it in the app, then go / no-go. Launch moved to Monday.**

## The short version

**Headline: Bob runs on the ChatGPT plan you already have.** Click "Continue with ChatGPT", approve it in the browser, and Bob can think, dictate and use your Mac. No API key.

- **Why this one:** the biggest hurdle for new users is the API key. Seven people asked for, or built, a way to use a plan they already pay for.
- **Why it's possible now:** OpenAI documents this for [open source and locally hosted apps](https://developers.openai.com/siwc/token-sharing-open-source). It's a preview. It supports the two things Bob's hands need, pictures and tool calls.
- **Why it earns "2.0":** it changes who can use Bob, and it shows well on video: one click, then Bob does a task.

**Launch:** Monday 28 December, about 17:00 IST (moved from Sunday).
**Version:** tag it `v2.0.0`.
**The one big unknown was the sign-in.** It failed three times, then worked on Sunday 27 December with a Plus account. A brand-new sign-in from start to finish hasn't been repeated yet.

## What goes in

Sizes and times are guesses from reading the code. S = under 60 lines, M = 60 to 200, L = 200 to 500, tests not counted.

| | What you get | Where | Size | Risk | Who asked |
|---|---|---|---|---|---|
| **1. ChatGPT plan** (headline) | Use Bob without an API key | New sign-in file, `server/llm.ts`, `server/index.ts`, `electron/menu.mjs`, `main.mjs` | L | **High**: preview service, sign-in tokens, never tried with Bob | 7 for plans in general |
| **2. First-run choice** | A new user picks ChatGPT, API key or This Mac on the island, not in a hidden file | `web/presence.ts`, `web/main.ts`, `index.html` | M | Low | 2 people got stuck on keys |
| **3. Claude Code can talk through Bob** (suggested) | Over MCP, Claude can speak a line through Bob, or ask you a question on the island and get your answer | New small MCP file, `server/index.ts`, `scripts/cli.ts`, `web/` | M | Medium: a new way in from outside, so no Mac control | Nobody asked for exactly this. 2.0's answer for Claude plan users |
| **4. Open Bob at login** | He's back after a restart. Off by default | `electron/menu.mjs`, `main.mjs` | S | Medium: macOS may refuse it for apps that aren't notarized | 1 ([#40](https://github.com/Souravdey777/notchling/issues/40)) |
| **5. Other AI services** | Set a web address, key and model in `~/.bob/.env`. Not OpenCode Go: its [docs](https://opencode.ai/docs/go/) ask for coding-agent traffic only | `server/llm.ts`, docs | S | Low, but no real service tried yet | 2 for OpenCode Go |
| **6. Change the shortcuts** | Pick other talk and mute keys from a short list in the menu | `electron/main.mjs`, `menu.mjs` | M | Low | 1 ([#39](https://github.com/Souravdey777/notchling/issues/39)) |

### Must fix

- **Leftovers from the safety report [#45](https://github.com/Souravdey777/notchling/issues/45).** 0.0.5 fixed its three main gaps. These smaller ones are still in the code:
  - A held key can stay down for up to 5 minutes after you stop Bob.
  - Two quick dictations can leave the first one on your clipboard.
  - "Hide desktop icons" restarts Finder, and "eject all" runs, without asking.
  - An app name with a backslash isn't handled safely when Bob quits an app.
- **The README is wrong about models.** It says Bob's hands start on the cheap model. The code starts on the strong one (`server/hands.ts`, `model = STRONG`), which costs more. Fix the text now. Don't change the model just before a launch.

### Safety rules for the new brain

- ChatGPT only replaces the model. Every action still goes through `gate()` and `server/risk.ts`, with Allow / Cancel, the terminal check and the "did he really do it?" check from 0.0.5.
- Bob gets no new powers. OpenAI's own shell or computer tools are not used.
- Sign-in happens in your browser. Bob never sees your password. Tokens stay on the Mac, readable only by you, never in the log, with a Sign out item.
- The menu and docs say plainly that screenshots go to OpenAI when this brain is on.
- If the safety check can't get an answer from the model, Bob asks you.

For item 3: Claude Code gets only "say" and "ask". Questions are labelled as coming from Claude Code, and an answer to one never counts as an Allow for something Bob is doing.

## Not in 2.0

| | Why not |
|---|---|
| **Windows and Linux** ([#53](https://github.com/Souravdey777/notchling/pull/53), [#54](https://github.com/Souravdey777/notchling/pull/54)) | The most requested thing, and the best candidate for the release after this. But #53 is about 4,500 lines, conflicts in 10 files, and a tester says it opens programs without asking. Not safe in two days. |
| **Claude plan** ([#46](https://github.com/Souravdey777/notchling/issues/46), [#27](https://github.com/Souravdey777/notchling/pull/27)) | [Anthropic's rules](https://code.claude.com/docs/en/legal-and-compliance) don't let other apps send requests through a person's Pro or Max plan on their behalf. The same page does allow products to run Claude Code if it's unmodified, each person signs in themself, and you accept the commercial terms. So it may be possible, but get a yes from Anthropic first. |
| **Starting while you're still talking** | The strongest "wow", and you told a commenter it's next. But it means acting on half a sentence, which needs its own safety design. |
| **Automatic updates** ([#47](https://github.com/Souravdey777/notchling/pull/47)) | Your own PR. Conflicts in 7 files, and it replaces the app itself, so a bug could break every install. Nobody has asked for it. |
| **Intel Macs** | 2 people asked. The build is Apple silicon only, and there's no Intel Mac test yet. `fix/ci-intel-mac` has started on that. |
| **Azure** ([#55](https://github.com/Souravdey777/notchling/pull/55)) | 1 person, conflicts in 6 files. Its code for OpenAI's newer API is a useful start for item 1, with credit to the author. |
| **Phone app, Android, "always allow", new voices, Vorssaint, Droppy** | 1 or 2 people each. "Always allow" would undo what 0.0.5 was for. |

## Planned for 2.1: meeting notes

Agreed on 29 December 2026. Not in 2.0, and not in the launch film.

**Test first:** can Bob clearly hear both sides of a real call for 30 minutes without slowing the Mac down? Today he hears only the microphone, and stops after 60 seconds. If this fails, stop here.

**First version:**

- [ ] The meeting tile shows "Take notes". Nothing records until you click it.
- [ ] A red dot stays in the notch the whole time, and one click stops it. A reminder says to ask the others first.
- [ ] Bob writes a short summary, the decisions and the to-dos, and puts them in Apple Notes or Notion.
- [ ] Audio is turned into text on this Mac, then deleted, also after a crash or a stop. Only the text goes to the AI you picked, or nowhere with a model on this Mac.

**Left out at first:** speaker names, live captions, joining calls by itself.

**Demand:** nobody has asked for it on GitHub yet. Mention it as "coming next" at launch and see who wants it.

## To-do

**You** marks the steps only you can do. The rest are mine. Ticked means finished. "Built" means the code is written and passes tests against a pretend OpenAI, but hasn't worked with the real one.

### 1. Prove ChatGPT sign-in (before Mon 12:00)
- [x] **You:** approve the scope
- [x] Write the bare sign-in: open the browser, catch the reply, check it, save the tokens privately
- [x] Make it work with real ChatGPT. Worked on the fourth try, on a Plus account, once Bob asked for approval again
- [x] **You:** say whether you have ChatGPT Plus (yes)
- [x] Ask for your approval again after an "access denied", as OpenAI's docs say
- [x] Send one request and get an answer
- [x] **You:** sign in with your Plus account
- [x] **You:** in the app, try a chat and a dictation
- [ ] **You:** one hands task with ChatGPT where he takes several steps and asks before sending. The log of the first test shows only a web search
- [ ] **You:** go or no-go. On a no-go, take ChatGPT out of the menu, the first-run choice and the README

### 2. Finish the ChatGPT brain
- [x] Connect it to `complete()`, so chat, dictation, hands and the safety checks all use it
- [x] Refresh the sign-in when it expires
- [x] Add Sign out
- [x] Menu: "Continue with ChatGPT", "Using your plan", usage link, sign out, and a note that screenshots go to OpenAI
- [x] One clear sentence each for: plan limit reached, no internet, sign-in expired (tested offline)
- [x] Offline tests, including that a failed safety check still asks you

### 3. Safety fixes (never dropped)
- [x] Release held keys as soon as Bob is stopped
- [x] Stop two quick dictations overwriting each other or the clipboard
- [x] Ask before hiding desktop icons or ejecting disks
- [x] Handle backslashes in app names when quitting an app
- [x] Correct the README on which model hands start with
- [x] A test for each code fix

### 4. Other features, in this order
- [x] First-run choice: ChatGPT, API key or local model (its ChatGPT button depends on the sign-in above)
- [x] Claude Code: "say" tool
- [x] Claude Code: "ask" tool, with the answer sent back
- [x] Claude Code: one command to set it up, and docs
- [x] Dictation fits the place: email, message, notes, prompt, GitHub comment or a one-line field, in websites too
- [ ] **You:** try that dictation by voice in Mail or Gmail, a chat, Notes and ChatGPT
- [x] Open at login, off by default, with a clear message if macOS refuses (needs a try in the installed app)
- [x] Other AI services: address, key and model in `.env`, and docs (not tried with a real service)
- [x] Shortcuts: change talk and mute from the menu. No warning when a key is taken: macOS doesn't tell apps
- [x] Dictation: hold fn again while the last one is being written, and both are typed, in order (needs a try by voice)

### Found while testing (27 December)
- [x] Dictation lost 15 s each time, and tasks with several steps gave up: the helper's reply carried the app's id in place of its own. 0.0.5 has the same code
- [x] Making his voice froze everything else
- [x] Two dictations in a row had no space between them
- [x] Correct answers were doubted on a local model
- [x] Hands-free: he didn't hear "yes", "no" or "stop" while busy (needs a try by voice)
- [x] A finished task could end without a visible answer
- [x] A message sent after Allow, on Claude
- [ ] **You:** the same with Cancel, on Claude: nothing is sent
- [ ] **You:** Cancel and Allow again on ChatGPT, once the plan's limit resets

### 5. Test the real app (Mon 10:00, after the freeze)
- [ ] All tests and the type check pass
- [ ] Build and install the app
- [ ] **You:** run the test checklist below with me, about 30 minutes
- [ ] Fix what we find and test again

### 6. Release (Monday)
- [ ] **You:** record the demo in one take
- [ ] Set the version to 2.0.0 everywhere, and write the changelog
- [ ] Draft the release notes and posts
- [ ] **You:** OK to merge
- [ ] Build the DMG, install it and repeat the short checks
- [ ] **You:** OK to publish
- [ ] Publish the GitHub release and check the download
- [ ] Update the site, then Homebrew
- [ ] Check that 0.0.5 offers the update
- [ ] **You:** approve the drafts, then post

## Timeline (IST)

I can write the code in a few hours of session time (a guess). Your sign-in, testing on the Mac and the video set the pace.

| When | What | Needs you? |
|---|---|---|
| **Sun 27, rest of the day** | Finish the features that are left | No |
| **Mon 10:00: freeze** | Only bug fixes after this. Install the real app and run the checklist below | Yes, about 30 minutes |
| **Mon 12:00: go / no-go** | ChatGPT must pass: sign in, chat, dictation, and one hands task with a screenshot and an Allow. If not, ship the rest as 0.0.6 | Yes, with a Plus or Pro account |
| **Mon 12:30** | Record the demo on the installed app | Yes |
| **Mon 14:00** | Merge, set the version, changelog, build the DMG, install it, repeat the short checks | Yes: OK to merge |
| **Mon 15:30** | Publish the GitHub release, then the site, then Homebrew. Check that 0.0.5 offers the update | Yes: OK to publish |
| **Mon 17:00** | YouTube with the finished thumbnail, then LinkedIn, X and Peerlist | Yes: OK to post |

**If time runs short, drop in this order:** 3 (Claude Code), then 2 (first-run choice; the menu item stays). Never drop the fixes or the real-Mac test.

**If ChatGPT sign-in can't work at all:** ship the rest as 0.0.6 and keep the 2.0 name and thumbnail for later.

### Test checklist (installed app, real Mac)

1. New user: sign in, say no to the permission, sign in again, sign out, restart Bob.
2. With ChatGPT: a chat, a dictation into Notes, a task across two apps.
3. Must ask first: sending a message, Return in Terminal, opening a script from Downloads.
4. Plan limit reached, no internet, and expired sign-in each give one clear sentence.
5. Claude, Gemini and a local model still work.
6. From Claude Code: Bob says a line, and a question's answer gets back to the session.
7. 0.0.5 shows the 2.0.0 update, and its download opens.

### The video

Use a real screen recording. One commenter asked for it, and you said a real demo was coming. One continuous take: click "Continue with ChatGPT", ask for something, Bob does it, he asks before sending, done.

## Version: use 2.0.0

The thumbnail says 2.0, so a "0.0.6" download would confuse people. The jump from 0.0.5 is unusual but safe:

- **Update notice:** 0.0.3 and later compare the numbers correctly, so they'll offer 2.0.0. They check at launch and every 24 hours. 0.0.1 and 0.0.2 have no update notice.
- **Homebrew:** needs only the new version and checksum.
- **Site:** the version is typed by hand in `site/index.html` (5 places), the docs and the changelog page.
- **No way back:** after 2.0.0, Bob ignores anything lower. The next release is 2.0.1 or 2.1.0.

**Release order matters.** For 0.0.4 the site changed before the release was out and had to be reverted (#41 to #43). So: release first, check the download, then the site, then Homebrew.

**In-app news:** `site/news.json` holds one item, and Peerlist has it until Monday 05:30 IST. By Monday's launch that's over, so 2.0 can take its place.

**Notarization:** not set up. There's no Developer ID certificate or Apple notary login on this Mac, so people still have to right-click and choose Open. It needs a $99 a year Apple account, which only you can buy. Worth doing, but don't hold the launch for it.

## What people asked for

Read on 25 December: all issues, comments and PRs in both repos, and all 141 comments on the launch video (your own replies included). Counts are different people, not likes.

| Theme | People | Where |
|---|---|---|
| **Windows** | 8 asked, 2 more built or planned their own, 2 are contributing | Asked: [1](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=Ugz77Fp-OlQPg6QFrlV4AaABAg) [2](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=Ugz9XV2duICcZrQ8Nih4AaABAg) [3](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgwdaWANGsm_3POt5R54AaABAg) [4](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=Ugyuz8PewsAPo1QlsdN4AaABAg) [5](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgydQVRsnFUsRGFWbRp4AaABAg) [6](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgyY_2fVr4yBLpyo2iR4AaABAg) [7](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgybFs46Dl8mlRUkWU94AaABAg) [8](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgztrXb8fdAHlTwmrvZ4AaABAg). [Own version, 53 likes](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgyZqxoeBqxZAG3l7254AaABAg). PRs [#53](https://github.com/Souravdey777/notchling/pull/53), [#66](https://github.com/Souravdey777/notchling/pull/66) |
| **Use a plan I already pay for** | 7 | Claude: [#46](https://github.com/Souravdey777/notchling/issues/46), [video](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgyhsCzcPSmKrG5yG2h4AaABAg). ChatGPT: [video](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgwqF_FZH2O0u-Tks1V4AaABAg). OpenCode Go: [video, 11 likes](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgyKZX7rWWAVOR3fKAR4AaABAg), [video](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=Ugw0MCMTWoFJf9TA4ex4AaABAg). Built for several plans: [#27](https://github.com/Souravdey777/notchling/pull/27), [#31](https://github.com/Souravdey777/notchling/pull/31) |
| **Too slow** | 4, one about starting while you talk | [1](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgzomSDYPEkgpIq3vYN4AaABAg) [2](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgwmQzmGd5LCLW4H1Wl4AaABAg) [3](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgzD2udUD9cFrAxBkDV4AaABAg) [4](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgwKrXYoKs9uagCsFMN4AaABAg) |
| **Is it safe to install?** | 4: 1 blocked by the macOS warning, 2 thought there was no code, 1 waiting for Apple | [1](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgwnoLN7D7PU62TVYK14AaABAg) [2](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgxmD9HmTREDOBPHy8B4AaABAg) [3](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=Ugxd1mpCJWW0QB8anBt4AaABAg) [4](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgxGZYlemFE0_EEj0rx4AaABAg) |
| **Intel Mac** | 2 | [1](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=Ugw2uJaWbEDGrJ2QFXl4AaABAg) [2](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgxnSqsP2RDRdTxNhFV4AaABAg) (in the replies) |
| **Better voice** | 2 | [thread](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=Ugwfe0b7HmIpGwEDuLR4AaABAg) |
| **Work with Vorssaint** | 2 | [1](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgwdMU6Rl0KYKGhkBAR4AaABAg) [2](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=Ugznbi2Qt3vuEin-_bJ4AaABAg) (in the replies) |
| **Android** | 2 | [1](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=Ugy1GaDiKyNXQbPnq794AaABAg) [2](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgynQQD5Mud_zHABEKh4AaABAg) |
| **One person each** | 1 | Login [#40](https://github.com/Souravdey777/notchling/issues/40), shortcuts [#39](https://github.com/Souravdey777/notchling/issues/39), phone [#29](https://github.com/Souravdey777/notchling/issues/29), Azure [#55](https://github.com/Souravdey777/notchling/pull/55), widgets [#30](https://github.com/Souravdey777/notchling/pull/30) (closed), [real demo](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgyjJ4e8EZiEDmA6vMR4AaABAg), [live voice models](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgyAIvwOM3SoKU59mtl4AaABAg), [always allow](https://www.youtube.com/watch?v=oM0G0vwWG2k&lc=UgwUqXnsaXPWIdGc-DZ4AaABAg) |

**My ideas, not requests:** the first-run choice as a screen on the island (people reported the key problem, not this fix), and opening up item 5 to any compatible service.

**Where the evidence is thin**

- Windows has more requests than plans do. The headline is the best thing that can ship safely by Monday, not the top request.
- Only one commenter asked for ChatGPT by name. The seven wanted ChatGPT, Claude, OpenCode Go or several. Claude plan users still need a key or a local model.
- Most comments are about the video, from people who may never have installed Bob. Only a handful of reports come from real use.
- I didn't read comments on LinkedIn, X, Instagram, Peerlist or Reddit. Discussions are off in both repos.
- OpenAI's overview and preview pages don't say which ChatGPT plans qualify or how high the limits are.

## Open PRs

Eight are open. I checked each for merge conflicts with `main`, but did not run their code. None shows a finished automatic check.

| PR | State | For 2.0? |
|---|---|---|
| [#23](https://github.com/Souravdey777/notchling/pull/23) Node 24 | No conflicts. Your two review requests are still open | Optional, helps contributors only |
| [#65](https://github.com/Souravdey777/notchling/pull/65) tests on Windows | No conflicts, changes tests only | Optional |
| [#66](https://github.com/Souravdey777/notchling/pull/66) Windows safety rules | No conflicts, but touches the risk check | After 2.0, with #53 |
| [#27](https://github.com/Souravdey777/notchling/pull/27) plans through command-line tools | 2 conflicts. Codex and Gemini never confirmed working | No, see Claude plan |
| [#55](https://github.com/Souravdey777/notchling/pull/55) Azure | 6 conflicts | Reuse part, with credit |
| [#47](https://github.com/Souravdey777/notchling/pull/47) updates | 7 conflicts | No |
| [#53](https://github.com/Souravdey777/notchling/pull/53) Windows, [#54](https://github.com/Souravdey777/notchling/pull/54) Linux | 10 conflicts each | No |

The cheap merges help contributors, but none gives users something new. `main` itself is healthy: 169 tests pass, 1 is skipped, and the type check is clean.

## Building notes for item 1

- `complete()` in `server/llm.ts` already serves chat, dictation, the risk check, the claims check and hands for every brain except Claude. ChatGPT plugs in there, so those callers need little or no change.
- OpenAI's rules for this route: use the Responses API with `store: false` and `stream: true`, leave out `max_output_tokens`, put the system text in `instructions`, and group function tools in namespaces. The #55 code needs changes for all of these.
- Sign-in: system browser, PKCE, a callback on `127.0.0.1`, no secret and no partner key. Check `state`, `nonce` and the ID token's signature, and confirm the plan permission was granted.
- Use OpenAI's required "Continue with ChatGPT" button and a link to manage usage.
- Tests: sign-in checks, token refresh, tool calls, plan-limit errors, and that a failed risk check still asks.
