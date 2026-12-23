// Finding, ranking and writing about stories. No page code here, so it can be tested with Node.

const FEED_API = 'https://api.rss2json.com/v1/api.json?rss_url=';
const GROQ_API = 'https://api.groq.com/openai/v1/chat/completions';
const MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
const DAY = 86_400_000;

// onlyAI: the feed covers other topics too, so keep only its AI stories.
export const SOURCES = [
  { name: 'TechCrunch', url: 'https://techcrunch.com/category/artificial-intelligence/feed/' },
  { name: 'MIT Technology Review', url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed' },
  { name: 'The Verge', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml' },
  { name: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews', onlyAI: true }
];

const AI_WORDS = /\b(ai|artificial intelligence|machine learning|deep learning|neural networks?|llms?|(chat)?gpt|claude|gemini|openai|anthropic|deepmind|mistral|llama|hugging face|language models?|chatbots?|agi)\b/i;

// Words to look for, points, and what the page calls it. Without a name, the word itself is shown: "OpenAI news".
const TOPICS = [
  [/\bnew models?\b/i, 8, 'New model'],
  [/\b(breakthrough|state-of-the-art|human-level)s?\b/i, 8, 'Breakthrough'],
  [/\b(chat)?gpt\b|\bclaude\b|\bgemini\b/i, 7],
  [/\bopenai\b|\banthropic\b|\bdeepmind\b/i, 6],
  [/\bopen[- ](source|weights?)\b/i, 6, 'Open source'],
  [/\b(llm|language model)s?\b/i, 6, 'Language models'],
  [/\b(launche[sd]|release[sd]|unveil(s|ed)|debut(s|ed)|introduce[sd])\b/i, 5, 'New release'],
  [/\b(agent|robot)s?\b|\bautonomous\b/i, 5, 'Agents and robots'],
  [/\bresearch(ers)?\b|\breasoning\b|\bbenchmarks?\b/i, 4, 'Research']
];

export function parseDate(text) {
  // rss2json sends UTC times without saying so: "2026-12-22 17:42:41"
  const iso = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(text) ? `${text.replace(' ', 'T')}Z` : text;
  return Date.parse(iso);
}

/** Removes newsletter adverts and the "[…]" that feeds put where they cut a text. */
const cleanSummary = (text) => text.replace(/\s+/g, ' ').trim()
  .replace(/^This (story|article) (originally|first) appeared in .{0,200}?sign up here\.\s*/i, '')
  .replace(/\s*\[(…|\.{3})\]$/, '…')
  .replace(/^(.{0,400})\s.*$/, (all, start) => all.length > 400 ? start.trimEnd() + '…' : all);

export function readFeed(data, source, toText = (html) => html) {
  if (data?.status !== 'ok' || !Array.isArray(data.items)) throw new Error(`${source.name} sent no stories`);
  return data.items
    .map((item) => ({
      title: toText(item.title || '').trim(),
      summary: cleanSummary(toText(item.description || item.content || '')),
      link: item.link || '',
      source: source.name,
      date: parseDate(item.pubDate || '')
    }))
    .filter((story) => story.title && /^https?:\/\//.test(story.link) && story.date < Date.now() + DAY)
    .filter((story) => !source.onlyAI || AI_WORDS.test(`${story.title} ${story.summary}`));
}

const topicPoints = ([words, points], story) =>
  words.test(story.title) ? points : words.test(story.summary) ? points / 2 : 0;

const oneDecimal = (number) => Math.round(number * 10) / 10;
const topicName = ([words, , name], { title, summary }) => name || `${`${title} ${summary}`.match(words)[0]} news`;

/** The sum behind a story's place, in parts, so the page can show it. */
export function scoreParts(story, now = Date.now()) {
  const topics = TOPICS.map((topic) => ({ topic, points: topicPoints(topic, story) }))
    .filter(({ points }) => points)
    .map(({ topic, points }) => ({ name: topicName(topic, story), points }));
  const days = oneDecimal(Math.max(0, now - story.date) / DAY);
  return { topics, days, fresh: oneDecimal(Math.max(0, 20 - days * 3)) };
}

const scoreOf = ({ topics, fresh }) => oneDecimal(topics.reduce((sum, { points }) => sum + points, fresh));
export const scoreStory = (story, now) => scoreOf(scoreParts(story, now));

/** Says why a story was picked: "New model, 1 day old". */
export function reason(story, now = Date.now()) {
  const points = TOPICS.map((topic) => topicPoints(topic, story));
  const best = Math.max(...points);
  const topic = best ? topicName(TOPICS[points.indexOf(best)], story) : 'AI news';
  return `${topic}, ${age(story.date, now)}`;
}

function age(date, now) {
  const hours = Math.floor((now - date) / 3_600_000);
  if (hours < 1) return 'less than an hour old';
  const [count, unit] = hours < 24 ? [hours, 'hour'] : [Math.floor(hours / 24), 'day'];
  return `${count} ${unit}${count === 1 ? '' : 's'} old`;
}

const titleWords = (title) => new Set(title.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu));

const SMALL_WORDS = new Set(('the and but for you its new about after again against been before being could does from have into just more most over than that their them then there these they this what when where which while will with would your '
  + 'monday tuesday wednesday thursday friday saturday sunday '
  + 'january february march april may june july august september october november december '
  + 'jan feb mar apr jun jul aug sep sept oct nov dec').split(' '));

/** Names of people, products and companies. Headlines In This Style capitalise everything, so those are left out. */
function names({ title, summary }) {
  const words = title.split(/\s+/);
  const titleCase = words.filter((word) => /^\p{Lu}/u.test(word)).length > words.length * 0.7;
  const found = (titleCase ? summary : `${title}. ${summary}`).match(/\b\p{Lu}[\p{L}\p{N}]{2,}|\b\d+\.\d+\b/gu) || [];
  return new Set(found.filter((word) => !SMALL_WORDS.has(word.toLowerCase())));
}
const versions = (title) => (title.match(/\d+(\.\d+)?/g) || []).join();

export function isSameStory(a, b) {
  if (a.link === b.link) return true;
  // Two reports of one event name the same people, products and versions.
  const others = names(b);
  if ([...names(a)].filter((name) => others.has(name)).length >= 3) return true;
  if (versions(a.title) !== versions(b.title)) return false; // GPT-5 and GPT-6 are different news
  const [first, second] = [titleWords(a.title), titleWords(b.title)];
  const shared = [...first].filter((word) => second.has(word)).length;
  return shared > 0 && shared / new Set([...first, ...second]).size > 0.6;
}

/** Returns the top stories, and how they were chosen: what was too old, repeated, next in line, or just newest. */
export function pickTop(stories, now = Date.now(), count = 3) {
  const ranked = stories
    .filter((story) => now - story.date < 7 * DAY)
    .map((story) => ({ ...story, parts: scoreParts(story, now) }))
    .map((story) => ({ ...story, score: scoreOf(story.parts) }))
    .sort((a, b) => b.score - a.score || b.date - a.date);
  const top = [];
  const repeats = [];
  const rest = [];
  for (const story of ranked) {
    const same = top.findIndex((picked) => isSameStory(picked, story));
    if (same >= 0) repeats.push({ ...story, same });
    else if (top.length < count) top.push(story);
    else rest.push(story);
  }
  const short = ({ title, source, link, parts, score, same }) => ({ title, source, link, parts, score, same });
  const newest = [...ranked].sort((a, b) => b.date - a.date).slice(0, count);
  return {
    top,
    how: {
      old: stories.length - ranked.length,
      repeats: repeats.length,
      lower: rest.length,
      left: [...repeats.slice(0, 2), ...rest.slice(0, 3)].sort((a, b) => b.score - a.score).map(short),
      newest: newest.map(short)
    }
  };
}

/** Returns { top, how, total, failed }, where failed lists the sources that did not answer. */
export async function findStories(toText) {
  const results = await Promise.allSettled(SOURCES.map(async (source) => {
    const response = await fetch(FEED_API + encodeURIComponent(source.url), { signal: AbortSignal.timeout(8_000) });
    if (!response.ok) throw Object.assign(new Error(`${source.name} answered ${response.status}`), { status: response.status });
    return readFeed(await response.json(), source, toText);
  }));
  const failed = SOURCES.filter((_, i) => results[i].status === 'rejected').map((source) => source.name);
  if (failed.length === SOURCES.length) {
    throw new Error(results.some(({ reason: error }) => error instanceof TypeError)
      ? 'The news could not be loaded, because rss2json, the service that hands over the feeds, could not be reached. Check your connection, then press "Get the latest news".'
      : 'rss2json, the service that hands over the feeds, is not answering properly right now. Wait a few minutes, then press "Get the latest news".');
  }
  const stories = results.flatMap((result) => result.value ?? []);
  return { ...pickTop(stories), total: stories.length, failed };
}

export function buildPrompt(story) {
  return `Write a LinkedIn post from a computer science student about this news story.

Title: ${story.title}
Publisher: ${story.source}
Summary: ${story.summary || 'none'}

- 100 to 150 words in short paragraphs, in plain, natural English.
- Open with the most interesting point, not with "I just read" or "Exciting news".
- Explain what happened, then one technical point that makes it worth attention.
- Use only facts from the title and summary. Do not invent numbers, quotes or personal experiences.
- End with one specific question for readers, then a last line with 3 to 5 hashtags.
- No headings, bold text, bullet points, em dashes or marketing phrases.

Answer with the post only.`;
}

export function cleanPost(text, story) {
  const post = text.trim().replace(/\*\*/g, '').replace(/\s*—\s*/g, ', ').replace(/\n{3,}/g, '\n\n');
  return `${post}\n\nSource: ${story.link}`;
}

/** A start for people without a key. The lines in [brackets] are for the writer to replace. */
export function starterPost({ title, summary, source, link }) {
  const sentences = summary.match(/^.{40,260}[.!?]["”’]?(?=\s|$)/)?.[0] || summary.replace(/^(.{200,}?)\s.*$/, '$1…');
  const quote = sentences.replace(/["“”]([^"“”]*)["“”]/g, '‘$1’'); // it goes inside double quotes
  return [
    '[Your first line: what made you stop at this story?]',
    `${source} reports: ${title}`,
    quote && `In their words: “${quote}”`,
    '[Why does this matter to you? One or two sentences.]',
    '[A question for your readers.]',
    `Source: ${link}`
  ].filter(Boolean).join('\n\n');
}

/** How many [bracket lines] are still in the post. */
export const gapsLeft = (post) => (post.match(/^\[.+\]$/gm) || []).length;

const GROQ_ERRORS = {
  401: 'Groq did not accept this API key. Check the key and save it again.',
  429: 'Your free Groq limit is used up for now. Wait a minute and try again.'
};

async function askGroq(apiKey, model, prompt) {
  let response;
  try {
    response = await fetch(GROQ_API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        max_completion_tokens: 2048,
        reasoning_effort: 'low',
        include_reasoning: false
      }),
      signal: AbortSignal.timeout(60_000)
    });
  } catch {
    throw new Error('Groq could not be reached. Check your connection and try again.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = GROQ_ERRORS[response.status] || (response.status < 500 && data?.error?.message) || 'Groq is having problems. Please try again.';
    throw Object.assign(new Error(message), { status: response.status });
  }
  const choice = data?.choices?.[0];
  if (choice?.finish_reason !== 'stop' || !choice.message?.content?.trim()) {
    throw new Error('Groq did not finish the post. Please try again.');
  }
  return choice.message.content;
}

export async function writePost(story, apiKey) {
  const prompt = buildPrompt(story);
  let text;
  try {
    text = await askGroq(apiKey, MODELS[0], prompt);
  } catch (error) {
    if (error.status !== 429 && !(error.status >= 500)) throw error;
    text = await askGroq(apiKey, MODELS[1], prompt);
  }
  return cleanPost(text, story);
}

/** LinkedIn opens its own post box with this text already in it. */
export const linkedInUrl = (post) => `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(post)}`;

export function photoSearch(title) {
  const words = [...titleWords(title)].filter((word) => !SMALL_WORDS.has(word));
  return `${words.slice(0, 3).join(' ')} technology`.trim();
}

export async function findPhotos(story, apiKey, page = 1) {
  const query = new URLSearchParams({ query: photoSearch(story.title), per_page: 2, page, orientation: 'landscape' });
  const response = await fetch(`https://api.pexels.com/v1/search?${query}`, {
    headers: { Authorization: apiKey },
    signal: AbortSignal.timeout(20_000)
  }).catch(() => null);
  if (response?.status === 401) throw new Error('Pexels did not accept this API key. Check the key and save it again.');
  if (response?.status === 429) throw new Error('Your free Pexels limit is used up for now. Try again later.');
  if (!response?.ok) throw new Error('Pexels could not be reached. Please try again.');
  const photos = (await response.json().catch(() => null))?.photos;
  if (!Array.isArray(photos)) throw new Error('Pexels sent an answer that could not be read. Please try again.');
  if (!photos.length) throw new Error('Pexels has no more photos for this story.');
  return photos.map((photo) => ({ src: photo.src.large, alt: photo.alt || '', credit: `Photo by ${photo.photographer} on Pexels`, creditUrl: photo.url }));
}
