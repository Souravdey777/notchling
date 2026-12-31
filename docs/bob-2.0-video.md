# Bob 2.0 film: features, script, storyboard and build loop

Updated 30 December 2026. **Status: the second animated draft is waiting for approval. It still needs your Bob clip in shot 01.**

22 shots, 94 seconds, 1920 x 1080, one continuous take, cut to fast music. The stills are in `videos/bob-2.0/` (kept out of git, like the first film).

## 1. Everything that changed, 0.0.1 to 2.0

"Shot" says where the film shows it. A dash means it has no shot of its own. Most of those are on the board in shot 21.

### Work

| Feature | Release | Shot |
|---|---|---|
| Claude Code sessions as tiles in the notch | 0.0.1 | 02 |
| Codex, Cursor, OpenCode and Copilot CLI too | 0.0.3 | 02 |
| "PR ready" tile, which clears itself after the merge | 0.0.3 | 02 |
| Claude Code can say a line or ask you a question through Bob | 2.0 | 03 |
| Hold fn to dictate anywhere, with "um" and "hmm" left out | 0.0.1 | 04 |
| Dictation makes real notes with lists, in Apple Notes, Notion, Obsidian, Bear, Craft, Pages and Word | 0.0.5 | 04, 05, 06 |
| Dictation fits the place: email, chat, notes, prompt, GitHub comment, one-line box, in websites too | 2.0 | 07, 08 |
| Two dictations in a row both land, with a space between them | 2.0 | - |
| Meeting tile, and a clock in the notch when one is close | 0.0.3 | 10 |
| Camera check about 2 minutes before a meeting | 0.0.3 | - (needs a real face on camera) |
| Copy the text on screen | 0.0.3 | 09 |
| Read a QR code, free a port | 0.0.3 | - |
| Keeps the Mac awake while an agent works | 0.0.3 | - |

### Unwind

| Feature | Release | Shot |
|---|---|---|
| The song playing gets its own tile and a place in the notch | 0.0.3 | 12 |
| "Play", "pause" and "next song" by voice | 0.0.3 | 12 |
| Instant commands with no AI: dark mode, lock, empty the trash, eject | 0.0.3 | 11, 19 |
| Mute the mic everywhere with a shortcut | 0.0.3 | - |

### Doing things for you

| Feature | Release | Shot |
|---|---|---|
| Uses your Mac while you watch | 0.0.1 | 13, 14 |
| **Faster:** a short task takes about half the time | 2.0 | 14 |
| Hears you while he works, while he talks, and over music | 2.0 | 13, 15 |
| You can answer his question by saying "yes" | 2.0 | 15 |
| Always tells you how a task ended | 2.0 | 16 |
| Opens any app by whatever name you call it | 0.0.3 | - |

### Trust

| Feature | Release | Shot |
|---|---|---|
| Asks before anything that matters | 0.0.1 | 15 |
| Asks before touching a window that isn't in front, and never reads password fields | 0.0.2 | - |
| Keypad Enter gets the same check as Return | 0.0.4 | 15 (part of asking first) |
| Asks before anything runs in a terminal, and before risky files | 0.0.5 | 15 (part of asking first) |
| Says only what he really did | 0.0.5 | 16 |
| Lets go of held keys the moment you stop him, and asks before ejecting disks or restarting Finder | 2.0 | - |

### Getting started

| Feature | Release | Shot |
|---|---|---|
| **Use the ChatGPT plan you already have, no API key** | 2.0 | 01, 17 |
| Choose ChatGPT, an API key or this Mac on the notch | 2.0 | 17, 18 |
| Smaller download (209 MB, was 347 MB) and Homebrew | 0.0.2 | - |
| API keys work without a restart | 0.0.4 | - |
| Bob tells you about new versions | 0.0.3 | - |
| Open at login, your own shortcuts, other AI services | 2.0 | - |

## 2. The story

One day with Bob, and one question to answer by dinner.

