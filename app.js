import { SOURCES, findPhotos, findStories, gapsLeft, linkedInUrl, reason, starterPost, writePost } from './digest.js';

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

// The blue pencil line. It is stretched around whatever headline it belongs to.
const CIRCLE = '<svg class="circle" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M.8 14C1 3 12 1.5 30 1.2C60 0 90 0 97.5 4C100.5 10 100 84 98.5 93C92 99.5 20 100 2 96C.3 88 .3 26 .9 9C2 1.5 22 1 46 3.5"/></svg>';

function renderStories(byUser = false) {
  $('stories').replaceChildren(...digest.top.map((item, i) => {
    const picked = i === digest.selected;
    const headline = el('button', { type: 'button', className: 'headline', textContent: item.title, onclick: () => i !== digest.selected && selectStory(i, true) });
    headline.setAttribute('aria-pressed', picked);
    const head = el('h2', { className: 'head' }, headline);
    if (picked) head.insertAdjacentHTML('beforeend', CIRCLE);
    if (picked && byUser) head.lastChild.classList.add('drawn');
    return el('article', { className: 'story' },
      head,
      el('p', { className: 'credit' }, el('b', { textContent: item.source }), el('br'), reason(item)),
      item.summary ? el('p', { className: 'text', textContent: item.summary }) : '',
      el('div', { className: 'links' },
        picked
          ? el('span', { className: 'picked', textContent: 'Your pick' })
          : el('button', { type: 'button', className: 'plain', textContent: 'Write about this', ariaLabel: `Write about this: ${item.title}`, onclick: () => selectStory(i, true) }),
        picked ? el('a', { className: 'picked to-post', href: '#column', textContent: 'Go to your post' }) : '',
        el('a', { href: item.link, target: '_blank', rel: 'noopener', textContent: 'Read the story' })));
  }));
  $('status').textContent = digest.top.length
    ? `Picked from ${digest.total} stories by ${SOURCES.length - digest.failed.length} publishers, updated ${new Date(digest.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`
      + (digest.failed.length ? ` No answer from ${digest.failed.join(', ')}.` : '')
    : '';
  $('workspace').hidden = !digest.top.length;
  renderHow();
}

const count = (number, one, many) => `${number} ${number === 1 ? one : many}`;

/** One line of the sum: "8 for new model + 13.7 for being 2.1 days old". */
const ledgerRow = ({ title, source, parts, score }, note = '') => el('li', {},
  el('span', { className: 'ledger-title' }, title, ' ', el('span', { className: 'faded', textContent: source })),
  el('b', { className: 'total', textContent: score }),
  el('span', { className: 'sum' },
    [...parts.topics.map(({ name, points }) => `${points} for ${name}`), `${parts.fresh} for being ${count(parts.days, 'day', 'days')} old`].join(' + '),
    note && el('span', { className: 'verdict', textContent: note })));

function renderHow() {
  const { how, top, total } = digest;
  $('how').hidden = !how; // front pages saved by an older version have no sums
  if (!how) return;
  $('howCount').textContent = `Of ${count(total, 'story', 'stories')}, ${how.old} ${how.old === 1 ? 'was' : 'were'} older than a week, ${how.repeats} repeated news already on the page, and ${how.lower} had fewer points.`;
  $('howTop').replaceChildren(...top.map((item) => ledgerRow(item)));
  const last = top.at(-1).score;
  $('howLeft').replaceChildren(...how.left.map((item) => {
    const missing = Math.round((last - item.score) * 10) / 10;
    return ledgerRow(item, item.same >= 0 ? `Same news as number ${item.same + 1}` : missing ? `${missing} short of the front page` : 'As many points, but older');
  }));
  $('howOut').hidden = !how.left.length;
  const links = new Set(top.map((item) => item.link));
  const kept = how.newest.filter((item) => links.has(item.link)).length;
  $('howNewest').textContent = kept === how.newest.length
    ? 'A plain news feed shows the newest first. Today the newest are also the strongest, so you would get the same stories.'
    : `A plain news feed shows the newest first. Today that gives you these, and ${kept ? `only ${kept} of them` : 'none of them'} made the front page.`;
  $('newest').replaceChildren(...kept === how.newest.length ? [] : how.newest.map((item) => ledgerRow(item, links.has(item.link) ? 'On the front page' : item.parts.topics.length ? '' : 'New, but no strong topic')));
}

