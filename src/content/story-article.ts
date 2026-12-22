/**
 * An encyclopedia article about the game (MediaWiki markup: Wikipedia, its other languages, its mobile skin, old revisions, mirrors that
 * keep the markup): whole sections whose heading is of the story kind are covered, so the rest of the article stays readable. Told by the
 * page's markup and its title, never by a site rule, and only by generic heading words. Fan wikis are left to the ordinary rules.
 */

/** The article's own text. */
const BODY = '#mw-content-text .mw-parser-output, #mw-content-text > .mw-content-ltr, #mw-content-text > .mw-content-rtl';
/** Our box around the siblings under a story heading, on markup without a <section> per heading. */
export const STORY_BOX = 'data-gsb-storybox';
/** Fan wikis share the markup; their articles keep the ordinary rules. */
const FAN_WIKI = /(^|\.)(fandom\.com|wikia\.org|gta\.wiki|wiki\.gg|miraheze\.org|strategywiki\.org|fextralife\.com|shoutwiki\.com|wikitide\.org)$/i;

/** Heading words that tell story. Words of spaced scripts count whole only ("History" holds no "story"). */
const WORDS = [
  'plot', 'synopsis', 'story', 'storyline', 'premise', 'ending', 'endings', 'cast', 'missions',
  'handlung', 'charaktere', 'figuren', 'prämisse',
  'argumento', 'trama', 'sinopsis', 'personajes', 'premisa', 'reparto',
  'scénario', 'intrigue', 'trame', 'personnages',
  'enredo', 'sinopse', 'personagens', 'premissa',
  'personaggi', 'sinossi',
  'fabuła', 'postacie', 'postaci', 'bohaterowie', 'obsada',
  'сюжет', 'персонажи', 'синопсис', 'герои',
];
/** Scripts written without spaces: the word counts anywhere in the heading. */
const UNSPACED = ['ストーリー', 'あらすじ', 'シナリオ', '登場人物', '物語', '剧情', '劇情', '故事', '登场角色', '登場角色', '角色介绍', '角色介紹', '人物介绍', '줄거리', '등장인물', '스토리', '시놉시스'];
/** A heading that is only this word tells story ("Setting"); inside a longer heading it may not. */
/**
 * Words that also name development or gameplay parts ("Character design", "Historia del desarrollo", "Casting"), or mean "history" in
 * other languages: a story heading only when they are the whole heading.
 */
