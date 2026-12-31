/**
 * A fan map of the game: a list of places, each with a category. Entries show in the "in view" list, in search results, in the map's
 * popup, and on the plain pages that list a category's or a district's entries. The map's pins are drawn on a canvas, with no words,
 * but hovering one shows its name in a tip: that tip is never shown. Some categories are story by nature and are covered whole; every other entry is judged
 * by its words, as a sentence of an article about the game is. Told by the site's own markup and category keys only.
 */
import { kindOf, type Term } from '../types';
import { TEXT } from '../text';
import { TELLING_IDS, TELLING_NAMES, TELLING_TYPES, once } from './map-names';

/** The fan map's address. */
export const MAP_HOST = 'gta6.fbritoferreira.com';
/**
 * The entries: a row of the list, a result of either search box (the second is the quick one, Ctrl K), a step of a guide (it does not
 * say what kind of entry it is, so it is covered), the popup's content, a line of a plain listing page.
 */
export const ENTRY = 'details.in-view li, #results .result, #palette-results .result, .guide-step, .maplibregl-popup-content .pop, main li';

/**
 * Boxes that repeat an entry's name and are refilled for the next entry, so they cannot be covered and shown entry by entry: the tip
 * over a pin, and the open entry above the quick search's results (its popup says the same).
 */
const NO_TIP = '.maplibregl-popup.tip, .palette-place { display: none !important; }';

/**
 * What people wrote about an entry (the site splits it into a text, a challenge and facts) and its picture: covered for every entry, so a
 * new or renamed one is safe too. The first part there is gets the cover, marked LEAD (see coverLead); the others are not shown until it is.
 * Told by what they are not (name, type, a line with a label of its own), so a new kind of part after the name is covered too. A layout that
 * moves or renames the name, the type line or the lists is judged by its words only, until the rule here is changed.
 */
const POP_WORDS = '.pop-body > h3 ~ :not(.pop-orig, .pop-edition, :has(> .muted), .gsb-bar)';
const POP_PICTURE = '.pop > :not(.pop-body, .pop-tray, .gsb-bar)';
/** The box of a right-click on the map ("something missing here?"): no entry. Exactly this shape; an entry has its buttons outside its words. */
const MISSING = '.pop-body:only-child > .pop-kind + h3 + p.muted + .pop-actions:last-child';
const PAGE_WORDS = 'main > .kind ~ :not(img, a.cta, dl, h2, ul, footer, .gsb-bar)';
const PAGE_PICTURE = 'main > .kind ~ img';
/** A fact on an entry's own page, marked by us: its list also holds the plain ones (category, district, coordinates). */
const FACT = 'data-gsb-fact';
const LEAD = 'data-gsb-lead';
/** An entry of a category the person chose to see (random events, Easter eggs): its words and picture are shown too. */
const CHOSEN = 'data-gsb-chosen';
const HOLD = 'data-gsb-map-wait';
/** Not shown, by style, so that no frame shows them before the cover is there. A line of a plain list has no Show: its link leads to the entry. */
const HELD = `
.pop:not([data-gsb-revealed], [${CHOSEN}], :has([data-gsb-revealed], ${MISSING})) :is(${POP_WORDS}, ${POP_PICTURE}):not([data-gsb][${LEAD}]),
main:not([${CHOSEN}], :has(> :not(ul)[data-gsb-revealed])) > .kind ~ :not(a.cta, dl, h2, ul, footer, .gsb-bar):not([data-gsb][${LEAD}]),
main:not([${CHOSEN}], :has(> :not(ul)[data-gsb-revealed])) > dl:not([data-gsb]) > [${FACT}],
main li:not([${CHOSEN}], [data-gsb-revealed], [data-gsb-revealed] *) > .muted > bdi { display: none !important; }`;

/** Category keys covered whole, in doubt too. The first two can be shown from the popup. */
const COVERED = new Set(['event', 'easteregg', 'safehouse', 'gang', 'other', 'side']);

export interface SiteShow {
  events?: boolean;
  eggs?: boolean;
}

