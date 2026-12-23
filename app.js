import { SOURCES, findPhotos, findStories, linkedInUrl, timeAgo, writePost } from './digest.js';

const $ = (id) => document.getElementById(id);
const HOUR = 3_600_000;

// Storage can be blocked or full. The page still works then, it just forgets.
const store = {
  get(key) {
    try { return localStorage.getItem(key) || ''; } catch { return ''; }
  },
  set(key, value) {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      return true;
    } catch { return false; }
  }
};

let digest = { time: 0, total: 0, failed: [], top: [], selected: 0 };
let loading = false;
const writing = new Set(); // links of the stories being written about
let imageRun = 0;
let photoPage = 1;
let imageUrls = [];

const keys = { groq: store.get('groq_key'), pexels: store.get('pexels_key') };
const story = () => digest.top[digest.selected];
const saveDigest = () => store.set('digest', JSON.stringify(digest));

// Each draft is stored on its own, so a refresh or a second tab cannot overwrite it.
const drafts = new Map();
const getDraft = (link) => store.get(`draft ${link}`) || drafts.get(link) || '';
function setDraft(link, text) {
  drafts.set(link, text);
  store.set(`draft ${link}`, text);
}

function removeOldDrafts() {
  try {
    const listed = new Set(digest.top.map((item) => `draft ${item.link}`));
    const seen = JSON.parse(store.get('draft_dates') || '{}');
    const dates = {};
    for (const key of Object.keys(localStorage).filter((name) => name.startsWith('draft '))) {
      const date = listed.has(key) ? Date.now() : seen[key] ?? Date.now();
      if (Date.now() - date > 7 * 24 * HOUR) localStorage.removeItem(key);
      else dates[key] = date;
    }
    store.set('draft_dates', JSON.stringify(dates));
  } catch { /* storage is blocked, so there is nothing to clean */ }
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// DOMParser reads the text without running anything inside the feed's HTML.
const toText = (html) => new DOMParser().parseFromString(html, 'text/html').body.textContent;

function showError(id, message = '') {
  $(id).textContent = message;
  $(id).hidden = !message;
}

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2800);
}

/* Stories */

function renderStories() {
  $('stories').replaceChildren(...digest.top.map((item, i) => {
    const title = el('button', { type: 'button', className: 'ntitle', textContent: item.title, onclick: () => i !== digest.selected && selectStory(i) });
    title.setAttribute('aria-pressed', i === digest.selected);
    return el('article', { className: `news-card${i === digest.selected ? ' selected' : ''}` },
      el('div', { className: 'rank-badge', textContent: i + 1 }),
      el('div', { className: 'nbody' },
        el('div', { className: 'nmeta' },
          el('span', { className: 'src-tag', textContent: item.source }),
          el('span', { textContent: timeAgo(item.date) }),
          el('span', { className: 'nscore', textContent: `Score ${item.score}`, title: 'AI topics it mentions, plus how recent it is' })),
        title,
        el('p', { className: 'nsummary', textContent: item.summary }),
        el('a', { className: 'nlink', href: item.link, target: '_blank', rel: 'noopener', textContent: 'Read the story' })));
  }));
  $('status').textContent = digest.top.length
    ? `Picked from ${digest.total} stories by ${SOURCES.length - digest.failed.length} publishers, updated ${new Date(digest.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`
      + (digest.failed.length ? ` No answer from ${digest.failed.join(', ')}.` : '')
    : '';
  $('workspace').hidden = !digest.top.length;
}

async function loadStories() {
  if (loading) return;
  loading = true;
  $('refresh').disabled = true;
  $('loading').hidden = false;
  showError('newsError');
  try {
    const { top, total, failed } = await findStories(toText);
    if (!top.length) throw new Error('No AI stories from the last 7 days were found. Try again later.');
    const current = story()?.link;
    const index = top.findIndex((item) => item.link === current);
    digest = { time: Date.now(), total, failed, top, selected: Math.max(0, index) };
    removeOldDrafts();
    if (index >= 0 && !$('workspace').hidden) {
      saveDigest();
      renderStories();
    } else {
      $('post').blur(); // typing must not continue in another story's post
      selectStory(0);
    }
  } catch (error) {
    if (digest.top.length && $('workspace').hidden) selectStory(digest.selected);
    showError('newsError', error.message);
  } finally {
    loading = false;
    $('refresh').disabled = false;
    $('loading').hidden = true;
  }
}