async function loadStories() {
  if (loading) return;
  loading = true;
  $('refresh').disabled = true;
  $('loading').hidden = false;
  showError('newsError');
  try {
    const { top, how, total, failed } = await findStories(toText);
    if (!top.length) throw new Error('No AI stories from the last 7 days were found. Try again later.');
    const current = story()?.link;
    const index = top.findIndex((item) => item.link === current);
    digest = { time: Date.now(), total, failed, top, how, selected: Math.max(0, index) };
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

function selectStory(index, byUser = false) {
  digest.selected = index;
  saveDigest();
  renderStories(byUser);
  if (byUser) $('stories').querySelectorAll('.headline')[index].focus({ preventScroll: true });
  showError('postError');
  renderPost();
  clearImages();
  if (keys.groq && !getDraft(story().link)) draftPost();
  if (keys.pexels) loadImages();
}

/* Post */

function renderPost() {
  const { link } = story();
  const busy = writing.has(link);
  const draft = getDraft(link);
  $('post').value = draft || (busy ? '' : starterPost(story()));
  $('post').readOnly = busy;
  $('write').textContent = busy ? 'Writing…' : draft && keys.groq ? 'Write again' : 'Write with AI';
  $('write').disabled = busy;
  $('undo').hidden = busy || !getDraft(`before ${link}`);
  renderActions();
}

function renderActions() {
  const post = $('post').value.trim();
  const ready = post && !writing.has(story().link);
  const gaps = gapsLeft(post);
  $('hint').textContent = !gaps ? '' : gaps === 1
    ? 'One line in [brackets] still needs your own words. Click it and type.'
    : `This is only a start. Click each of the ${gaps} lines in [brackets] and type your own words.`;
  $('copy').disabled = !ready;
  if (ready) $('linkedin').href = linkedInUrl(post);
  else $('linkedin').removeAttribute('href');
}

/** One click on a [bracket line] selects all of it, so typing replaces it. */
function selectGap() {
  const { value, selectionStart: at, selectionEnd } = $('post');
  if (at !== selectionEnd) return;
  const start = at ? value.lastIndexOf('\n', at - 1) + 1 : 0;
  const end = (value + '\n').indexOf('\n', at);
  if (gapsLeft(value.slice(start, end))) $('post').setSelectionRange(start, end);
}

/** Swaps the post with the one from before the last rewrite, so pressing it twice changes nothing. */
function undoRewrite() {
  const { link } = story();
  const current = getDraft(link);
  setDraft(link, getDraft(`before ${link}`));
  setDraft(`before ${link}`, current);
  renderPost();
  toast('Swapped with your other version');
}

async function draftPost() {
  const target = story();
  if (writing.has(target.link)) return;
  if (!keys.groq) {
    $('keys').open = true;
    $('groqKey').focus();
    showError('keyError', 'To let AI write, add a Groq key first. It is free and needs no card.');
    return;
  }
  writing.add(target.link);
  showError('postError');
  renderPost();
  let failure = '';
  try {
    const post = await writePost(target, keys.groq);
    setDraft(`before ${target.link}`, getDraft(target.link));
    setDraft(target.link, post);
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
  const font = document.fonts.load('800 64px Newsreader').catch(() => {});
  await Promise.race([font, new Promise((resolve) => setTimeout(resolve, 2000))]); // a slow font must not stop the cover
  ctx.fillStyle = '#f6cfb6';
  ctx.fillRect(0, 0, 1200, 627);
  ctx.fillStyle = '#17110d';
  ctx.fillRect(80, 70, 1040, 8);
  ctx.fillRect(80, 83, 1040, 2);

  let size = 120;
  let lines;
  do {
    size -= 4;
    ctx.font = `800 ${size}px Newsreader, Georgia, serif`;
    lines = [''];
    for (const word of title.split(/\s+/)) {
      const longer = `${lines.at(-1)} ${word}`.trim();
      if (ctx.measureText(longer).width <= 1040) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
  } while (lines.length * size * 1.04 > 370 && size > 24);
  lines.forEach((line, i) => ctx.fillText(line, 80, 110 + size + i * size * 1.04, 1040));
  ctx.fillRect(80, 520, 1040, 2);
  ctx.font = '600 30px Newsreader, Georgia, serif';
  ctx.fillText(`Story by ${source}`, 80, 566);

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
      el('button', { type: 'button', className: 'plain', textContent: 'Download', onclick: () => download(image) })));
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
  if (!story()) return;
  selectStory(digest.selected);
  if (saved) $('column').scrollIntoView();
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
$('today').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
$('groqKey').value = keys.groq;
$('pexelsKey').value = keys.pexels;
$('keyForm').addEventListener('submit', saveKeys);
$('clearKeys').addEventListener('click', clearKeys);
$('showKeys').addEventListener('change', (event) => {
  $('groqKey').type = $('pexelsKey').type = event.target.checked ? 'text' : 'password';
});
$('refresh').addEventListener('click', loadStories);
$('write').addEventListener('click', draftPost);
$('undo').addEventListener('click', undoRewrite);
$('copy').addEventListener('click', copyPost);
$('post').addEventListener('click', selectGap);
$('newImages').addEventListener('click', loadImages);
$('post').addEventListener('input', () => {
  setDraft(story().link, $('post').value);
  renderActions();
});

try {
  const saved = JSON.parse(store.get('digest'));
  if (saved.top[saved.selected].link && Array.isArray(saved.failed)) digest = saved;
} catch { /* nothing usable saved yet */ }

if (digest.top.length && Date.now() - digest.time < HOUR) {
  $('loading').hidden = true;
  selectStory(digest.selected);
} else {
  loadStories();
}