/** On the plain pages: a category's own page by its address, a heading on a district's page by its words. */
const PAGE_KIND: Record<string, string> = { 'random-events': 'event', 'secrets-and-easter-eggs': 'easteregg', 'gang-operations': 'gang', safehouses: 'safehouse', other: 'other' };
const HEADING_KIND: [string, string][] = [['Random events', 'event'], ['Secrets and easter eggs', 'easteregg'], ['Gang operations', 'gang'], ['Safehouses', 'safehouse'], ['Other', 'other']];

/**
 * A named side chain's category (its entries are people's decks): covered whole like the rest. Its page address and the first word of its
 * heading, told by a hash (no name from the game is written here). Its sidebar picture is not a pin, so the sidebar finds it.
 */
export const SIDE_PAGES = new Map<number, string>([[0x311cc811, 'side']]);
export const SIDE_HEADS = new Map<number, string>([[0x7d0fc226, 'side']]);
/** Its key in the site's sidebar (the entries' own kind, told by their icon). */
export const SIDE_KEYS = new Set([0x525e2f4c]);
const pageKind = (slug: string): string | undefined => PAGE_KIND[slug] ?? SIDE_PAGES.get(hash(slug)) ?? (READ().has(hash(slug)) ? undefined : UNREAD);

/**
 * A category nobody has read yet, or that had no entries when the map was read: covered until the next weekly read. On its page and on
 * district pages whole; in the map's lists and popups only the entries with the category's own pin or type, one with another pin is judged
 * by its words. new-ids.mjs and the read before each release are there for those.
 */
const UNREAD = 'unread';

/**
 * The categories that have been read: the hashes of their keys and of their page addresses. Brought up to date after each weekly read.
 * Three are left out although they were read: their entries' names tell, so they stay covered (their types are in map-names.ts). */
export const READ = once(() => new Set([
  0x19244c2, 0x3a4ad4d, 0x82e2d9d, 0x94b6ed3, 0xf3ec54c, 0x113c7602, 0x163c7dee, 0x1830409f, 0x19f148e0, 0x1cb1444d, 0x25faca1c,
  0x311cc811, 0x34520fc2, 0x347737c0, 0x38df0375, 0x3b952e97, 0x3d5073c9, 0x3ed0822d, 0x44276ea8, 0x47f0f09c, 0x4afdef34, 0x4d34ee21,
  0x51f79328, 0x525e2f4c, 0x5527b85d, 0x5591cce4, 0x57543dfb, 0x584d46b1, 0x5a2757a7, 0x5b84aa5f, 0x5bbf7da5, 0x5fb7b228, 0x6028ec36,
  0x66a9cf89, 0x69c79630, 0x6b0dbc39, 0x6f332041, 0x7183f6da, 0x71cd882f, 0x778e1ceb, 0x7ce52061, 0x7ea52207, 0x7f52af74, 0x834910a8,
  0x84aa99d5, 0x86bc0274, 0x87729ba3, 0x8ebbc298, 0x913b2bfb, 0x91d02de8, 0x968156d9, 0x9750b471, 0x9c93d7f1, 0x9d1b7f3e, 0x9e94143e,
  0xa50648a9, 0xa847e0a9, 0xa89a1cf7, 0xab7dbb6b, 0xacd13335, 0xad27ee58, 0xb3cd0eef, 0xbb478f55, 0xbb6347c3, 0xbc814616, 0xbcfa4320,
  0xc0dbedb1, 0xc4fcb1ab, 0xc723977f, 0xc7e7bc2e, 0xc87d8df5, 0xc90d3245, 0xcc2cbc0b, 0xcce9d27b, 0xcd7c1b24, 0xce861995, 0xd15f09f5,
  0xd32f6312, 0xd7418fec, 0xda1ab35b, 0xe1ef4eb7, 0xe37580da, 0xe4ed8bc1, 0xe76392cf, 0xeab80610, 0xf02365b4, 0xf082b48d, 0xf1cbf708,
  0xf3bf5930, 0xf47010c2, 0xf9ca0c15, 0xfa16a7c6, 0xfadc0cd2, 0xfcd48611, 0xfe30d09f, 0x5205a3ea, 0x7d8c66dd, 0xa6563e8a, 0xe4b68efe,
]));