const ALONE = new Set(['setting', 'ambientación', 'ambientazione', 'ambientação', 'character', 'characters', 'casting', 'narrative', 'historia', 'histoire', 'storia', 'história', 'elenco', 'キャラクター', '캐릭터', '角色', '人物']);
const STORY_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${WORDS.join('|')})(?![\\p{L}\\p{N}])|${UNSPACED.join('|')}`, 'iu');

/** "Setting and characters", "Main characters": only these words, joined: a story heading. */
const COMPOUND = /^(?:(?:the|main|and|&|setting|characters?)(?:\s+|$))+$/i;

export function storyHeadingText(text: string): boolean {
  const t = text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return !!t && t.length <= 80 && (ALONE.has(t) || STORY_RE.test(t) || COMPOUND.test(t));
}

/** A heading's own words, without the edit links some skins put inside it. */
const headingWords = (h: Element): string => (h.querySelector('.mw-headline') ?? h).textContent ?? '';

/** The article body, when this page is an article whose title `isGame` accepts. */
export function articleBody(doc: Document, isGame: (title: string) => boolean): Element | null {
  const body = doc.querySelector(BODY);
  if (!body || FAN_WIKI.test(doc.location?.hostname ?? '')) return null;
  // Only the page of an article read as it is: not a talk, user or other namespace page, not an edit, history or diff view.
  const cls = doc.body?.className ?? '';
  if (/(?:^|\s)ns-(?!0(?:\s|$))-?\d+/.test(cls) || /(?:^|\s)action-(?!view(?:\s|$))\w+/.test(cls)) return null;
  // Not a comparison of two revisions, a disambiguation page or a list.
  const h1 = doc.querySelector('#firstHeading') ?? doc.querySelector('h1');
  const title = (h1?.textContent?.trim() || doc.title).replace(/\s*\([^)]*\)\s*$/, '');
  if (/^(?:list|lists|index|outline) of\b/i.test(title) || /difference between revisions/i.test(h1?.textContent ?? '')) return null;
  // A title that only holds the game inside brackets ("Name (the game)") is another subject: a character, a place.
  // The title first (cheap): the next search walks the whole document when it finds nothing.
  if (!isGame(title)) return null;
  if (doc.querySelector('table.diff, .mw-disambig, #disambigbox') || /[?&]diff=/.test(doc.location?.search ?? '')) return null;
  return body;
}

/** The level of the heading an element is, or wraps (div.mw-heading); 7 when it is neither. */
function levelOf(el: Element): number {
  const h = /^H[1-6]$/.test(el.tagName) ? el : el.classList.contains('mw-heading') ? el.querySelector('h1, h2, h3, h4, h5, h6') : null;
  return h ? Number(h.tagName[1]) : 7;
}

/** True when `el` ends a section of heading level `level`: a heading of that level or higher, or a box that starts with one. */
function ends(el: Element, level: number): boolean {
  if (levelOf(el) <= level) return true;
  const first = el.firstElementChild;
  return el.tagName === 'SECTION' && !!first && levelOf(first) <= level;
}

/**
 * The one element that holds the whole section of a story heading: its <section> where the markup has one a heading (the subsections are
 * inside it), else a box of ours that takes the heading's following siblings up to the next heading of the same or a higher level (and
 * takes those that arrive later). null when nothing follows yet.
 */
function sectionOf(h: Element, body: Element): Element | null {
  const wrap = h.parentElement?.classList.contains('mw-heading') ? h.parentElement : h;
  const parent = wrap.parentElement;
  if (!parent) return null;
  if (parent !== body && parent.tagName === 'SECTION' && parent.firstElementChild === wrap) return parent;
  const level = Number(h.tagName[1]);
  // Our box and bar may stand anywhere among the siblings of the section (a page script can put a node in front of them).
  let box: Element | null = null;
  const before: Node[] = [];
  const after: Node[] = [];
  for (let n = wrap.nextSibling; n; n = n.nextSibling) {
    if (n.nodeType === 1) {
      const el = n as Element;
      if (el.classList.contains('gsb-bar')) continue;
      if (el.hasAttribute(STORY_BOX)) { box = el; continue; }
      if (ends(el, level)) break;
    }
    (box ? after : before).push(n);
  }
  if (!before.some((n) => n.nodeType === 1 || n.textContent?.trim()) && !after.some((n) => n.nodeType === 1 || n.textContent?.trim())) return box;
  if (!box) {
    box = h.ownerDocument.createElement('div');
    box.setAttribute(STORY_BOX, '');
    parent.insertBefore(box, before[0]!);
  }
  if (before.length) box.prepend(...before);
  if (after.length) box.append(...after);
  return box;
}

const NOTE_LINK = 'sup.reference a[href^="#cite_note"]';

/** Covered text (a sentence of ours, a paragraph), or the footnote mark right after one (the mark follows the sentence's full stop, outside its wrapper). */
const COVERED_SENTENCE = '[data-gsb]:not([data-gsb-revealed])';
function citesCoveredSentence(a: Element): boolean {
  if (a.closest(COVERED_SENTENCE) && !a.closest('.references, .reflist, .mw-references-wrap')) return true;
  let prev: Node | null = a.closest('sup')?.previousSibling ?? null;
  while (prev && (prev.nodeType === 3 ? !prev.textContent?.trim() : (prev as Element).matches?.('sup.reference, .gsb-bar'))) prev = prev.previousSibling;
  return !!prev && prev.nodeType === 1 && (prev as Element).matches(COVERED_SENTENCE);
}

/**
 * The reference entries cited from the covered story sections or covered sentences and from nowhere else in the article: each supports a
 * piece of the story, and its title tells it, with or without a listed name.
 */
export function storyNotes(body: Element, sections: readonly Element[]): Element[] {
  const inStory = new Set<string>();
  const elsewhere = new Set<string>();
  const set = new Set<Element>(sections);
  const within = (el: Element) => { for (let n: Element | null = el; n && n !== body; n = n.parentElement) if (set.has(n)) return true; return false; };
  for (const a of body.querySelectorAll(NOTE_LINK)) (within(a) || citesCoveredSentence(a) ? inStory : elsewhere).add(a.getAttribute('href')!.slice(1));
  const out: Element[] = [];
  for (const id of inStory) {
    const li = elsewhere.has(id) ? null : body.ownerDocument.getElementById(id);
    if (li && li.tagName === 'LI' && !within(li)) out.push(li);
  }
  return out;
}

/** The contents lists of a MediaWiki page: the sidebar and sticky list of the desktop skin, the box in the article (old and mobile skins). */
const CONTENTS = '.vector-toc, #toc, .toc';

/**
 * The sub-entries, in the contents lists, of the headings inside the covered sections: the nested list under each section's own entry (the
 * entry itself, a generic heading, stays readable and still leads to the section).
 */
export function storyContents(doc: Document, sections: readonly Element[]): Element[] {
  const ids = new Set<string>();
  for (const s of sections) {
    // The section's own heading: the first one in a <section>, or the one before our box.
    let own: Element | null = s.hasAttribute(STORY_BOX) ? s.previousElementSibling : s;
    while (own?.classList.contains('gsb-bar')) own = own.previousElementSibling;
    const h = own?.matches('h2, h3, h4, h5, h6') ? own : own?.querySelector('h2, h3, h4, h5, h6');
    const id = h?.id || h?.querySelector('.mw-headline[id]')?.id;
    if (id) ids.add(`#${id}`);
  }
  const out: Element[] = [];
  if (!ids.size) return out;
  for (const a of doc.querySelectorAll(CONTENTS.split(', ').map((c) => `${c} a[href^="#"]`).join(', '))) {
    let href = a.getAttribute('href') ?? '';
    try { href = decodeURIComponent(href); } catch { /* as written */ }
    if (!ids.has(href)) continue;
    const sub = a.closest('li')?.querySelector(':scope > ul, :scope > ol');
    if (sub?.querySelector('li')) out.push(sub);
  }
  return out;
}

