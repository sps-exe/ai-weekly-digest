# AI Weekly Digest

For people who want to post about AI news but don't know what to pick or how to start. It reads four publishers, picks three stories, and starts a LinkedIn post about the one you choose.

**Try it: https://sps-exe.github.io/ai-weekly-digest/** (works without a key)

![A salmon newspaper front page. The top AI story is circled in blue pencil, and a post about it is started in the Editor's column](docs/app.webp)

*Real headlines from December 2026. The post is the starter you get without a key.*

## What it does

- Ranks stories by topic and age, removes repeats, and says why each was picked, such as "New model, 1 day old"
- Starts a post from the story's title, summary, publisher and link. Lines in [brackets] show where your own words go
- With a free Groq key, AI writes a first draft instead. It is asked for 100 to 150 words, and to use only the title and summary. You can go back to your earlier version
- Lets you edit the draft, then opens LinkedIn's post box with the text already in it. You press Post yourself
- Finds a cover photo on Pexels, or makes a cover with the headline on it
- Keeps your drafts in this browser for a week

## How it works

1. The browser gets four RSS feeds as JSON through [rss2json](https://rss2json.com): TechCrunch, MIT Technology Review, The Verge and The Hacker News.
2. Each story starts with up to 20 points for being new and loses 3 per day. Topics such as a new model, open source or research add 4 to 8 points in the title, or half of that in the summary. The top three are shown. The page shows each sum, the stories that were left out and why, and what a plain newest-first list would have given you.
3. The chosen title and summary go to `gpt-oss-120b` on [Groq](https://groq.com). If it is busy, the smaller `gpt-oss-20b` answers instead.

![The points of the three stories on the front page, next to the stories that were left out and the newest three](docs/how.webp)

A publisher that does not answer within 8 seconds is skipped.

There is no server. It is plain HTML, CSS and JavaScript. Before a deploy, `build.js` joins them into one file, so a browser never mixes an old file with a new one.

| File | Purpose |
| --- | --- |
| `digest.js` | Feeds, ranking, the starter post, prompts and the calls to Groq and Pexels |
| `app.js` | The page: showing stories, editing drafts, making covers, saving keys |
| `manifest.json` | Lets the same page run as a browser extension |
| `build.js` | Makes the single file for the website |
| `fonts/` | Newsreader and Libre Caslon Condensed, both under the SIL Open Font License |
| `tests/` | Tests for `digest.js` |

## Keys

Both are free and optional. They are saved in your browser and sent only to the service they belong to.

- [Groq](https://console.groq.com/keys) writes the drafts
- [Pexels](https://www.pexels.com/api/) finds real photos

## Use it as an extension

1. Download this repository and unzip it.
2. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
3. Choose **Load unpacked** and select the folder.

## Run it locally

Needs [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/sps-exe/ai-weekly-digest.git
cd ai-weekly-digest
npx serve
```

Run the tests with `npm test`. They also run before every deploy.

## Limits

- The draft is based on a short summary, not the full article, so read the story before you post.
- Each feed returns its 10 newest stories, so a busy publisher may only cover the last day or two.
- The LinkedIn link is not an official feature. If it stops working, use **Copy**.