/**
 * Single entries that hint at the story though their category is a plain one, by the hash of their id or of their name, so that one the
 * site renames is still told by the other; what they are is not written here. The search boxes and the "in view" list show no id. Where
 * others have the same name, by name, type and district, in the search boxes only (they search the remarks, so a hit can hint).
 */
export const HINT_IDS = new Set([
  0xfaff49e8, 0xbae953fd, 0xb9e9526a, 0xb7e94f44, 0x5737116, 0xaaac7fcc,
  0x12cc95d2, 0x17cc9db1, 0x244f2e50, 0x284f349c, 0x29e3f28c, 0x4c302762, 0x7db019f8, 0x81c2b733, 0xb7e710ad, 0xbd95f2d1, 0xf3814a16,
]);
export const HINT_NAMES = new Set([
  0x8eb35940, 0x9a74374e, 0x846a002c, 0x788ece84, 0x57ea591f, 0x85cfa2f9,
  0x7692356c, 0x3ace3657,
  0x141d6071, 0x28f4f0a0, 0x99bacf9c, 0x9ef1bca9, 0xbdb9b9b2, 0xbf758862, 0xbf9bc3b0, 0xcee73694, 0xf6fafe3a,
]);

/** An entry's id: in its link on a plain page (to its own page or, without one, to the map); in the popup in the address of its picture and in its menu's links ("report a problem"). */
function entryIds(entry: Element): (string | undefined)[] {
  const link = entry.querySelector('a[href*="/l/"], a[href*="?id="]')?.getAttribute('href');
  if (link) return [/(?:\/l\/|\?id=)([^/?#&]+)/.exec(link)?.[1]];
  const menu = entry.querySelector('a[href*="location-id="]')?.getAttribute('href') ?? '';
  return [/location-id=([^&#]+)/.exec(menu)?.[1], /\/(?:gta6-)?([^/]+)\.\w+$/.exec(entry.querySelector('a.pop-shot')?.getAttribute('href') ?? '')?.[1]];
}

/** An entry whose name or type tells by itself. Its small line is "type, district, found"; a type can hold a comma. */
function tells(type: string, name: string): boolean {
  const parts = type.split(', ');
  return parts.some((_, i) => {
    const t = parts.slice(0, i + 1).join(', ').trim();
    return TELLING_TYPES().has(hash(t)) || TELLING_NAMES().has(hash(`${t}\u0001${name}`));
  });
}

function hints(entry: Element): boolean {
  const shown = entry.querySelector(entry.matches('.pop') ? '.pop-kind bdi' : 'small')?.textContent ?? '';
  if (tells(shown, entry.querySelector(entry.matches('.pop') ? 'h3' : 'bdi')?.textContent?.trim() ?? '')) return true;
  if (entryIds(entry).some((id) => id && (HINT_IDS.has(hash(id)) || TELLING_IDS().has(hash(id))))) return true;
  const name = entry.querySelector(entry.matches('.pop') ? 'h3' : 'bdi')?.textContent?.trim();
  if (!name) return false;
  // A result's small line: "type, district", and "found" after them.
  const where = entry.matches('.result') ? entry.querySelector('small')?.textContent?.split(', ').slice(0, 2).join(', ') : '';
  return HINT_NAMES.has(hash(name)) || HINT_NAMES.has(hash(`${name}|${where}`));
}

/** The categories in the site's sidebar: each row has the category's key, icon and label. */
const CATEGORY = 'label.kind';

/**
 * An entry's category key, told by its icon (the sidebar's icon of that category): a row's picture, or the one beside the popup's
 * category line (whose words are the entry's own type, in the singular, not the sidebar's label). Null when it matches none.
 */
export function entryKind(entry: Element): string | null {
  const icon = (entry.querySelector('.pop-kind img') ?? (entry.matches('.pop') ? null : entry.querySelector('img')))?.getAttribute('src');
  if (!icon) return null;
  for (const c of entry.ownerDocument.querySelectorAll(CATEGORY)) {
    if (c.querySelector('img')?.getAttribute('src') === icon) return c.querySelector('input')?.value || null;
  }
  return null;
}

/** A search suggestion for a category itself: its words are the category's label. */
function isLabel(entry: Element): boolean {
  if (!entry.matches('.result')) return false;
  const words = entry.querySelector('span')?.firstChild?.textContent?.trim();
  return !!words && [...entry.ownerDocument.querySelectorAll(`${CATEGORY} .name`)].some((n) => n.textContent?.trim() === words);
}

/** 'chosen': not covered because the person chose to see its category. */
function judgeEntry(entry: Element, show: SiteShow): boolean | 'chosen' {
  if (hints(entry)) return true;
  if (isLabel(entry)) return false;
  // The quick search also lists what can be done ("Help"), with a sign instead of a picture.
  if (entry.querySelector('.palette-glyph')) return false;
  // A district's popup or suggestion, not an entry's: it goes by its words. (A suggestion drawn before the map is ready has no icon
  // either, but not the district's mark: covered.)
  const line = entry.querySelector('.pop-kind');
  if ((line && !line.querySelector('img')) || (entry.matches('.result') && entry.querySelector('.result-pin'))) return false;
  const src = (entry.querySelector('.pop-kind img') ?? entry.querySelector('img'))?.getAttribute('src') ?? '';
  const pin = PIN.exec(src)?.[1];
  const h = pin === undefined ? undefined : hash(pin);
  // A pin picture shared with a collectible: the entry's own type label tells which; without a readable one it stays covered.
  const byPin = h === undefined ? undefined : SHARED_PINS.has(h) ? (SHARED_KINDS.has(labelKind(entry) ?? '') ? labelKind(entry) : PIN_KINDS.get(h)) : PIN_KINDS.get(h);
  if (byPin) return chosen(byPin, show) ? 'chosen' : covers(byPin, show);
  // An entry with a picture of its own: its type may still name a category.
  const kind = entryKind(entry) ?? (ownPicture(src) ? null : labelKind(entry));
  if (kind === null) return ownPicture(src);
  return chosen(kind, show) ? 'chosen' : covers(kind, show);
}

const PIN = /(?:^|\/)icons\/pins\/([^/]+)\.webp$/;

/**
 * The pin pictures entries of covered categories use, told by a hash of the file name (no name from the game is written here), with the
 * category each stands for. Read before the sidebar: some of these are also another category's sidebar icon (the Easter egg pin is),
 * and one is shared with a kind of collectible, told apart by its type label (SHARED_PINS); covered as an Easter egg without one.
 */
const PIN_KINDS = new Map<number, string>([
  [0x1d5bc683, 'easteregg'], [0x2763c3b4, 'easteregg'], [0x4ebcd397, 'event'], [0x5de6e6e, 'gang'],
  [0x94636d6c, 'safehouse'], [0x0f3ec54c, 'safehouse'], [0x25e490eb, 'other'], [0xc3f4c6ae, 'other'], [0xed99deb0, 'other'],
]);

/** Pin pictures an Easter egg shares with a collectible: the pin alone does not say which. */
const SHARED_PINS = new Set([0x2763c3b4]);

/** The only category a label may move such an entry to; any other label keeps the pin's own (covered) kind. */
const SHARED_KINDS = new Set(['package']);

/**
 * The category an entry's type label names: the words its row, suggestion or popup shows for its type, when they are a sidebar
 * category's name (in the singular or the plural). Null when there is no label or it names none (or more than one).
 */
function labelKind(entry: Element): string | null {
  const popLabel = entry.querySelector('.pop-kind bdi');
  const raw = (popLabel ?? entry.querySelector('small'))?.textContent?.trim().toLowerCase();
  if (!raw) return null;
  // A row's or suggestion's small line is "type, district, found": the first part is the type.
  const first = popLabel ? raw : (raw.split(',')[0] ?? '').trim();
  const found = new Set<string>();
  for (const c of entry.ownerDocument.querySelectorAll(CATEGORY)) {
    const name = c.querySelector('.name')?.textContent?.trim().toLowerCase();
    const key = c.querySelector('input')?.value;
    if (!name || !key) continue;
    if (first === name || first + 's' === name || first === name + 's') found.add(key);
  }
  return found.size === 1 ? ([...found][0] ?? null) : null;
}

export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  return h;
}

/**
 * Whether a picture no category in the sidebar has means "cover". A pin picture of an entry's own does not (the ones covered categories
 * use are in PIN_KINDS). Any other unknown picture does.
 */
const ownPicture = (src: string): boolean => !PIN.test(src);

const chosen = (kind: string | undefined, show: SiteShow): boolean => (kind === 'event' && !!show.events) || (kind === 'easteregg' && !!show.eggs);
const covers = (kind: string, show: SiteShow): boolean => !chosen(kind, show) && (COVERED.has(kind) || SIDE_KEYS.has(hash(kind)) || !READ().has(hash(kind)));

/** The category of a line on a plain page: its page's, or the heading over its list. */
function listedKind(line: Element): string | undefined {
  const path = line.ownerDocument.location?.pathname ?? '';
  const slug = /\/c\/([^/]+)/.exec(path)?.[1];
  if (slug) return pageKind(slug);
  // The index of categories and districts lists no entries (one of its headings is "Other").
  if (path.includes('/browse/')) return undefined;
  let head = line.closest('ul')?.previousElementSibling;
  while (head && !head.matches('h2, ul')) head = head.previousElementSibling;
  const words = head?.matches('h2') ? head.textContent?.trim() ?? '' : '';
  const told = HEADING_KIND.find(([label]) => words.startsWith(label))?.[1] ?? SIDE_HEADS.get(hash((words.split(' ')[0]?.split('\n')[0]?.split('\u00a0')[0] ?? '').toLowerCase()));
  if (told || !words || !/\/d\//.test(path) || !/^en/.test(line.ownerDocument.documentElement.lang)) return told;
  // An English district page: its headings are the categories' names with a count; the page address of one is its name with hyphens.
  const own = words.replace(/\s*\([\d.,\s]*\)$/, '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return READ().has(hash(own)) ? undefined : UNREAD;
}

/** What to do with an entry: `byKind` true covers it for its category, false leaves it to its words. */
export type CoverEntry = (entry: Element, byKind: boolean, words?: string) => void;

/** An entry's words without our own labels in it ("Hidden: story spoiler" would read as story). */
function wordsOf(entry: Element): string {
  if (!entry.querySelector('.gsb-bar')) return entry.textContent ?? '';
  const copy = entry.cloneNode(true) as Element;
  for (const bar of copy.querySelectorAll('.gsb-bar')) bar.replaceWith(' ');
  return copy.textContent ?? '';
}

/** An entry's own page. */
const ENTRY_PAGE = /\/l\/[^/]+/;

/** A guide's own page. */
const GUIDE_PAGE = /\/g\/[^/]+/;

/**
 * What the tab says while an entry's own page is covered (its title is the entry's name). Without the game's name, and written once a
 * page: the title guard may swap it, and writing it back each time would go round for ever.
 */
const PLAIN_TITLE = 'Fan map';
const retitled = new WeakSet<Document>();

/**
 * An entry's own page: name, category, words, and a list of entries nearby. The category is in the trail at the top; without it, or
 * for a covered one, every part is covered. Otherwise its words are judged part by part, and the nearby list, which does not say
 * what its entries are, is covered.
 */
function judgeEntryPage(doc: Document, show: SiteShow, cover: CoverEntry): void {
  const page = doc.querySelector('main');
  if (!page) return;
  const link = page.querySelector('.crumb a[href*="/c/"]')?.getAttribute('href');
  const slug = link ? /\/c\/([^/]+)/.exec(link)?.[1] : undefined;
  const kind = slug ? pageKind(slug) : undefined;
  const id = /\/l\/([^/]+)/.exec(doc.location?.pathname ?? '')?.[1] ?? '';
  const [what] = /^.*(?= in )/.exec(page.querySelector('.kind')?.textContent?.trim() ?? '') ?? [''];
  const whole = !slug || TELLING_IDS().has(hash(id)) || tells(what, page.querySelector('h1')?.textContent?.trim() ?? '') || (!!kind && covers(kind, show)) || HINT_IDS.has(hash(id)) || HINT_NAMES.has(hash(page.querySelector('h1')?.textContent?.trim() ?? ''));
  if (whole && !retitled.has(doc)) {
    retitled.add(doc);
    doc.title = PLAIN_TITLE;
  }
  // An entry the person chose to see goes by its words, like everything else on the page.
  const free = !whole && chosen(kind, show);
  // Part by part: the scanner does not cover a page's whole content box. The trail, the "open on the map" link, the headings and the
  // foot hold no entry's words; our own cover bars sit in the box too.
  for (const part of page.querySelectorAll(':scope > :not(.crumb, footer, a.cta, h2, ul, .gsb-bar)')) if (free || !part.matches(`${PAGE_WORDS}, ${PAGE_PICTURE}`)) cover(part, whole);
  // Facts of its own come before the plain ones, which begin with the category.
  const list = page.querySelector(':scope > dl');
  for (const label of list?.querySelectorAll(':scope > dt') ?? []) {
    if (label.textContent?.trim() === 'Category') break;
    label.setAttribute(FACT, '');
    label.nextElementSibling?.setAttribute(FACT, '');
  }
  page.toggleAttribute(CHOSEN, free);
  if (!free) coverLead([...doc.querySelectorAll(PAGE_WORDS), ...doc.querySelectorAll(PAGE_PICTURE), ...(list?.querySelector(`[${FACT}]`) ? [list] : [])], cover);
  for (const near of page.querySelectorAll(':scope > ul')) cover(near, true);
}

/** One cover for an entry's words and picture, on the first part there is; a part that comes later waits for the same Show. */
function coverLead(parts: Element[], cover: CoverEntry): void {
  const [lead] = parts;
  if (!lead || lead.matches(`[data-gsb][${LEAD}]`) || parts.some((p) => p.hasAttribute('data-gsb-revealed'))) return;
  for (const p of parts) p.toggleAttribute(LEAD, p === lead);
  cover(lead, true);
}

/** One Show opens the whole entry: what else of it has a cover of its own (its picture, near the game's name) is opened with it. */
function openRest(shown: Element, open: (el: Element) => void): void {
  const pop = shown.closest('.pop');
  const part = !pop && ENTRY_PAGE.test(shown.ownerDocument.location?.pathname ?? '') ? shown.closest('main > :not(ul)') : null;
  const all = pop ? [pop] : part ? [...part.parentElement!.querySelectorAll(':scope > :not(ul)')] : [];
  if (!all.some((e) => e.matches('[data-gsb-revealed]') || e.querySelector('[data-gsb-revealed]'))) return;
  for (const e of all) for (const c of [e, ...e.querySelectorAll('[data-gsb]')]) if (c.hasAttribute('data-gsb')) open(c);
}

/** Until the start is done or has failed (settings and list are read first), entries are not shown; the map itself is.
 *  A start that takes very long says so in one line. Returns the release. */
export function holdEntries(doc: Document): () => void {
  // One hold at a time: a start that hangs must not keep hidden what a newer one has finished.
  for (const old of doc.querySelectorAll(`[${HOLD}]`)) old.remove();
  const style = doc.createElement('style');
  style.textContent = 'main, .pop, .guide-steps, details.in-view ul, #results, #palette-results { visibility: hidden !important; }';
  doc.documentElement.append(style);
  style.setAttribute(HOLD, '');
  const line = doc.createElement('div');
  line.setAttribute(HOLD, '');
  line.textContent = TEXT.stillStarting;
  line.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;padding:8px 14px;border-radius:8px;background:#222;color:#fff;font:14px/1.4 sans-serif;pointer-events:none';
  const late = setTimeout(() => { if (style.isConnected) doc.documentElement.append(line); }, 10_000);
  return () => {
    clearTimeout(late);
    line.remove();
    style.remove();
  };
}

export function judgeEntries(root: Document | Element, show: SiteShow, cover: CoverEntry): void {
  const doc = root.nodeType === 9 ? (root as Document) : (root as Element).ownerDocument;
  if (ENTRY_PAGE.test(doc.location?.pathname ?? '')) return judgeEntryPage(doc, show, cover);
  // The quick search repeats the open entry's name as the label of its first group, for screen readers.
  doc.querySelector('.palette-place + .result-group')?.removeAttribute('aria-label');
  const found = new Set<Element>(root.querySelectorAll(ENTRY));
  // A change inside an entry (its words filled in later) judges the whole entry.
  if (root.nodeType === 1) {
    const around = (root as Element).closest(ENTRY);
    if (around) found.add(around);
  }
  for (const entry of found) {
    try {
      if (entry.matches('main li') && !entry.matches('details.in-view li')) {
        // A whole list of a covered category gets one cover, not one a line (some hold hundreds).
        const kind = listedKind(entry);
        const whole = !!kind && covers(kind, show);
        entry.toggleAttribute(CHOSEN, chosen(kind, show));
        // A guide's own page: its steps, each on its own as in the map.
        const step = GUIDE_PAGE.test(entry.ownerDocument.location?.pathname ?? '') && !!entry.closest('ol');
        cover(whole ? entry.parentElement! : entry, whole || step || hints(entry));
      } else {
        const judged = judgeEntry(entry, show);
        cover(entry, judged === true, wordsOf(entry));
        entry.toggleAttribute(CHOSEN, judged === 'chosen');
        if (!judged && entry.matches('.pop:not([data-gsb], [data-gsb-revealed])') && !entry.querySelector(MISSING)) coverLead([...entry.querySelectorAll(POP_WORDS), ...entry.querySelectorAll(POP_PICTURE)], cover);
      }
    } catch (e) {
      // The rest are still judged; the error still reaches the browser.
      queueMicrotask(() => { throw e; });
    }
  }
}

/** Judges the entries there are, then each one as it is added or changes, before it is drawn. Returns the stop. */
export function watchEntries(doc: Document, show: SiteShow, cover: CoverEntry, open: (el: Element) => void = () => {}): () => void {
  const seen = new MutationObserver((records) => {
    const roots = new Set<Element>();
    for (const r of records) {
      if (r.attributeName?.startsWith('data-gsb')) {
        openRest(r.target as Element, open);
        continue;
      }
      // Our own bars and marks change no words.
      if (r.type === 'childList') {
        for (const n of r.addedNodes) {
          const el = n.nodeType === 1 ? (n as Element) : n.parentElement;
          if (el && !el.closest('.gsb-bar')) roots.add(el);
        }
      } else {
        const el = r.target.nodeType === 1 ? (r.target as Element) : r.target.parentElement;
        if (el) roots.add(el);
      }
    }
    for (const el of roots) if (el.isConnected) judgeEntries(el, show, cover);
  });
  const style = doc.createElement('style');
  style.textContent = NO_TIP + HELD;
  doc.documentElement.append(style);
  seen.observe(doc.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['src', 'data-gsb', 'data-gsb-revealed'] });
  judgeEntries(doc, show, cover);
  return () => {
    seen.disconnect();
    style.remove();
  };
}

/**
 * Listed names on a map of the game: an ordinary place name (an area the list did not raise) is what a map is for, and is left out.
 * Story places, places raised because the name gives plot away, and everything that is not an area stay listed.
 * For default settings only: a person who asked for more to be hidden keeps every name.
 */
export function siteTerms(terms: Term[]): Term[] {
  return terms.filter((t) => t.c !== 'map' || t.s === 'context' || kindOf(t) !== 'area' || (t.l ?? 0) >= 2);
}