In the morning Maya asks, "Where are we eating tonight?" There's work first, so Bob helps you through it. Then you say "Dark mode", and the picture turns from white to evening. Music comes on, you ask Bob to answer Maya, and he does. You lock the Mac, and the last light left on is Bob's.

Three things tie it together:

- **Maya's question** opens the day in shot 02, six seconds in, and is answered in shot 16.
- **The light** goes from morning, to afternoon, to evening, to Bob's spotlight.
- **The music** drives from the first second. It goes quiet with "Dark mode", comes back in full when the song starts, and cuts out for one beat when you lock the Mac.

## 3. The script

**Part 1 · He’s Bob**

- *Bob 2.0 is here.* **Bob:** "Hey, I’m Bob! I live in your notch, and I run on your ChatGPT plan."

**Part 2 · Work**

- *Maya asks. Work first.* **You:** "Ooh, dinner! Okay, work first." **Bob:** "Your agents are up here. One’s already done."
- *Claude Code asks.* **Bob:** "Hey, Claude Code has a question."

**Part 3 · Say it once**

- *Apple Notes.* **You:** "Um, notes for the demo. Fix the login, uh, test the checkout. Oh, and call Sam."
- *Notion.* (music only)
- *Obsidian, and the rest.* (music only)
- *Gmail.* **You:** "Hi Sam, the fix is ready. Can you test it when you get a minute? Thanks, Alex."
- *GitHub.* **You:** "Nice, this looks good. Just add a test for login dot ts."
- *Copy the text on screen.* **You:** "Copy the text on screen."
- *The meeting.* **Bob:** "Heads up! Design review in two minutes."

**Part 4 · Unwind**

- *Dark mode.* **You:** "Dark mode."
- *Play the music.* **You:** "Play the music."

**Part 5 · Dinner**

- *Now, dinner.* **You:** "Find the dinner place in my notes, and text the address to Maya."
- *He’s faster now.* **Bob:** "Yep, on it!"
- *Just say yes.* **Bob:** "Found it! Okay to send it to Maya?" **You:** "Yes!"
- *Maya has her answer.* **Bob:** "Done! Maya’s got the address."

**Part 6 · Bring your plan**

- *Your ChatGPT plan.* **Bob:** "You already pay for ChatGPT, right? I can just use that."
- *Or bring your own.* (music only)
- *Lock my Mac.* **You:** "Lock my Mac."

**Part 7 · Thank you**

- *You helped me grow.* **Bob:** "You helped me grow. Thank you. Really."
- *Everything at once.* (music only)
- *End card.* **Bob:** "Okay, go! Enjoy your dinner."

## 4. Storyboard

