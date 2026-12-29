# Bob 2.0 film: storyboard and build loop

Written 29 December 2026. **Status: storyboard waiting for approval. Nothing is animated yet.**

13 shots, 70 seconds, 1920 x 1080, one continuous take. It keeps the first film's desktop, camera, voices, music style and stage, and replaces its feature section. The stills are in `videos/bob-2.0/` (kept out of git, like the first film).

## Storyboard

| # | Seconds | Shot | What you see | Voices |
|---|---|---|---|---|
| 01 | 0 to 5 | **Bob 2.0 is here** | The first frame matches your thumbnail. Bob pulls himself up over the bottom edge, then looks up at the notch. | Bob: "I’m back! And I learned a few things." |
| 02 | 5 to 11 | **Pick what he thinks with** | The real setup card drops open. The cursor travels to “Continue with ChatGPT” and clicks. | Bob: "What should I think with?" |
| 03 | 11 to 15 | **Your ChatGPT plan** | The card asks you to approve him in your browser. You do, off screen, and the card folds away. | Bob: "All set." |
| 04 | 15 to 20 | **You ask** | Your words land in the island as you say them. | Bob: "On it."<br>You: "Find the dinner place in my notes, and text the address to Maya." |
| 05 | 20 to 27 | **He does it** | His blue cursor opens Notes, finds the address, opens Messages and types it. Every step shows in the island. |  |
| 06 | 27 to 33 | **Say yes** | He asks before sending. No click: you answer out loud, and Allow lights up. | Bob: "Okay to send it to Maya?"<br>You: "Yes." |
| 07 | 33 to 36.5 | **He tells you it’s done** | The message lands, and the island shows the result. | Bob: "Done. Maya has the address." |
| 08 | 36.5 to 42.5 | **Notes that look like notes** | Your rough words appear in grey as you speak, then settle into a list. | You: "Groceries for tonight: tomatoes, basil, and good olive oil." |
| 09 | 42.5 to 48.5 | **Websites too** | The same gesture on GitHub gives a tidy comment, with code marks around the names. | You: "Looks good, two small things. Rename get user to load user, and add a test." |
| 10 | 48.5 to 56 | **Claude Code asks through him** | A question from Claude Code drops into the notch. The cursor picks Postgres, and the terminal carries on. |  |
| 11 | 56 to 60.5 | **Your choice of brain** | The word rolls on the beat through ChatGPT, Claude, Gemini, Ollama and LM Studio. |  |
| 12 | 60.5 to 65 | **Thank you** | Bob waves on the same stage as the first film, where he said “I’m still growing”. | Bob: "You helped me grow. Thank you!" |
| 13 | 65 to 70 | **End card** | The icon drops in, then the name, the button and the address, one per beat. It holds for 3 seconds. | Bob: "See you up there." |

## The build loop

Work through the steps in order. Inside a step, repeat: **build, check, look, fix**. Move on only when every check passes. After three tries at the same problem, stop and ask.

| Step | Build | Done when | Approval |
|---|---|---|---|
| 0. Storyboard | The 13 stills | You say go | **You** |
| 1. Sound first | New voice lines, music, rough timing over the stills | It plays end to end, no two voices overlap, and it still fits about 70 s | **You** |
| 2. Real screens | Capture every state of the island, word by word where you speak | Every card comes from Bob's own page, with today's wording | |
| 3. Shots 02 to 07 | Set-up and the task | The checks below pass | |
| 4. Shots 08 to 10 | Dictation and Claude Code | The checks below pass | |
| 5. Shots 01, 11 to 13 | Opening, models, ending | The checks below pass | |
| 6. Whole film | Join it into one take and mix the sound | The checks pass on the full film, start to finish | **You**, on a draft |
| 7. Final | Full-quality video, plus a LinkedIn cut | It plays correctly from the file | **You**, before any upload |

### Checks on every pass

Measured:

- [ ] HyperFrames' own check has no errors
- [ ] No jump cuts: no sudden full-frame change between two frames
- [ ] Every camera move takes at least 0.7 s
- [ ] Every click has a click sound, and the cursor is on the button when it lands
- [ ] No two voices overlap

By eye, on one still per second of the changed shots:

- [ ] Your words appear as they are heard, and every step you ask for is shown
- [ ] No whooshes, and no sound without something on screen causing it
- [ ] Nothing is cut off or covered, and text is readable at phone size
- [ ] Nothing claims more than the app does

## Before the final render

- **ChatGPT go or no-go.** On a no-go, shot 03 goes, 02 becomes "Pick what he thinks with" with no ChatGPT row, ChatGPT leaves 11, and the 2.0 name in 01 and 13 is decided again.
- **Shot 01 needs a moving Bob.** The free way slides the thumbnail art up from the bottom edge. The better way is a short generated clip, like the first film's, which costs Higgsfield credits.
- **Shot 06 is true in hands-free mode**, where Bob keeps listening. The orange mic dot has to be on.
- **ChatGPT's logo** is left out until OpenAI's brand rules are checked.
