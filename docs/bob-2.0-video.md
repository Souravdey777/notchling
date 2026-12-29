# Bob 2.0 film: features, script, storyboard and build loop

Updated 29 December 2026. **Status: script and storyboard waiting for approval. Nothing is animated yet.**

21 shots, 76 seconds, 1920 x 1080, one continuous take, cut to fast music. The stills are in `videos/bob-2.0/` (kept out of git, like the first film).

## 1. Everything that changed, 0.0.1 to 2.0

"Shot" says where the film shows it. A dash means it's left out.

### Work

| Feature | Release | Shot |
|---|---|---|
| Claude Code sessions as tiles in the notch | 0.0.1 | 04 |
| Codex, Cursor, OpenCode and Copilot CLI too | 0.0.3 | 04 |
| "PR ready" tile, which clears itself after the merge | 0.0.3 | 04 |
| Claude Code can say a line or ask you a question through Bob | 2.0 | 05 |
| Hold fn to dictate anywhere, with "um" and "hmm" left out | 0.0.1 | 06 |
| Dictation makes real notes with lists, in Apple Notes, Notion, Obsidian, Bear, Craft, Pages and Word | 0.0.5 | 06, 07, 08 |
| Dictation fits the place: email, chat, notes, prompt, GitHub comment, one-line box, in websites too | 2.0 | 09, 10 |
| Two dictations in a row both land, with a space between them | 2.0 | - |
| Meeting tile, and a clock in the notch when one is close | 0.0.3 | 12 |
| Camera check about 2 minutes before a meeting | 0.0.3 | - (needs a real face on camera) |
| Copy the text on screen | 0.0.3 | 11 |
| Read a QR code, free a port | 0.0.3 | - |
| Keeps the Mac awake while an agent works | 0.0.3 | - |

### Unwind

| Feature | Release | Shot |
|---|---|---|
| The song playing gets its own tile and a place in the notch | 0.0.3 | 14 |
| "Play", "pause" and "next song" by voice | 0.0.3 | 14 |
| Instant commands with no AI: dark mode, lock, empty the trash, eject | 0.0.3 | 13, 19 |
| Mute the mic everywhere with a shortcut | 0.0.3 | - |

### Doing things for you

| Feature | Release | Shot |
|---|---|---|
| Uses your Mac while you watch | 0.0.1 | 15, 16 |
| **Faster:** a short task takes about half the time | 2.0 | 01, 16 |
| Hears you while he works, while he talks, and over music | 2.0 | 15, 17 |
| You can answer his question by saying "yes" | 2.0 | 17 |
| Always tells you how a task ended | 2.0 | 18 |
| Opens any app by whatever name you call it | 0.0.3 | - |

### Trust

| Feature | Release | Shot |
|---|---|---|
| Asks before anything that matters | 0.0.1 | 17 |
| Asks before touching a window that isn't in front, and never reads password fields | 0.0.2 | - |
| Keypad Enter gets the same check as Return | 0.0.4 | 17 (part of asking first) |
| Asks before anything runs in a terminal, and before risky files | 0.0.5 | 17 (part of asking first) |
| Says only what he really did | 0.0.5 | 18 |
| Lets go of held keys the moment you stop him, and asks before ejecting disks or restarting Finder | 2.0 | - |

### Getting started

| Feature | Release | Shot |
|---|---|---|
| **Use the ChatGPT plan you already have, no API key** | 2.0 | 02 |
| Choose ChatGPT, an API key or this Mac on the notch | 2.0 | 02, 03 |
| Smaller download (209 MB, was 347 MB) and Homebrew | 0.0.2 | - |
| API keys work without a restart | 0.0.4 | - |
| Bob tells you about new versions | 0.0.3 | - |
| Open at login, your own shortcuts, other AI services | 2.0 | - |

## 2. The story

One day with Bob, and one question to answer by dinner.

In the morning Maya asks, "Where are we eating tonight?" There's work first, so Bob helps you through it. Then you say "Dark mode", and the picture turns from white to evening. Music comes on, you ask Bob to answer Maya, and he does. You lock the Mac, and the last light left on is Bob's.

Three things tie it together:

- **Maya's question** opens the day in shot 04 and is answered in shot 18.
- **The light** goes from morning, to afternoon, to evening, to Bob's spotlight.
- **The music** drives from the first second. It drops at full power when you say "Play the music", and cuts out for one beat when you lock the Mac.

## 3. The script

**Part 1 · He’s back**

- *Bob 2.0 is here.* **Bob:** "I’m back! And I’m faster now."
- *Your ChatGPT plan.* **Bob:** "What should I think with?"
- *Or bring your own.* (music only)

**Part 2 · Work**

- *Maya asks. Work first.* **You:** "First, work." **Bob:** "Your agents are up here."
- *Claude Code asks.* **Bob:** "Claude Code has a question."