| # | Seconds | Shot | What you see | How it leads on | From |
|---|---|---|---|---|---|
| 1 | 0 to 5.5 | **Bob 2.0 is here** | The first frame is your thumbnail. The four badges float, dip and shoot up. Bob starts moving from that same spot and says who he is, where he lives and what’s new. | The picture drops away and the notch stays: it’s the notch on the desktop. | 2.0 |
| 2 | 5.5 to 11.1 | **Maya asks. Work first** | Maya’s question slides in, and it stays open until dinner. Then a tile drops for each coding agent: Claude Code, Codex, and a PR that’s ready. | The tiles fold into a question. | 0.0.1, 0.0.3 |
| 3 | 11.1 to 14.8 | **Claude Code asks** | A question from Claude Code drops in. One click on Postgres, and it carries on. | The terminal drops away, and Notes is behind it. | 2.0 |
| 4 | 14.8 to 20.3 | **Apple Notes** | You hold fn and talk. The “um” and “hmm” fade out, and a list is left. | On the bar, the page becomes Notion. | 0.0.1, 0.0.5 |
| 5 | 20.3 to 22.2 | **Notion** | The same note, as a Notion page with real bullets. | On the bar, the page becomes Obsidian. | 0.0.5, 2.0 |
| 6 | 22.2 to 24 | **Obsidian, and the rest** | The same note in Obsidian. The caption names the others: Bear, Craft and Word. | The page becomes an email. | 0.0.5, 2.0 |
| 7 | 24 to 29.5 | **Gmail** | In Gmail, he lays it out as an email: greeting, message, sign-off. | The page becomes a GitHub comment. | 0.0.1, 2.0 |
| 8 | 29.5 to 35.1 | **GitHub** | On GitHub, the file name gets its code marks. | The browser drops away. | 2.0 |
| 9 | 35.1 to 38.8 | **Copy the text on screen** | One sentence, and the words in the picture are on your clipboard. | A clock appears in the notch. | 0.0.3 |
| 10 | 38.8 to 42.5 | **The meeting** | The meeting is in the notch, two minutes early. One click joins it. | The light on the desk fades. | 0.0.3 |
| 11 | 42.5 to 44.3 | **Dark mode** | The whole picture goes from white to evening, as the music goes quiet. | It stays dark until the end card. | 0.0.3 |
| 12 | 44.3 to 48 | **Play the music** | You say it in the quiet part. The song lands in the notch exactly on the drop, and Bob bops. | The beat carries on under your voice. | 0.0.3 |
| 13 | 48 to 51.7 | **Now, dinner** | Your words land as you say them, over the music. | The camera pulls back as Notes opens. | 0.0.1, 2.0 |
| 14 | 51.7 to 55.4 | **He’s faster now** | Notes, address, Messages, typed: one step on each beat. | The camera glides up to the question. | 2.0 |
| 15 | 55.4 to 60.9 | **Just say yes** | He never sends without asking. You answer out loud, and Allow lights up. | The blue of Allow becomes the sent bubble. | 0.0.1, 0.0.5, 2.0 |
| 16 | 60.9 to 64.6 | **Maya has her answer** | The address lands, and Maya writes back. | The windows close, and Bob’s own card opens. | 0.0.5, 2.0 |
| 17 | 64.6 to 70.2 | **Your ChatGPT plan** | The cursor clicks “Continue with ChatGPT”. No API key: he runs on the Plus or Pro plan you already pay for. | The other choices fly out of the card. | 2.0 |
| 18 | 70.2 to 72 | **Or bring your own** | Claude, Gemini, Ollama and LM Studio pop in, one on each beat. | The names fly back into the notch. | 0.0.1, 2.0 |
| 19 | 72 to 73.9 | **Lock my Mac** | The screen locks, and the music cuts out for one beat. | The light that’s left is Bob’s spotlight. | 0.0.3 |
| 20 | 73.9 to 77.6 | **You helped me grow** | Bob waves on the stage where the first film ended. | The light grows to white on the last drop. | All |
| 21 | 77.6 to 88.6 | **Everything at once** | One board with everything he does: 26 tiles, the big ones made from Bob's real cards. It opens outwards from Bob, on the beat. Eleven tiles then act out their feature (16 s counts down to 9, the cursor picks ChatGPT and Postgres, “Yes.” presses Allow) and the other fifteen hold still. | The tiles leave, and the one in the middle grows into the end card. | All |
| 22 | 88.6 to 94.2 | **End card** | Button, address and "Works with your ChatGPT plan. Free and open source.", one on each beat. Then it holds. | The music ends with the card. | 2.0 |

### The board (shot 21)

`videos/bob-2.0/bento.mjs` holds the tiles. The same board is saved as a picture for posts: `videos/bob-2.0/bob-2.0-bento.png`, 3840 x 2160.

- It covers everything since 0.0.1, not only what's new in 2.0, so it never says "new".
- "9 s, it was 16 s" is a short task on Claude, and the tile says so.
- Left out: the smaller download and Homebrew, API keys without a restart, keypad Enter, and asking before disks are ejected or Finder restarts.

## 5. Music and voices

**Last time:** two Mixkit tracks, "Future Heartbreak City" (124 BPM) and "Digital Clouds" (129 BPM, slowed to 124). The music was already quick, but the shots were long, so the film felt slower than the song.

