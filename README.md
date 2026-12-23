# AI Weekly Digest

Reads the week's AI news from four publishers, picks the three stories most worth talking about, and drafts a LinkedIn post about the one you choose.

**Try it: https://sps-exe.github.io/ai-weekly-digest/** (the news works without any key)

![Three ranked AI stories on the left, and a LinkedIn post about the selected one on the right](docs/app.webp)

*Real headlines from 23 December 2026. The post shown is a written sample.*

## Why

Posting about AI news regularly means finding a story worth sharing and then starting from a blank page. This does the searching and gives you a first draft to edit.

## What it does

- Ranks stories by topic and age, and removes repeats of the same story
- Drafts a 100 to 150 word post that uses only the story's title and summary, and links the source
- Lets you edit the draft, then opens LinkedIn's post box with the text already in it. You press Post yourself
- Finds a cover photo on Pexels, or makes a cover with the headline on it
- Keeps your drafts in this browser for a week

## How it works

1. The browser gets four RSS feeds as JSON through [rss2json](https://rss2json.com): TechCrunch, MIT Technology Review, The Verge and The Hacker News.
2. Each story starts with up to 20 points for being new and loses 3 per day. Topics such as a new model, open source or research add 4 to 8 points in the title, or half of that in the summary. The top three are shown.
3. The chosen title and summary go to `gpt-oss-120b` on [Groq](https://groq.com). If it is busy, the smaller `gpt-oss-20b` answers instead.

There is no server and no build step. It is plain HTML, CSS and JavaScript.

| File | Purpose |
| --- | --- |
| `digest.js` | Feeds, ranking, prompts and the calls to Groq and Pexels |
| `app.js` | The page: showing stories, editing drafts, making covers, saving keys |
| `manifest.json` | Lets the same page run as a browser extension |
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