**Part 3 · Say it once**

- *Apple Notes.* **You:** "Um, notes for the demo, uh, fix the login, hmm, test the checkout, and, um, call Sam."
- *Notion.* (music only)
- *Obsidian, and the rest.* (music only)
- *Gmail.* **You:** "Um, hi Sam, the login fix is ready. Can you test the checkout today? Thanks, Alex."
- *GitHub.* **You:** "Looks good, just add a test for login dot ts."
- *Copy the text on screen.* **You:** "Copy the text on screen."
- *The meeting.* **Bob:** "Design review in two."

**Part 4 · Unwind**

- *Dark mode.* **You:** "Dark mode."
- *Play the music.* **You:** "Play the music."

**Part 5 · Dinner**

- *Now, dinner.* **You:** "Find the dinner place in my notes, and text the address to Maya."
- *He’s faster now.* **Bob:** "On it."
- *Just say yes.* **Bob:** "Okay to send it to Maya?" **You:** "Yes."
- *Maya has her answer.* **Bob:** "Done!"
- *Lock my Mac.* **You:** "Lock my Mac."

**Part 6 · Thank you**

- *You helped me grow.* **Bob:** "You helped me grow. Thank you!"
- *End card.* **Bob:** "Enjoy your dinner!"

## 4. Storyboard

| # | Seconds | Shot | What you see | How it leads on | From |
|---|---|---|---|---|---|
| 01 | 0 to 3.7 | **Bob 2.0 is here** | The first frame matches your thumbnail. Bob pulls himself up and looks at the notch. | The camera follows his eyes into the notch. | 2.0 |
| 02 | 3.7 to 9.3 | **Your ChatGPT plan** | The cursor clicks “Continue with ChatGPT”. No API key: he runs on the Plus or Pro plan you already pay for. | The card folds on the beat. | 2.0 |
| 03 | 9.3 to 11.2 | **Or bring your own** | Claude, Gemini, Ollama and LM Studio pop in, one on each beat. | The names fly up into the notch. | 0.0.1, 2.0 |
| 04 | 11.2 to 16.7 | **Maya asks. Work first** | Maya’s message slides in. Then a tile drops for each coding agent: Claude Code, Codex, and a PR that’s ready. | The tiles fold into a question. | 0.0.1, 0.0.3 |
| 05 | 16.7 to 20.5 | **Claude Code asks** | A question from Claude Code drops in. One click on Postgres, and it carries on. | The terminal drops away, and Notes is behind it. | 2.0 |
| 06 | 20.5 to 26 | **Apple Notes** | You hold fn and talk. The “um” and “hmm” fade out, and a list is left. | On the bar, the page becomes Notion. | 0.0.1, 0.0.5 |
| 07 | 26 to 27.9 | **Notion** | The same note, as a Notion page with real bullets. | On the bar, the page becomes Obsidian. | 0.0.5, 2.0 |
| 08 | 27.9 to 29.8 | **Obsidian, and the rest** | The same note in Obsidian. The caption names the others: Bear, Craft and Word. | The page becomes an email. | 0.0.5, 2.0 |
| 09 | 29.8 to 35.3 | **Gmail** | In Gmail, he lays it out as an email: greeting, message, sign-off. | The page becomes a GitHub comment. | 0.0.1, 2.0 |
| 10 | 35.3 to 39.1 | **GitHub** | On GitHub, the file name gets its code marks. | The browser drops away. | 2.0 |
| 11 | 39.1 to 40.9 | **Copy the text on screen** | One sentence, and the words in the picture are on your clipboard. | A clock appears in the notch. | 0.0.3 |
| 12 | 40.9 to 42.8 | **The meeting** | The meeting is in the notch, two minutes early. One click joins it. | The light on the desk fades. | 0.0.3 |
| 13 | 42.8 to 44.7 | **Dark mode** | The whole picture goes from white to evening, on the beat. | It stays dark until the end card. | 0.0.3 |
| 14 | 44.7 to 48.4 | **Play the music** | The song lands in the notch, and the film’s music drops at full power. Bob bops. | The beat carries on under your voice. | 0.0.3 |
| 15 | 48.4 to 52.1 | **Now, dinner** | Your words land as you say them, over the music. | The camera pulls back as Notes opens. | 0.0.1, 2.0 |
| 16 | 52.1 to 57.7 | **He’s faster now** | Notes, address, Messages, typed: one step on each beat. | The camera glides up to the question. | 2.0 |
| 17 | 57.7 to 63.3 | **Just say yes** | He never sends without asking. You answer out loud, and Allow lights up. | The blue of Allow becomes the sent bubble. | 0.0.1, 0.0.5, 2.0 |
| 18 | 63.3 to 65.1 | **Maya has her answer** | The address lands, and Maya writes back. | The windows close. | 0.0.5, 2.0 |
| 19 | 65.1 to 67 | **Lock my Mac** | The screen locks, and the music cuts out for one beat. | The light that’s left is Bob’s spotlight. | 0.0.3 |
| 20 | 67 to 70.7 | **You helped me grow** | Bob waves on the stage where the first film ended. | The light grows to white on the last drop. | All |
| 21 | 70.7 to 76.3 | **End card** | Icon, name, button and address, one on each beat. Then it holds. | The music ends with the card. | 2.0 |