**This time:** "Beating Break" by Alejandro Magaña (Mixkit), chosen on 29 December. It runs at 130 BPM and starts at full energy. Shots last 1 to 3 bars, and each one changes on the first beat of a bar. The track's quiet part falls on "Dark mode", and its drop falls exactly where the song starts in shot 12. The thank-you plays over the track's own calm part, the board brings the big drop back, and the end card uses the track's real ending. Only the part of the music that competes with speech dips under a voice, so the drums keep going. `videos/bob-2.0/sound.py` holds the timing and the mix.

Mixkit's licence allows YouTube, social posts and online ads for free, with no TV or radio.

**Voices stay the same:** Bob's voice and the "You" voice from the first film. All 20 lines are spoken by Chatterbox on this Mac, copying those two voices, so they pause and react like people. `videos/bob-2.0/voice.py` holds the lines. Maya only writes messages, so nobody speaks for Maya.

### What the YouTube review changed

The hook and title tools only score wording. Their own notes say a low score is a reason to look again, not proof.

- **Opening.** "I'm back! And I'm faster now." scored 31 out of 100 and tells a new viewer nothing. The new line says who he is, where he lives and what's new. It scores 44; the missing half is an open question, and Maya asks it right after.
- **Set-up moved.** Choosing a brain took seconds 4 to 11, before Bob had done anything. It now comes after Maya's answer.
- **Shorter Gmail line,** so dictation doesn't drag. The meeting gets that time.
- **The ending of the story is said out loud:** "Done! Maya has the address."
- **Title and thumbnail.** The thumbnail already says "Bob 2.0 is here", so the title should say something else. Best options: "Bob 2.0 runs your Mac on your ChatGPT plan", "The Mac notch finally does something (Bob 2.0)".

## 6. Compared with 0.0.1

| | 0.0.1 | Now | What the film can say |
|---|---|---|---|
| Open TextEdit and type two words, on Claude | 20.6, 21.1 and 66.1 s | 9.3 and 9.9 s | "He's faster now" |
| "Um", "uh", "hmm" removed | 12 of 12 | 12 of 12 | Show it, but never call it new |
| Dictated text | One plain sentence | A list in notes apps, an email in Gmail, code marks on GitHub | This is the new part |
| Dictation clean-up time | About 0.6 to 1.0 s | About 0.6 to 1.1 s | Nothing: it isn't faster |

The typed text in shots 04 to 08 is Bob's real output for those spoken words.

## 7. The build loop

Work through the steps in order. Inside a step, repeat: **build, check, look, fix**. Move on only when every check passes. After three tries at the same problem, stop and ask.

| Step | Build | Done when | Approval |
|---|---|---|---|
| 0. Storyboard | The 22 stills | You say go | **You** |
| 1. Sound first | New voice lines, music, rough timing over the stills | It plays end to end, no two voices overlap, and it still fits its length | **You** |
| 2. Real screens | Capture every state of the island, word by word where you speak | Every card comes from Bob's own page, with today's wording | |
| 3. Shots 02 to 10 | Set-up, work and dictation | The checks below pass | |
| 4. Shots 11 to 19 | Evening and dinner | The checks below pass | |
| 5. Shots 01 and 20 to 22 | Opening and ending | The checks below pass | |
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

- **ChatGPT go or no-go.** On a no-go, shot 01 loses the end of its line ("I run on your ChatGPT plan"), shot 17 loses its ChatGPT row, line and caption, and the board in 21 loses its ChatGPT tile, shot 22 loses its ChatGPT line, and the 2.0 name in 01, 21 and 22 is decided again.
- **Faster, on ChatGPT.** The times above are on Claude. Time the same task on ChatGPT before a film that shows ChatGPT says "faster".
- **Shot 13, hearing you over music,** and **shot 15, the spoken yes,** need a try by voice on the installed app first.
- **Shot 01 needs a moving Bob.** You are making this clip in Higgsfield or Gemini from `videos/bob-2.0/bob-start-frame.png`, with the prompt beside it. Save it as `videos/bob-2.0/film/assets/opening.mp4` and run `node videos/bob-2.0/film.mjs`: it takes over from the still when the badges have gone.