const HEADINGS_SEL = 'h2, h3, h4, h5, h6';
const NOTES_SEL = `li[id^="cite_note"], sup.reference, ${CONTENTS}`;
/** What our own work adds (a box, a sentence wrapper, a label) is no change of the page. */
const OURS_SEL = '[data-gsb-storybox], [data-gsb-sentence], .gsb-bar, .gsb-tip';

/** Tables covered whole: a track listing (track titles can tell story) and, on a world article, the fact box. */
const WHOLE_TABLES = 'table.tracklist, table.infobox';
/** A fact box row that names who plays or voices someone. */
const CAST_ROW = /^\s*(?:starring|voices?(?: of)?|voiced by|cast|featuring|portrayed by)\s*$/i;
export const wholeTables = (body: Element, factBox: boolean): Element[] => [
  ...body.querySelectorAll(factBox ? WHOLE_TABLES : 'table.tracklist'),
  ...(factBox ? [] : [...body.querySelectorAll('table.infobox th')].filter((th) => CAST_ROW.test(th.textContent ?? '')).flatMap((th) => [...(th.parentElement?.querySelectorAll('td') ?? [])])),
];

/** True when what was just read can hold, or be part of, a story section (its heading, or a sibling of a heading on flat markup). */
export function mayChangeSections(root: Node, body: Element): boolean {
  const el = root.nodeType === 1 ? (root as Element) : root.parentElement;
  if (!el || (el.closest(OURS_SEL) && !el.querySelector(HEADINGS_SEL))) return false;
  // A piece of text (also the tail our own text split leaves) matters only inside a heading.
  if (root.nodeType !== 1) return !!el.closest(HEADINGS_SEL);
  if (el.contains(body) || el.parentElement === body || el.parentElement?.tagName === 'SECTION') return true;
  return !!el.closest(HEADINGS_SEL) || !!el.querySelector(HEADINGS_SEL) || el.matches(WHOLE_TABLES) || !!el.querySelector(WHOLE_TABLES);
}

/** Whether `root` sits beside a heading or a story box: a section laid flat inside some wrapper, which a new part there belongs to.
 *  Lists and tables hold neither as a child, and the children are looked at one by one (a search below them walked a whole reference
 *  list for each of its entries). */
export function besideHeading(root: Node, body: Element): boolean {
  const el = root.nodeType === 1 ? (root as Element) : root.parentElement;
  const parent = el?.parentElement;
  if (!el || !parent || parent.matches('ol, ul, dl, table, tbody, thead, tr') || !body.contains(parent) || el.closest(OURS_SEL)) return false;
  for (let n = parent.firstElementChild; n; n = n.nextElementSibling) if (n.matches('h2, h3, h4, h5, h6, .mw-heading, [data-gsb-storybox]')) return true;
  return false;
}

/** True when what was just read can hold the notes or contents entries a story section's covers depend on, or a heading. */
export function mayChangeNotes(root: Node, body: Element): boolean {
  const el = root.nodeType === 1 ? (root as Element) : root.parentElement;
  if (!el || (el.closest(OURS_SEL) && !el.querySelector(NOTES_SEL))) return false;
  if (root.nodeType !== 1) return !!el.closest(`${NOTES_SEL}, ${HEADINGS_SEL}`);
  return el.contains(body) || !!el.closest(NOTES_SEL) || !!el.querySelector(NOTES_SEL) || mayChangeSections(root, body);
}

/** The elements to cover for the story headings of `body`: the outermost ones only (a story section's subsections are inside it).
 *  With `namesGame` (a world article) also a section headed with the game's title, with the heading itself, and "See also". One pass for
 *  all of them: a second one would take an inner section's box for its own and reorder the article. */
export function storySections(body: Element, namesGame?: (text: string) => boolean): Element[] {
  const out: Element[] = [];
  for (const h of body.querySelectorAll('h2, h3, h4, h5, h6')) {
    if (out.some((s) => s.contains(h))) continue;
    const words = headingWords(h);
    const bare = words.replace(/\[[^\]]*\]/g, '').trim();
    const game = !!namesGame?.(bare);
    if (!game && !(namesGame && bare.toLowerCase() === 'see also') && !storyHeadingText(words)) continue;
    const s = sectionOf(h, body);
    if (game) out.push(h.parentElement?.classList.contains('mw-heading') ? h.parentElement : h);
    if (s) out.push(s);
  }
  return out;
}
