/**
 * A fan map of the game: a list of places, each with a category. Entries show in the "in view" list, in search results, in the map's
 * popup, and on the plain pages that list a category's or a district's entries. The map's pins are drawn on a canvas, with no words,
 * but hovering one shows its name in a tip: that tip is never shown. Some categories are story by nature and are covered whole; every other entry is judged
 * by its words, as a sentence of an article about the game is. Told by the site's own markup and category keys only.
 */
import { kindOf, type Term } from '../types';

/** The entries: a row of the list, a result of either search box (the second is the quick one, Ctrl K), the
 *  popup's content, a line of a plain listing page. */
export const ENTRY = 'details.in-view li, #results .result, #palette-results .result, .maplibregl-popup-content .pop, main li';

/**
 * Boxes that repeat an entry's name and are refilled for the next entry, so they cannot be covered and shown entry by entry: the tip
 * over a pin, and the open entry above the quick search's results (its popup says the same).
 */
const NO_TIP = '.maplibregl-popup.tip, .palette-place { display: none !important; }';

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
const pageKind = (slug: string): string | undefined => PAGE_KIND[slug] ?? SIDE_PAGES.get(hash(slug));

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

/** An entry's id: in its link on a plain page, in the address of its picture in the popup. */
function entryId(entry: Element): string | undefined {
  const link = entry.querySelector('a[href*="/l/"]')?.getAttribute('href');
  if (link) return /\/l\/([^/?#]+)/.exec(link)?.[1];
  return /\/(?:gta6-)?([^/]+)\.\w+$/.exec(entry.querySelector('a.pop-shot')?.getAttribute('href') ?? '')?.[1];
}

function hints(entry: Element): boolean {
  const id = entryId(entry);
  if (id && HINT_IDS.has(hash(id))) return true;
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

function coveredWhole(entry: Element, show: SiteShow): boolean {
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
  if (byPin) return covers(byPin, show);
  const kind = entryKind(entry);
  if (kind === null) return ownPicture(src);
  return covers(kind, show);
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

const covers = (kind: string, show: SiteShow): boolean => !((kind === 'event' && show.events) || (kind === 'easteregg' && show.eggs)) && (COVERED.has(kind) || SIDE_KEYS.has(hash(kind)));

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
  return HEADING_KIND.find(([label]) => words.startsWith(label))?.[1] ?? SIDE_HEADS.get(hash((words.split(' ')[0]?.split('\n')[0]?.split('\u00a0')[0] ?? '').toLowerCase()));
}

/** What to do with an entry: `byKind` true covers it for its category, false leaves it to its words. */
export type CoverEntry = (entry: Element, byKind: boolean) => void;

/** An entry's own page. */
const ENTRY_PAGE = /\/l\/[^/]+/;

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
  const whole = !slug || (!!kind && covers(kind, show)) || HINT_IDS.has(hash(id)) || HINT_NAMES.has(hash(page.querySelector('h1')?.textContent?.trim() ?? ''));
  if (whole && !retitled.has(doc)) {
    retitled.add(doc);
    doc.title = PLAIN_TITLE;
  }
  // Part by part: the scanner does not cover a page's whole content box. The trail, the "open on the map" link, the headings and the
  // foot hold no entry's words; our own cover bars sit in the box too.
  for (const part of page.querySelectorAll(':scope > :not(.crumb, footer, a.cta, h2, ul, .gsb-bar)')) cover(part, whole);
  for (const list of page.querySelectorAll(':scope > ul')) cover(list, true);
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
        cover(whole ? entry.parentElement! : entry, whole || hints(entry));
      } else cover(entry, coveredWhole(entry, show));
    } catch (e) {
      // The rest are still judged; the error still reaches the browser.
      queueMicrotask(() => { throw e; });
    }
  }
}

/** Judges the entries there are, then each one as it is added or changes, before it is drawn. Returns the stop. */
export function watchEntries(doc: Document, show: SiteShow, cover: CoverEntry): () => void {
  const seen = new MutationObserver((records) => {
    const roots = new Set<Element>();
    for (const r of records) {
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
  style.textContent = NO_TIP;
  doc.documentElement.append(style);
  seen.observe(doc.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['src'] });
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
