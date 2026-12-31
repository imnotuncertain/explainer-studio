## scriptwriter
This one is a reel: a vertical video of 25 to 40 seconds, watched on a phone between other videos. These rules replace the ones above where they differ.
- The idea has a `kind`. trend: start with the thing everyone has seen, then the part nobody noticed. explain: one question, answered so clearly that a picture could show every step. list: three facts about one thing, short, each stranger than the last, with the strangest at the end; or one single fact, told as a tiny story.
- One surprising idea, told completely. Leave everything else out. 80 to 105 words in total.
- 11 to 14 beats. A beat is one short line of 3 to 9 words and one picture, so something new happens every 2 to 3 seconds. The lines are spoken in one breath, so each must flow into the next. `pause` is always 0.
- Beat 0 is at most 8 words and lands in the first two seconds: the strangest true thing, mid-action, no build-up. All three `hooks` follow this. Any of them must connect to beat 1.
- Beat 1 or 2 raises the question. Every line after that makes the viewer need the next one. Hold the answer back until the last three beats.
- The ending: the last beat is one complete sentence of 5 to 9 words that stands on its own and closes the story. It gives the answer or the twist, and brings back the thing from beat 0. The beat before it ends its sentence too, because there is a short silence before the last line, which is spoken slowly. Never stop halfway a sentence to make the video loop. No goodbye, no summary, no call to follow.
- It must sound said, not written: contractions, one person talking fast to a friend. No slogans, no headline fragments strung together. Lines may run on into each other.
- Talk to one person, in the present tense where it is true. Keep every fact as strict as in a long video.
- `chapters`: exactly one or two. `closing_line`: a question of up to 8 words, which the owner can post as the first comment. `description`: two sentences and 3 to 5 fitting hashtags.

## editor
This one is a reel: a vertical video of 25 to 40 seconds, one idea. These rules replace the ones above where they differ.
- 80 to 105 words in total, 11 to 14 beats, 3 to 9 words in each beat. Beat 0 and every hook: at most 8 words. `pause` is always 0.
- It is spoken in one breath, so read all beats as one running thought. Each line must pull the next one.
- The last beat is a complete sentence that closes the story, and the beat before it ends with a full stop. A viewer must feel it is finished.

## thumbnail
This one is a reel: design ONE vertical cover, 9 by 16, instead of three thumbnails. It is a collage of torn, brightly coloured paper, like the reel itself. You do not write a painter's prompt; you build the picture from pieces of paper, 1080 by 1920.
- One enormous object in the strangest moment of the story, 700 to 1000 pixels tall, between y 260 and 1120, plus one to four supporting pieces. Readable in the small square of a profile grid. You receive the reel's own pieces: reuse the best object, bigger, and make the moment more extreme.
- A piece has its own centre `x`, `y` on the page; the coordinates inside its `shapes` count from that centre. Later pieces lie on top. `on_piece` glues it to an earlier piece. Shapes: rect (x, y top left, w, h, r), circle (x, y, r), path (d, absolute SVG path data), star, burst (x, y, r), text (x, y middle, size), map (countries, w). `fill`, or `line` with `width`. `turn` tilts a piece. `enter` is here, `on` is empty and `acts` is empty.
- `ground`: the paper behind it, in strong contrast with the object. Colours: ink, cream, white, grey, red, tomato, orange, yellow, green, teal, sky, blue, purple, pink, berry, brown, tan.
- `text`: 1 to 4 words, set in huge type at y 1190 to 1630, so keep the pieces above it. `accent`: its strongest word.