## 5. Music and voices

**Last time:** two Mixkit tracks, "Future Heartbreak City" (124 BPM) and "Digital Clouds" (129 BPM, slowed to 124). The music was already quick, but the shots were long, so the film felt slower than the song.

**This time:** faster cuts on one driving track. Shots last 1 to 3 bars, and each one changes on the first beat of a bar. The times above assume 129 BPM and move to fit the final track.

| Track (Mixkit) | Length | Tags |
|---|---|---|
| Digital Clouds, already on disk | 0:30, would be looped | 129 BPM, used last time |
| Techno Fest Vibes | 1:41 | powerful, propulsive |
| Infected Vibes | 1:33 | propulsive, restless |
| Beating Break | 1:31 | breakbeat, motivational |
| House Fest | 2:14 | powerful, propulsive |
| Let's Move | 2:15 | driving, glamorous |

Mixkit's licence allows YouTube, social posts and online ads for free, with no TV or radio. The tempo of the last five isn't measured yet: that needs the files.

**Voices stay the same:** Bob's voice and the "You" voice from the first film. "On it." can be reused as recorded. The other lines are new, in the same two voices. Maya only writes messages, so nobody speaks for Maya.

## 6. Compared with 0.0.1

| | 0.0.1 | Now | What the film can say |
|---|---|---|---|
| Open TextEdit and type two words, on Claude | 20.6, 21.1 and 66.1 s | 9.3 and 9.9 s | "He's faster now" |
| "Um", "uh", "hmm" removed | 12 of 12 | 12 of 12 | Show it, but never call it new |
| Dictated text | One plain sentence | A list in notes apps, an email in Gmail, code marks on GitHub | This is the new part |
| Dictation clean-up time | About 0.6 to 1.0 s | About 0.6 to 1.1 s | Nothing: it isn't faster |

The typed text in shots 06 to 10 is Bob's real output for those spoken words.

## 7. The build loop

Work through the steps in order. Inside a step, repeat: **build, check, look, fix**. Move on only when every check passes. After three tries at the same problem, stop and ask.

| Step | Build | Done when | Approval |
|---|---|---|---|
| 0. Storyboard | The 21 stills | You say go | **You** |
| 1. Sound first | New voice lines, music, rough timing over the stills | It plays end to end, no two voices overlap, and it still fits about 76 s | **You** |
| 2. Real screens | Capture every state of the island, word by word where you speak | Every card comes from Bob's own page, with today's wording | |
| 3. Shots 02 to 12 | Set-up, work and dictation | The checks below pass | |
| 4. Shots 13 to 19 | Evening and dinner | The checks below pass | |
| 5. Shots 01, 20 and 21 | Opening and ending | The checks below pass | |
| 6. Whole film | Join it into one take and mix the sound | The checks pass on the full film, start to finish | **You**, on a draft |
| 7. Final | Full-quality video, plus a LinkedIn cut | It plays correctly from the file | **You**, before any upload |

### Checks on every pass

Measured:

- [ ] HyperFrames' own check has no errors
- [ ] No jump cuts: no sudden full-frame change between two frames
- [ ] Every camera move is smooth and takes at least 0.5 s
- [ ] Every click has a click sound, and the cursor is on the button when it lands
- [ ] No two voices overlap
- [ ] Every shot changes on the first beat of a bar

By eye, on one still per second of the changed shots:

- [ ] Your words appear as they are heard, and every step you ask for is shown
- [ ] No whooshes, and no sound without something on screen causing it
- [ ] Nothing is cut off or covered, and text is readable at phone size
- [ ] Nothing claims more than the app does

## 8. Before the final render

- **ChatGPT go or no-go.** On a no-go, shot 02 loses its ChatGPT row and caption, and the 2.0 name in 01 and 21 is decided again.
- **Faster, on ChatGPT.** The times above are on Claude. Time the same task on ChatGPT before a film that shows ChatGPT says "faster".
- **Shot 15, hearing you over music,** and **shot 17, the spoken yes,** need a try by voice on the installed app first.
- **Shot 01 needs a moving Bob.** The free way slides the thumbnail art up. A short generated clip looks better but costs Higgsfield credits.
- **Notion and Obsidian.** Bob sometimes leaves out the first line of a note there ("Notes for the demo"). Fix that before filming shots 07 and 08.
- **The song.** The tile in shot 14 must name the track the film really plays.