function selectStory(index) {
  const focused = document.activeElement?.classList.contains('ntitle');
  digest.selected = index;
  saveDigest();
  renderStories();
  if (focused) $('stories').querySelectorAll('.ntitle')[index].focus();
  showError('postError');
  renderPost();
  clearImages();
  if (keys.groq && !getDraft(story().link)) draftPost();
  if (keys.pexels) loadImages();
}

/* Post */

function renderPost() {
  const busy = writing.has(story().link);
  const post = getDraft(story().link);
  $('post').value = post;
  $('post').readOnly = busy;
  $('post').placeholder = busy ? 'Writing a draft…' : keys.groq
    ? 'Write your post here, or press "Write a draft".'
    : 'Write your post here, or add a free Groq key above to get a draft.';
  $('write').textContent = busy ? 'Writing…' : post ? 'Write again' : 'Write a draft';
  $('write').disabled = busy;
  renderActions();
}

function renderActions() {
  const post = $('post').value.trim();
  const ready = post && !writing.has(story().link);
  $('copy').disabled = !ready;
  if (ready) $('linkedin').href = linkedInUrl(post);
  else $('linkedin').removeAttribute('href');
}

async function draftPost() {
  const target = story();
  if (writing.has(target.link)) return;
  if (!keys.groq) {
    $('keys').open = true;
    $('groqKey').focus();
    showError('keyError', 'Add a Groq key first. It is free and needs no card.');
    return;
  }
  writing.add(target.link);
  showError('postError');
  renderPost();
  let failure = '';
  try {
    setDraft(target.link, await writePost(target, keys.groq));
  } catch (error) {
    failure = error.message;
  }
  writing.delete(target.link);
  if (story().link !== target.link) return;
  renderPost();
  showError('postError', failure);
}

async function copyPost() {
  try {
    await navigator.clipboard.writeText($('post').value.trim());
    toast('Post copied');
  } catch {
    $('post').select();
    toast('Copy was blocked. The post is selected, press Ctrl+C.');
  }
}

/* Image */

function clearImages() {
  imageRun++;
  photoPage = 1;
  imageUrls.forEach((url) => URL.revokeObjectURL(url));
  imageUrls = [];
  $('images').replaceChildren();
  $('newImages').disabled = false;
  $('newImages').textContent = keys.pexels ? 'More photos' : 'Make a cover';
  showError('imageError');
}

async function loadImages() {
  const run = ++imageRun;
  const label = $('newImages').textContent;
  $('newImages').disabled = true;
  $('newImages').textContent = keys.pexels ? 'Finding photos…' : 'Making a cover…';
  showError('imageError');
  let images = [];
  let failure = '';
  try {
    images = keys.pexels ? await findPhotos(story(), keys.pexels, photoPage) : [await drawCover(story())];
  } catch (error) {
    failure = error.message;
  }
  if (run !== imageRun) return; // another story was picked meanwhile
  $('newImages').disabled = false;
  $('newImages').textContent = label;
  showError('imageError', failure);
  if (failure) return;
  photoPage++;
  $('images').replaceChildren(...images.map(imageCard));
}

