/**
 * What in an article about the game is judged beyond the listed names, and which words of an item count. Generic words of any story only:
 * nothing here is about one game.
 */
import type { Settings } from '../settings';
import type { Term } from '../types';

/**
 * Words that tell who a story is about, how they stand to each other, what it shows or mocks, where it turns or ends, or who plays them:
 * enough alone to cover a sentence of the article. A music act ("electronic duo") is not that.
 */
export const STORY_TALK = /(?<![\p{L}])(?:(?:satire|parody) of|satiri[sz](?:es|ed|ing)|parodie[sd]|parodying|lampoon(?:s|ed|ing)|protagonists?|antagonists?|villains?|(?<!(?:electronic|music|musical|production|DJ|hip[- ]hop|synth) )duo|romance|romantic(?:ally)?|lovers|girlfriend|boyfriend|backstory|back story|(?:male|female) lead|(?:their|romantic|his|her) relationship|(?:the|a) couple(?!\s+of)(?:'s)?|couples?(?!\s+of)|criminals?|woman|men|optional|emotion(?:s|al|ally)?|chapters?|choices?|together|portray(?:s|ed|ing|al)?|love interest|love stor(?:y|ies)|in love|voiced by|voice actor|voice actress|cast as|the voice of|(?:either|both|female|male) (?:(?:playable|lead|main) )?characters?|each (?:(?:playable|lead|main) )?character['’]s|sexual acts?|(?:game['’]s|its) (?:[\p{L}-]+ )?depictions? of|sexism|misogyny|gender politics|(?:game|series)['’]s? satire|point[- ]of[- ]no[- ]return|(?:after|upon|once) (?:(?:completing|finishing|beating)|you(?:['’]ve)? (?:complete|finish|beat)(?:ed|en)?) the (?:main )?(?:story(?:line)?|campaign)|(?:darker|bleaker|grimmer) (?:tone|story|themes?)|moral(?:ly)? (?:complex(?:ity)?|ambigu(?:ity|ous)|gr[ae]y|dilemmas?)|(?:emphasis|focus) on (?:[\p{L}-]+ )?relationships?|character (?:development|arcs?|growth))(?![\p{L}])/iu;

export const storyTalk = (text: string): boolean => STORY_TALK.test(text);

/** A casting verb or phrase: who plays whom. */
const CAST_VERB = /(?<![\p{L}])(?:plays|played|playing|portrays|portrayed|portraying|voiced|voices|voicing|cast as|role of|performance as)(?![\p{L}])/iu;
/**
 * The verb beside a capitalised name: "Name plays", "played by Name", "cast as Name", "role of Name". Case matters (no `i` flag): the name is
 * capitalised. "I've played ... hours" is a player's time with a game, not a credit.
 */
const CAST_SHAPE = /(?!(?:I|We)['’]ve played (?:\p{Lu}[\p{L}\p{N}'’-]* ){1,6}for (?:(?:nearly|about|over|almost|around) )?[\d,]+\+? hours\b)\p{Lu}[\p{L}'\u2019-]+ (?:plays|played|playing|voices|voiced|portrays|portrayed)(?![\p{L}])|(?<![\p{L}])(?:played|voiced|portrayed|performed) by \p{Lu}|(?<![\p{L}])(?:cast as|role of|performance as) \p{Lu}|(?<![\p{L}])who (?:plays|played|voices|voiced|portrays|portrayed) \p{Lu}/u;
/** A capitalised word that does not open the sentence: a name. */
const NAME_WORD = /(?<=[\p{Ll}\p{N},;:)] )\p{Lu}[\p{L}'\u2019-]{2,}/u;

/**
 * A sentence that credits a performance: a casting verb and a capitalised name beside it. Judged on the text with the announced names masked,
 * so a credit that holds only a marked lead stays readable (maskNames leaves a bare ' . ' there, not a capitalised word).
 */
export const castCredit = (text: string): boolean => CAST_VERB.test(text) && NAME_WORD.test(text) && CAST_SHAPE.test(text);

/**
 * Words that tell story in a reference's TITLE only (a headline about "the story", "a character", a partner, a voice in it or what it has to say,
 * or how players took an ending, a twist or a death in it); in the article's prose they are ordinary. The same reaction to a trailer, price or
 * patch is not.
 */
export const TITLE_TALK = /(?<![\p{L}])(?:story(?:line)?|characters?|partners?|relationships?|woman|male|men|co-?stars?|hero|love|actors?|actress(?:es)?|women|husbands?|wife|lends? (?:(?:their|his|her) )?voices? to|on being in|can (?:\p{L}+ ){1,3}in the game|trying to say about|(?:fans?|players?|gamers?|fanbase|internet|everyone)(?: [\p{L}'’]+){0,3} (?:react(?:s|ed|ing)?|reactions?|furious|mad|angry|upset|heartbroken|devastated|shocked|stunned|divided|split|outraged|emotional|crying|in tears|reeling|talking|arguing|obsessed|traumati[sz]ed|gutted|losing it|freaking out|can['’]t get over)(?: (?:about|over|at|to|by|after|with|following|from|on))? (?:[\p{L}'’-]+ ){0,3}(?:(?<!(?:season|beta|trailers?|trailer['’]s|stream|showcase|event|sale) )(?:endings?|finale)|twists?|betrayal|cliffhanger|epilogue|\p{L}+['’]s? death))(?![\p{L}])/iu;

/**
 * The names a sentence of the article may keep readable when they are all it holds: the entries the list marks as announced before
 * release (Term.al), and only for a person on the default settings. Anyone who asked for more to be hidden (another level or
 * strictness, other kind settings, a blackout, a word of their own that is part of such a name) keeps them covered.
 */
export function articleRelaxed(s: Settings, defaults: Settings, blackout: boolean): boolean {
  return s.strictness === 'medium' && s.protect === defaults.protect && !blackout
    && s.rareNames === defaults.rareNames && JSON.stringify(s.hintWords) === JSON.stringify(defaults.hintWords)
    && Object.entries(defaults.kindModes).every(([k, v]) => s.kindModes[k as keyof Settings['kindModes']] === v);
}

/** At most this many entries are ever read as the announced names, whatever the list says. */
const AL_MAX = 2;

export function readableNames(terms: readonly Term[], s: Settings, defaults: Settings, blackout: boolean): { full: string[]; first: string[] } {
  const none = { full: [], first: [] };
  if (!articleRelaxed(s, defaults, blackout)) return none;
  const own = s.customWords.map((w) => w.trim().toLowerCase()).filter(Boolean);
  // Fail closed: more than the allowed number of marks, or a mark that is not on a strong lead entry of two or more words, counts for nothing.
  const all = terms.filter((t) => t.al === true);
  if (all.length > AL_MAX || all.some((t) => t.k !== 'lead' || t.s !== 'strong' || !/\s/.test(t.t.trim()))) return none;
  const marked = all.filter((t) => !own.some((w) => t.t.toLowerCase().includes(w)));
  // The first word of a marked name, as a name of its own, unless the person has a word of their own like it or another list entry starts
  // with it (another person of the story bears it): the list's own entry for that first name, of the same kind, is the marked name's.
  const first = new Set<string>();
  for (const t of marked) {
    const word = t.t.trim().split(/\s+/)[0]!;
    const w = word.toLowerCase();
    if (word.length < 3 || own.some((o) => w.includes(o) || o.includes(w))) continue;
    const taken = terms.some((o) => o.al !== true && o.t.toLowerCase().startsWith(w) && !(o.t.toLowerCase() === w && o.k === t.k));
    if (!taken) first.add(word);
  }
  return { full: marked.map((t) => t.t), first: [...first] };
}

/**
 * The other list entries that share a whole word with a readable name (a longer name, a relative, a place named alike, a surname): a sentence
 * that matches one beyond the readable name's own words is covered as before, whatever the name inside it is.
 */
export function nearEntries(terms: readonly Term[], names: { full: readonly string[]; first: readonly string[] }): string[] {
  const mine = new Set([...names.full, ...names.first].map((n) => n.toLowerCase()));
  const words = new Set([...names.full, ...names.first].flatMap((n) => n.toLowerCase().split(/\s+/)).filter((w) => w.length >= 3));
  if (!words.size) return [];
  return terms.filter((t) => t.al !== true && !mine.has(t.t.toLowerCase()) && t.t.toLowerCase().split(/\s+/).some((w) => words.has(w))).map((t) => t.t);
}

/**
 * True when `text` matches one of `entries` somewhere that is not wholly inside one of the readable names (`spans` patterns). Fresh,
 * global patterns each call: a cached pattern would remember where it last matched.
 */
export function beyondNames(text: string, entries: readonly RegExp[], readable: readonly RegExp[]): boolean {
  const own: [number, number][] = [];
  for (const rx of readable) for (const m of text.matchAll(new RegExp(rx.source, 'giu'.replace(/i/, rx.flags.includes('i') ? 'i' : '')))) own.push([m.index!, m.index! + m[0].length]);
  for (const rx of entries) {
    for (const m of text.matchAll(new RegExp(rx.source, 'giu'))) {
      const at: [number, number] = [m.index!, m.index! + m[0].length];
      if (!own.some(([from, to]) => from <= at[0] && at[1] <= to)) return true;
    }
  }
  return false;
}

/** The text without those names, whole words only: what is left is judged, so a first name or surname on its own still counts. */
export function maskNames(text: string, names: readonly RegExp[]): string {
  return names.reduce((t, rx) => t.replace(rx, ' . '), text);
}

/** A first name on its own: capitalised as written, whole word, and not followed by another capitalised word (a different surname). */
export const firstNameRegexes = (names: readonly string[]): RegExp[] =>
  names.map((n) => new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])(?!\\s+\\p{Lu}[\\p{L}'\u2019-]+)`, 'gu'));

export const nameRegexes = (names: readonly string[]): RegExp[] =>
  names.map((n) => new RegExp(`(?<![\\p{L}\\p{N}])${n.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'giu'));

/** A list of references: each entry is judged on its title, never on its authors, outlet or address. */
export const REFERENCE_LIST = '.references, .reflist, .mw-references-wrap';

/**
 * The words an item of the article is judged on: a reference's title and quote (its linked or quoted title, a bracketed translation, and any quotation), else the
 * whole item.
 */
export function itemText(item: Element): string {
  const cite = item.closest(REFERENCE_LIST) ? item.querySelector('cite') : null;
  if (cite) {
    const titles = [...cite.querySelectorAll('a.external, q, .cs1-quote')].map((e) => e.textContent ?? '').filter((t) => !/^\s*(?:doi|isbn|issn|pmid|pmc|arxiv|jstor|oclc|s2cid|bibcode|ssrn|hdl|lccn)\b|^\s*[\d.\-/x:]+\s*$/i.test(t));
    // A quoted title with no link (a printed source).
    for (const m of (cite.textContent ?? '').matchAll(/["“「『«]([^"“”」』»]{3,300})["”」』»]/g)) titles.push(m[1]!);
    // The translation of a foreign title stands in brackets after it, outside the link and the quotes.
    // Only beside a title found above: brackets alone (an edition, a year) would leave an unlinked title unread.
    const kept = (list: string[]) => list.filter((t) => !/^\s*(?:archived|the original)\b/i.test(t));
    const found = kept(titles);
    if (found.join('').trim()) {
      const brackets = [...(cite.textContent ?? '').matchAll(/\[([^[\]]{3,400})\]/g)].map((m) => m[1]!);
      return [...found, ...kept(brackets)].join(' . ');
    }
  }
  return item.textContent ?? '';
}

/** Whether a text holds any word at all (a caption of a picture that has none is empty). */
export const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

/** A picture's own words in the article: its caption and descriptions. */
export function captionText(box: Element): string {
  const holder = box.closest('figure, .thumb, .gallerybox, .infobox td, .infobox th') ?? box;
  const caption = [...holder.querySelectorAll('figcaption, .thumbcaption, .gallerytext, .infobox-caption')].map((e) => e.textContent ?? '');
  const imgs = [...(box.matches('img') ? [box] : []), ...holder.querySelectorAll('img')].map((i) => i.getAttribute('alt') ?? '');
  return [...caption, ...imgs].join(' . ');
}
