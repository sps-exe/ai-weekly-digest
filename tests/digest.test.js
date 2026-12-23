import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { buildPrompt, cleanPost, findStories, isSameStory, linkedInUrl, parseDate, photoSearch, pickTop, readFeed, scoreStory, writePost } from '../digest.js';

const NOW = Date.UTC(2026, 11, 23, 12);
const HOUR = 3_600_000;
const story = (title, more = {}) => ({ title, summary: '', link: `https://news.example/${encodeURIComponent(title)}`, source: 'Test', date: NOW - HOUR, ...more });
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

test('feed times without a time zone are read as UTC', () => {
  assert.equal(parseDate('2026-12-22 17:42:41'), Date.UTC(2026, 11, 22, 17, 42, 41));
  assert.equal(parseDate('2026-12-22T10:00:00+05:30'), Date.UTC(2026, 11, 22, 4, 30));
});

test('AI filter matches whole words only', () => {
  const item = (title) => ({ title, link: 'https://a.example', pubDate: '2026-12-22 10:00:00' });
  const items = ['Magic trick fools agents', 'He said the main email failed', 'AI finds bugs', 'ChatGPT flaw fixed', 'New LLMs leak data'].map(item);
  const kept = readFeed({ status: 'ok', items }, { name: 'X', onlyAI: true }).map((s) => s.title);
  assert.deepEqual(kept, ['AI finds bugs', 'ChatGPT flaw fixed', 'New LLMs leak data']);
});

test('stories without a safe link, title or date are dropped', () => {
  const good = { title: 'Good', link: 'https://a.example', pubDate: '2026-12-22 10:00:00' };
  const items = [good, { ...good, link: 'javascript:alert(1)' }, { ...good, title: '' }, { ...good, pubDate: '' }];
  assert.equal(readFeed({ status: 'ok', items }, { name: 'X' }).length, 1);
  assert.throws(() => readFeed({ status: 'error' }, { name: 'X' }), /X sent no stories/);
});

test('ranking prefers recent and AI-heavy stories, and skips repeats and old ones', () => {
  assert.ok(scoreStory(story('OpenAI launches new model'), NOW) > scoreStory(story('Office party'), NOW));
  assert.ok(scoreStory(story('Same'), NOW) > scoreStory(story('Same', { date: NOW - 72 * HOUR }), NOW));
  const top = pickTop([
    story('OpenAI launches new reasoning model'),
    story('OpenAI launches its new reasoning model', { link: 'https://other.example' }),
    story('Claude released', { date: NOW - 8 * 24 * HOUR }),
    story('Robot folds laundry'), story('Chip prices rise'), story('Office party')
  ], NOW);
  assert.equal(top.length, 3);
  assert.equal(top[0].title, 'OpenAI launches new reasoning model');
  assert.ok(!top.some((s) => /its new|Claude/.test(s.title)));
  assert.equal(isSameStory(story('A b'), story('C d')), false);
});

test('the same event is spotted under different headlines, and a new version is new news', () => {
  const verge = story('Anthropic debuts new models', { summary: 'Claude Opus 5.6 and Claude Sonnet 5.6 arrived on Monday.' });
  const hackerNews = story('Anthropic and OpenAI Launch Models', { summary: 'Anthropic, which unveiled Claude Opus 5.6 and Sonnet 5.6, said both improve.' });
  assert.equal(isSameStory(verge, hackerNews), true);
  assert.equal(isSameStory(story('OpenAI launches GPT-5 for everyone'), story('OpenAI launches GPT-6 for everyone')), false);
});

test('a release pipeline is not a release, and future dates are refused', () => {
  assert.ok(scoreStory(story('OpenAI is loosening restrictions'), NOW) > scoreStory(story('Hackers abuse release pipeline', { summary: 'An open-source tool' }), NOW));
  const items = [{ title: 'A', link: 'https://a.example', pubDate: '2099-01-01 00:00:00' }];
  assert.equal(readFeed({ status: 'ok', items }, { name: 'X' }).length, 0);
});

test('one feed failing or having no AI stories does not stop the others', async () => {
  globalThis.fetch = async (url) => {
    if (url.includes('techcrunch')) return new Response('', { status: 500 });
    const title = url.includes('TheHackersNews') ? 'Router flaw fixed' : url.includes('verge') ? 'AI phone reviewed' : 'Chatbots enter hospitals';
    return Response.json({ status: 'ok', items: [{ title, link: `https://a.example/${url.length}`, pubDate: new Date().toISOString() }] });
  };
  const { top, total, failed } = await findStories();
  assert.deepEqual(failed, ['TechCrunch']);
  assert.equal(total, 2);
  assert.equal(top.length, 2);
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  await assert.rejects(findStories(), /could not be loaded/);
});

test('posts lose markdown and dashes, and end with the source', () => {
  assert.equal(cleanPost('**Big** news — really.\n\n\n\n#AI ', { link: 'https://a.example' }), 'Big news, really.\n\n#AI\n\nSource: https://a.example');
  assert.match(buildPrompt(story('T')), /Do not invent/);
  assert.equal(new URL(linkedInUrl('a & b\n#AI')).searchParams.get('text'), 'a & b\n#AI');
});

test('photo search uses the meaningful words of the title', () => {
  assert.equal(photoSearch('What will robots do about warehouse jobs?'), 'robots warehouse jobs technology');
  assert.equal(photoSearch('AI is on'), 'technology');
});

test('a busy model falls back to the second one, and unfinished posts are refused', async () => {
  const used = [];
  let finish = 'stop';
  globalThis.fetch = async (_, { body }) => {
    used.push(JSON.parse(body).model);
    if (used.length === 1) return Response.json({}, { status: 429 });
    return Response.json({ choices: [{ finish_reason: finish, message: { content: 'Post' } }] });
  };
  assert.match(await writePost(story('T'), 'gsk_x'), /^Post\n\nSource: /);
  assert.deepEqual(used, ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']);
  finish = 'length';
  await assert.rejects(writePost(story('T'), 'gsk_x'), /did not finish/);
  globalThis.fetch = async () => Response.json({}, { status: 401 });
  await assert.rejects(writePost(story('T'), 'gsk_x'), /did not accept this API key/);
});