/** Draws the headline on a picture in LinkedIn's size, for when there is no Pexels key. */
async function drawCover({ title, source }) {
  const canvas = el('canvas', { width: 1200, height: 627 });
  const ctx = canvas.getContext('2d');
  await document.fonts.load('700 64px "Space Grotesk"').catch(() => {});
  const background = ctx.createLinearGradient(0, 0, 1200, 627);
  background.addColorStop(0, '#0a0f1e');
  background.addColorStop(1, '#123a5c');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1200, 627);
  ctx.fillStyle = '#00d4ff';
  ctx.fillRect(80, 84, 72, 8);

  let size = 72;
  let lines;
  do {
    size -= 4;
    ctx.font = `700 ${size}px "Space Grotesk", system-ui, sans-serif`;
    lines = [''];
    for (const word of title.split(/\s+/)) {
      const longer = `${lines.at(-1)} ${word}`.trim();
      if (ctx.measureText(longer).width <= 1040) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
  } while (lines.length * size * 1.2 > 370 && size > 24);
  ctx.fillStyle = '#f0f6ff';
  lines.forEach((line, i) => ctx.fillText(line, 80, 130 + size + i * size * 1.2, 1040));
  ctx.font = '600 28px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#9aaac4';
  ctx.fillText(`Story by ${source}`, 80, 555);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('This browser could not make the cover.');
  return { blob, alt: `Cover with the headline: ${title}`, credit: 'Headline cover', file: 'cover.png' };
}

function imageCard(image) {
  if (image.blob) {
    image.src = URL.createObjectURL(image.blob);
    imageUrls.push(image.src);
  }
  return el('figure', { className: 'img-card' },
    el('img', { src: image.src, alt: image.alt }),
    el('figcaption', {},
      image.creditUrl
        ? el('a', { href: image.creditUrl, target: '_blank', rel: 'noopener', textContent: image.credit })
        : el('span', { textContent: image.credit }),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm', textContent: 'Download', onclick: () => download(image) })));
}

async function download(image) {
  try {
    const response = image.blob ? null : await fetch(image.src);
    if (response && !response.ok) return toast('This photo could not be downloaded. Try another one.');
    const blob = image.blob || await response.blob();
    const url = URL.createObjectURL(blob);
    el('a', { href: url, download: image.file || 'cover.jpg' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch {
    window.open(image.src, '_blank', 'noopener');
  }
}

/* Keys */

function saveKeys(event) {
  event.preventDefault();
  const groq = $('groqKey').value.trim();
  if (groq && !groq.startsWith('gsk_')) return showError('keyError', 'Groq keys start with gsk_. Check that you copied the whole key.');
  Object.assign(keys, { groq, pexels: $('pexelsKey').value.trim() });
  const saved = store.set('groq_key', keys.groq) && store.set('pexels_key', keys.pexels);
  showError('keyError', saved ? '' : 'This browser blocks storage, so the keys only work until you close the page.');
  if (saved) $('keys').open = false;
  toast(saved ? 'Keys saved in this browser' : 'Keys ready to use');
  if (story()) selectStory(digest.selected);
}

function clearKeys() {
  Object.assign(keys, { groq: '', pexels: '' });
  store.set('groq_key', '');
  store.set('pexels_key', '');
  $('groqKey').value = $('pexelsKey').value = '';
  showError('keyError');
  toast('Keys removed');
  if (story()) selectStory(digest.selected);
}

/* Start */

if (location.protocol.endsWith('extension:')) document.documentElement.classList.add('popup');
$('groqKey').value = keys.groq;
$('pexelsKey').value = keys.pexels;
$('keyForm').addEventListener('submit', saveKeys);
$('clearKeys').addEventListener('click', clearKeys);
$('showKeys').addEventListener('change', (event) => {
  $('groqKey').type = $('pexelsKey').type = event.target.checked ? 'text' : 'password';
});
$('refresh').addEventListener('click', loadStories);
$('write').addEventListener('click', draftPost);
$('copy').addEventListener('click', copyPost);
$('newImages').addEventListener('click', loadImages);
$('post').addEventListener('input', () => {
  setDraft(story().link, $('post').value);
  renderActions();
});

try {
  const saved = JSON.parse(store.get('digest'));
  if (saved.top[saved.selected].link && Array.isArray(saved.failed)) digest = saved;
} catch { /* nothing usable saved yet */ }

if (digest.top.length && Date.now() - digest.time < HOUR) selectStory(digest.selected);
else loadStories();
