/**
 * What in an article about the game is judged beyond the listed names, and which words of an item count. Generic words of any story only:
 * nothing here is about one game.
 */
import type { Settings } from '../settings';
import type { Term } from '../types';

/**
 * Words that tell who a story is about, how they stand to each other, what it shows or mocks, where it turns or ends, or who plays them:
 * enough alone to cover a sentence of the article. A music act ("electronic duo") is not that. So are a cameo, where the story is set or
 * that its place is made up, how it links to other entries, narrative added later, its humour, its themes and how it paints things.
 */
export const STORY_TALK = /(?<![\p{L}])(?:(?:satire|parody) of|satiri[sz](?:es|ed|ing)|parodie[sd]|parodying|lampoon(?:s|ed|ing)|protagonists?|antagonists?|villains?|(?<!(?:electronic|music|musical|production|DJ|hip[- ]hop|synth) )duo|romance|romantic(?:ally)?|lovers|girlfriend|boyfriend|backstory|back story|(?:male|female) lead|(?:their|romantic|his|her) relationship|(?:the|a) couple(?!\s+of)(?:'s)?|couples?(?!\s+of)|criminals?|woman|men|optional|emotion(?:s|al|ally)?|chapters?|choices?|together|portray(?:s|ed|ing|al)?|love interest|love stor(?:y|ies)|in love|voiced by|voice actor|voice actress|cast as|the voice of|(?:either|both|female|male) (?:(?:playable|lead|main) )?characters?|each (?:(?:playable|lead|main) )?character['’]s|sexual acts?|(?:game['’]s|its) (?:[\p{L}-]+ )?depictions? of|sexism|misogyny|gender politics|(?:game|series)['’]s? satire|point[- ]of[- ]no[- ]return|(?:after|upon|once) (?:(?:completing|finishing|beating)|you(?:['’]ve)? (?:complete|finish|beat)(?:ed|en)?) the (?:main )?(?:story(?:line)?|campaign)|(?:darker|bleaker|grimmer) (?:tone|story|themes?)|moral(?:ly)? (?:complex(?:ity)?|ambigu(?:ity|ous)|gr[ae]y|dilemmas?)|(?:emphasis|focus) on (?:[\p{L}-]+ )?relationships?|character (?:development|arcs?|growth))(?![\p{L}])/iu;
/** Story words added in 0.1.28. Kept apart: a block that was covered whole before them stays covered whole (Scanner.hideSentences). */
const STORY_TALK_MORE = /(?<![\p{L}])(?:(?:game['’]s|its) (?!(?:colou?r|menu|dynamic|desktop|console|music(?:al)?) )(?:[\p{L}-]+ )?themes|(?:game|title)(?:['’]s| is| was| that(?:['’]s| is| was)?)? (?:[\p{L}]+ly )?(?:depict(?:s|ed|ing)|paint(?:s|ed|ing)) (?:[\p{L}'’-]+ ){1,4}?(?:as|like)|(?:appear(?:s|ed|ing)?|cameos?) (?:in (?:the )?game )?as (?:themsel(?:f|ves)|himself|herself)|as (?:non[- ]player|non[- ]playable) characters?|(?:game|series)['’]s? (?:[\p{L}-]+ )?(?:humou?r|comedy)|(?:events|story(?:line)?) and characters of|connections? to the (?:events|story|characters)|standalone stor(?:y|ies)|(?:separate|distinct|same|shared) (?:fictional )?(?:universes?|continuit(?:y|ies))|fictional universes?|fictional(?:i[sz]ed)? (?:version of|city|town|state|country|setting|universe)|(?:game|story|sequel|instal?ment) (?:(?:is|was|will be) )?(?:[\p{L}]+ly )?(?:set in(?! (?:motion|stone|place|order))|takes place in)|set (?:primarily|mainly|mostly|largely|entirely|partly) in|(?:narrative|story(?:line)?) (?:additions?|expansions?|DLC)|(?:discussions?|debates?|speculation) (?:of|about|on|over|surrounding) (?:its|the game['’]s) (?:[\p{L}-]+ )?characters|as (?:(?:players?|you) (?:progress(?:es)?|advances?) (?:through|in|further into) the (?:main )?(?:story(?:line)?|campaign)|the (?:main )?story(?:line)? (?:progresses|advances|unfolds)))(?![\p{L}])/iu;

/** A choice made in a scene, beside a full name (two capitalised words): "choose to stay ... after dealing with Name". Case matters: the person is capitalised. */
const SCENE_CHOICE = /(?<![\p{L}])(?:[Cc]hoose|[Cc]hoosing|chose|[Dd]ecide[sd]?|[Oo]pt(?:s|ed)?) to [\p{L}' -]{3,50}? (?:after|before) (?:dealing with|talking to|speaking (?:to|with)|confronting) \p{Lu}[\p{L}'’-]+ \p{Lu}/u;
/** What a bond between characters decides: "the bond/relationship with ... determines the role". */
const BOND_MECHANIC = /(?<![\p{L}])(?:bond|relationship|friendship|trust)(?:\/(?:bond|relationship|friendship|trust))? (?:with|between) [^.!?]{0,60}?(?:determines?|decides?|affects?|influences?) (?:the |which |what |who )?(?:roles?|scenes?)(?![\p{L}])/iu;
/** The same two questions as 0.1.27 asked them, without the words added since. */
export const earlierStoryTalk = (text: string): boolean => STORY_TALK.test(text);
export const earlierCastCredit = (text: string): boolean => CAST_VERB.test(text) && NAME_WORD.test(text) && CAST_SHAPE.test(text);
export const storyTalk = (text: string): boolean => earlierStoryTalk(text) || STORY_TALK_MORE.test(text) || SCENE_CHOICE.test(text) || BOND_MECHANIC.test(text);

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
export const castCredit = (text: string): boolean => earlierCastCredit(text) || actingEntry(text);

/** A short list entry or table cell, read whole (its names are links: the words arrive in pieces), that is an acting award or nomination. */
export const actingEntry = (text: string): boolean => text.length <= 300 && (ACTING_ENTRY.test(text) || (AWARD_WORD.test(text) && WEAK_ACTING_ENTRY.test(text)));

/**
 * The text of a list entry or table cell, read with a bound: null when it is long, holds a nested entry or list, or has many nodes (a
 * wrapper, not one entry). The whole text is never built first, so a big wrapper is not rebuilt for each of its text nodes.
 */
export const boundedEntryText = (entry: Element, maxLength = 300, maxNodes = 120): string | null => {
  const walker = entry.ownerDocument.createTreeWalker(entry, 0x1 | 0x4);
  let text = '';
  let nodes = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (++nodes > maxNodes) return null;
    if (node.nodeType === 1) {
      if (NESTED_ENTRY.has((node as Element).tagName)) return null;
    } else {
      text += node.nodeValue ?? '';
      if (text.length > maxLength) return null;
    }
  }
  return text;
};

const NESTED_ENTRY = new Set(['LI', 'DD', 'DT', 'TD', 'TH', 'UL', 'OL', 'DL', 'TABLE']);
/** Words of an award or nomination entry: the weaker acting words ("performance", "ensemble") count only beside one of them. */
const AWARD_WORD = /(?<![\p{L}])(?:[Aa]wards?|[Bb]est|[Oo]utstanding|[Nn]ominee|[Nn]ominated|[Nn]omination|[Cc]ategory|[Ww]inner)(?![\p{L}])/u;

/**
 * An award or nomination entry whose category is about acting and that pairs a capitalised name with another in brackets ("... Actor (Name as
 * Name)"). Case matters (no `i` flag, which would let \p{Lu} match lowercase); a masked announced name is a bare ' . '. Awards of other
 * categories, and brackets with no "as" between two names, are not this.
 */
const ACTING_ENTRY = /(?<![\p{L}])(?:[Aa]ctors?|[Aa]ctress(?:es)?|[Pp]erformers?|(?:[Ll]eading|[Ll]ead|[Ss]upporting) [Rr]oles?)(?![\p{L}])[^()]{0,80}\(\s*(?:\p{Lu}[\p{L}'\u2019.-]*|\.)(?:\s+(?:\p{Lu}[\p{L}'\u2019.-]*|\.)){0,3}\s+as\s+(?:\p{Lu}|\.)[^()]{0,60}\)/u;
const WEAK_ACTING_ENTRY = /(?<![\p{L}])(?:[Pp]erformances?|[Ee]nsemble)(?![\p{L}])[^()]{0,80}\(\s*(?:\p{Lu}[\p{L}'\u2019.-]*|\.)(?:\s+(?:\p{Lu}[\p{L}'\u2019.-]*|\.)){0,3}\s+as\s+(?:\p{Lu}|\.)[^()]{0,60}\)/u;

/**
 * Words that tell story in a reference's TITLE only (a headline about "the story", "a character", a partner, a voice in it or what it has to say,
 * how players took an ending, a twist or a death in it, or what its map holds); in the article's prose they are ordinary. The same reaction to a trailer, price or
 * patch is not.
 */
export const TITLE_TALK = /(?<![\p{L}])(?:story(?:line)?|characters?|partners?|relationships?|woman|male|men|co-?stars?|hero|love|actors?|actress(?:es)?|women|husbands?|wife|lends? (?:(?:their|his|her) )?voices? to|on being in|can (?:\p{L}+ ){1,3}in the game|trying to say about|(?:fans?|players?|gamers?|fanbase|internet|everyone)(?: [\p{L}'’]+){0,3} (?:react(?:s|ed|ing)?|reactions?|furious|mad|angry|upset|heartbroken|devastated|shocked|stunned|divided|split|outraged|emotional|crying|in tears|reeling|talking|arguing|obsessed|traumati[sz]ed|gutted|losing it|freaking out|can['’]t get over)(?: (?:about|over|at|to|by|after|with|following|from|on))? (?:[\p{L}'’-]+ ){0,3}(?:(?<!(?:season|beta|trailers?|trailer['’]s|stream|showcase|event|sale) )(?:endings?|finale)|twists?|betrayal|cliffhanger|epilogue|\p{L}+['’]s? death)|needle[- ]drops?|satiri[sz]e)(?![\p{L}])/iu;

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

// Fan-map entries only: a fate said in passing about someone named, or about someone's relative (map text that is not otherwise story).
const NOT_NAME = '(?!(?:The|A|An|All|Any|Some|Every|Each|Enough|Them|Him|Her|It|This|That|These|Those|Your|You|He|She|They|We|If|When|After|Once|Cops?|Police|Enemies|NPCs?|Everyone|Everybody|Anyone|Guards?|Suspects?|Targets?|Witnesses?|Records?|Warrants?|Zone|Switch|Mystery|Break|Order)(?![\\p{L}]))';
const SOMEONE = NOT_NAME + '\\p{Lu}\\p{Ll}[\\p{Ll}\'’-]*';
const DO = '(?:[Kk]ill(?:s|ed|ing)?|[Mm]urder(?:s|ed|ing)?|[Aa]ssassinat(?:e|es|ed|ing)|[Ee]xecut(?:e|es|ed|ing)|[Ss]lay(?:s|ing)?|[Ss]lain|[Aa]rrest(?:s|ed|ing)?|[Jj]ail(?:s|ed|ing)?|[Ii]mprison(?:s|ed|ing)?|[Kk]idnap(?:s|ped|ping)?|[Aa]bduct(?:s|ed|ing)?|[Bb]etray(?:s|ed|ing)?)';
const GONE = '(?:killed|murdered|assassinated|executed|slain|arrested|jailed|imprisoned|kidnapped|abducted|betrayed|shot|stabbed|found dead|dead)';
const DONE = `(?:dies|died|passed\\s+away|(?:is|was)\\s+missing|(?:is|was|gets|got|has\\s+been|had\\s+been|was\\s+later|is\\s+later|later\\s+gets|later\\s+got|has\\s+died|had\\s+died)\\s+${GONE}|(?:has|had)\\s+died|disappear(?:s|ed)|vanish(?:es|ed)|go(?:es|ne)?\\s+missing|went\\s+missing)`;
const FATE_NAME = new RegExp(`(?<![\\p{L}])(?:${DO}\\s+(?:off\\s+)?${SOMEONE}|${SOMEONE}\\s+${DONE}(?![\\p{L}])|${SOMEONE}\\s+(?:was|is|got|gets)\\s+(?:later\\s+)?${GONE}\\s+by(?![\\p{L}])|(?:[Dd]eath|[Mm]urder|[Aa]rrest|[Dd]isappearance)\\s+of\\s+${SOMEONE}|[Tt]he\\s+late\\s+${SOMEONE}|${SOMEONE}['’]s\\s+(?:death|murder|arrest|disappearance|corpse|body(?!\\s+armou?r|\\s+shop)|funeral|grave)(?![\\p{L}]))`, 'u');
const KIN = '(?:(?:grand|step)?(?:father|mother|son|daughter|parent)|dad|mom|mum|brother|sister|sibling|husband|wife|spouse|partner|girlfriend|boyfriend|fianc[eé]e?|uncle|aunt|cousin|nephew|niece|friend|boss)';
const FATE = '(?:dead|deceased|late|slain|murdered|executed|missing|kidnapped|abducted|arrested|jailed|imprisoned|killed|shot|stabbed|assassinated)';
const FATE_KIN = new RegExp(`(?<![\\p{L}])(?:(?:the\\s+)?${FATE}\\s+(?:best\\s+|older\\s+|younger\\s+|little\\s+|big\\s+|twin\\s+|ex-)?${KIN}|${KIN}\\s+(?:is|was|has\\s+been|had\\s+been|gets|got)\\s+(?:later\\s+)?${FATE}|${KIN}\\s+(?:died|passed\\s+away|disappeared|vanished))(?![\\p{L}])`, 'iu');
export const mapFate = (text: string): boolean => FATE_NAME.test(text) || FATE_KIN.test(text);
// A note, recording or file about a named secret; a body (dead, headless...) found within a few words of a video or recording.
const SECRET = new RegExp(`(?<![\\p{L}])(?:[Nn]ote|[Rr]ecording|[Ff]ile|[Dd]ocument|[Ll]etter|[Tt]ape)s?\\s+(?:about|on|of)\\s+(?:the\\s+)?${SOMEONE}(?:\\s+\\p{Lu}\\p{Ll}+)?\\s+(?:secret|plot|conspiracy|affair|scandal|cover-?up)(?![\\p{L}]|\\s+(?:recipe|stash|door|room|spot|location|area|base|menu|sauce|ingredient|weapon|item))`, 'u');
const BODY_VIDEO = /(?<![\p{L}])(?:(?:dead|headless|decapitated|mutilated|tied-up|bound)\s+(?:body|bodies|corpse|corpses)(?![\p{L}])[^.!?]{0,80}?(?<![\p{L}])(?:video|recording)|(?:video|recording)(?![\p{L}])[^.!?]{0,80}?(?<![\p{L}])(?:dead|headless|decapitated|mutilated|tied-up|bound)\s+(?:body|bodies|corpse|corpses))(?![\p{L}])/iu;
export const mapHint = (text: string): boolean => SECRET.test(text) || BODY_VIDEO.test(text);
