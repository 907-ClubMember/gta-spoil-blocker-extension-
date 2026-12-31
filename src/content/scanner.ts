import { ACCOUNT_HOST, accountKey } from '../accounts';
import { addKeys, keysFor, type HideKey, type HiddenTally } from '../hidden';
import { Matcher, labelFor, type Found, type MatchResult } from '../matcher';
import { anchorFor, type Why } from '../reason-settings';
import { SOURCE_SENTENCE, SOURCE_TAG, pickSource, type CoverResult, type Source, type SourceContext } from '../cover-source';
import { BARE_PICTURES, type BlurStrength, type HideMode, type Pictures, type RevealMode } from '../settings';
import { DEBUG_WHY } from '../debug-flag';
import { unwrap, isPublisherChannel, isOfficialStoreHost, OFFICIAL_SITES, TRAILER_WORDS, handleOf, hasOfficialHandles, hasPublisherAccounts, isOfficialChannelLink, isOfficialHandle, isOfficialName, isEngineTool, searchEngine, isPublisherHandle, isResultsPage, isSearchStoreLink, isStoreLink, isStorePage, isYouTube } from '../adapters/official';
import { discordMessageOf, inRedditGiphy, isLibraryGif, libraryLabel, libraryUrls, placeholderFor } from './gifs';
import { GTA as DISCORD_GAME, isGamePlace, readChatPlace } from './discord-context';
import { mightMatch } from './changed-pacer';
import { actingEntry, boundedEntryText, beyondNames, captionText, castCredit, firstNameRegexes, hasWords, itemText, maskNames, nameRegexes, REFERENCE_LIST, earlierCastCredit, earlierStoryTalk, storyTalk, TITLE_TALK, mapFate, mapHint } from './article-words';
import { PROSE, SENTENCE_ATTR, sentences, wrappersIn, wrapSentence } from './sentences';
import { articleBody, besideHeading, mayChangeNotes, mayChangeSections, storyContents, storyNotes, storySections, wholeTables } from './story-article';
import { worldTitle } from './world-titles';
import { ACCESSORIES, EMBED_AUTHOR, LINK_PREVIEW, SOURCE_HOST, embedSource, embedText, embedsIn, isOfficialEmbed, textHash } from './discord-embeds';
import { adapterFor } from '../adapters';
import { channelOf, playerState, playerStep, type PlayerState } from './live-player';
import { TEXT } from '../text';
import { AreaFinder, areaStep, type AreaState } from './removed-areas';

/**
 * A text as a number for a cache of what was read: its length and its hash (textHash), so another text is taken for it only when both
 * match (a hash alone collides one time in about 4 billion; the length alone let every rewrite of the same length through).
 */
const textKey = (t: string): number => t.length * 0x100000000 + textHash(t);

/** How much of a chat row's text tells one message from the next (a row reused for a new one). */
const CHAT_ROW_KEY = 200;
/**
 * The parts of a chat row that change without it holding another message: its time, reactions, "edited" mark and poll counts (Discord). A change there
 * never judges a covered row again (chatRowReused); a row the person showed is judged again.
 */
const CHAT_ROW_NOISE = 'time, [id^="message-reactions-"], [class^="reactions_"], [class*=" reactions_"], [class^="timestamp_"], [class*=" timestamp_"], [class^="edited_"], [class*=" edited_"], '
  // A poll's vote counts and time left.
  + '[class*="poll" i] [class*="vote" i], [class*="poll" i] [class*="timeLeft" i], [class*="poll" i] [class*="footer" i]';
/** A message's own words and pictures in a chat row (Discord), which a shown row is told apart by (chatRowShownKey)... */
const CHAT_ROW_OWN = '[id^="message-content-"], [id^="message-accessories-"]';
/** ...and what is not its own there: the message it replies to, and its thread's summary. */
const CHAT_ROW_OTHER = '[id^="message-reply-context-"], [class^="repliedMessage_"], [class*=" repliedMessage_"], [class*="threadMessageAccessory"], [class*="threadAccessory"]';
/** What a shown chat row holds (chatRowShownKey): its words (a hash of them, but whole for a row with no parts of its own) and pictures. */
interface ShownRowKey { whole: boolean; text: string; pics: string; labels?: string[]; names?: string }
/**
 * Fast chat in a game place (a Discord channel whose server, channel, topic or category names the game, or a stream or video page about
 * the game): a line with one of these is covered out of caution even with no listed name. Elsewhere a chat line needs the name beside it.
 */
const CHAT_PLACE_PHRASES = /\b(?:dies|died|killed|death\s+of|betrays|betrayed|the\s+ending|final\s+mission|the\s+twist|turns\s+out|last\s+mission)\b/i;
/**
 * The rules besides the matcher that text is covered by (CHAT_PLACE_PHRASES), or that make a place about the game (a Discord server named
 * "GTA"): changed text that any can match is read at once (couldCover). Every regular expression constant in the content script and the
 * site rules is one of these or exempt with a reason (text-rules.test.ts).
 */
export const TEXT_RULES: readonly RegExp[] = [CHAT_PLACE_PHRASES, DISCORD_GAME];
/**
 * The scanner's readers of a unit wider than one text, each read by Scanner.readUnits as it reads it: changed text is held only when none
 * of their texts can match (content.ts). Every method that asks the matcher is one of these or exempt with a reason (read-units.test.ts).
 */
export const READ_UNITS = ['checkJoined', 'checkSuggestion', 'checkBio', 'checkName', 'checkNameplate', 'judgeEmbeds', 'spoilerPost'] as const;


const POST_SELECTOR = 'article, [role="article"], li';
/** How many contents of one card judged again and covered again are remembered (rejudge): a site may swap a picture on hide and show. */
const REJUDGED_KEEP = 3;
/**
 * A card judged again and covered again this many times within its window stays covered, whatever changes in it, until the window has
 * passed (rejudge): a site that answers each cover with new content (a new picture each time) would otherwise keep it coming off and going
 * back on. It is judged once more when the window ends. The window starts at REJUDGE_WINDOW_MS and doubles each time the same card fills
 * it again, up to REJUDGE_WINDOW_MAX_MS.
 */
const REJUDGE_MAX = 5;
const REJUDGE_WINDOW_MS = 2000;
const REJUDGE_WINDOW_MAX_MS = 60_000;
/** A post/card longer than this is probably a whole article page, so hide just the matching paragraph. */
const MAX_POST_CHARS = 1500;
/** The covers an official store page, result, card or post is let through for: the announced leads, not a name that hides alone or a spoiler word. */
/** The reasons that come from a block's words: in an article about the game they are applied sentence by sentence (hideSentences). */
const SENTENCE_WHY: ReadonlySet<Why> = new Set<Why>(['alone', 'mention', 'page', 'two-names', 'hint', 'spoiler-word', 'heading']);
const STORE_WHY: ReadonlySet<Why> = new Set<Why>(['mention', 'page', 'two-names', 'hint', 'near-game', 'media', 'heading', 'reply']);
/** A media duration that is a real video length. A live player has Infinity, NaN, or a huge finite stand-in (the IVS player on Twitch and Kick: about 2^30 s). */
function isRecorded(d: number): boolean {
  return Number.isFinite(d) && d < 1e8;
}
/** The real player among a root's videos (a live page can hold small preview clips too): the largest on screen, a playing one on a tie, else the first. */
function playerIn(root: Element): HTMLVideoElement | null {
  let best: HTMLVideoElement | null = null;
  let area = -1;
  for (const v of root.querySelectorAll('video')) {
    const r = v.getBoundingClientRect();
    const a = r.width * r.height;
    if (a > area || (a === area && best?.paused && !v.paused)) { best = v; area = a; }
  }
  return best;
}
/** Splits a glued name at its capitals and at letter-digit edges: "@ZorblaxQuuxDiesInZZG9" -> "Zorblax Quux Dies In ZZ G 9" (the @ is dropped). */
export function unglue(text: string): string {
  return text.replace(/@/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([A-Za-z])([0-9])/g, '$1 $2');
}
/** `text` with every copy of each query taken out (any case, any run of spaces between its words): only the words around the query are left. */
export function withoutQuery(text: string, queries: readonly string[]): string {
  let out = text;
  for (const q of queries) {
    const words = q.trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (words.length) out = out.replace(new RegExp(words.join('\\s+'), 'giu'), ' ');
  }
  return out;
}
/** `text` without any of the words of `typed` (any case, whole words): what a search suggestion adds to what was typed. */
export function withoutWords(text: string, typed: string): string {
  const words = new Set(typed.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  return text.split(/([^\p{L}\p{N}]+)/u).filter((w) => !words.has(w.toLowerCase())).join('');
}
const THREAD_HEADING = 'h1, h2, h3, [role="heading"]';
const BLOCK_SELECTOR = 'article, [role="article"], li, p, h1, h2, h3, h4, h5, h6, blockquote, td, dd, figure';
/** Blocks that can hold a whole article's worth of other content, so they are hidden only when short. */
const BIG_BLOCK_SELECTOR = 'article, [role="article"], li, td, dd';
const SMALL_BOX_SELECTOR = 'div, section, aside, tr, dl';
/** Fields a person types in or picks from: never covered with the box around them (keepRows). */
/** A search result's linked title: what tells a result apart from a panel's own sections (cardFor, panelSplit). */
const RESULT_TITLE = 'a h3, h3 a, a [role="heading"]';
const FIELD_SELECTOR = 'textarea, select, input:not([type="hidden"]), [contenteditable="true"], [contenteditable=""], [role="textbox"], [role="tab"]';
/** A unit of a block of units (ScanOptions.subCards): a block element with at least this many characters of words. */
const UNIT_TAGS = new Set(['DIV', 'LI', 'ARTICLE', 'A', 'G-INNER-CARD', 'G-CARD']);
const UNIT_MIN_CHARS = 10;
const UNIT_CONTROL = 'a[href], img, [role="button"], [aria-expanded]';
/**
 * A profile picture or community icon (author rows, moderator lists, comment headers): never covered for being near the game, whatever its
 * file's size; only its own label can cover it (0.1.8 report: a game community's moderator list). The box around it, its link to a
 * person or community, or the file's own name says so.
 */
const AVATAR_SELECTOR = '[avatar], .avatar, [class*="avatar" i], [data-testid*="avatar" i], shreddit-subreddit-icon, a[href^="/user/"]:not([href*="/comments/"]), a[href^="/u/"]:not([href*="/comments/"]), a[href*="reddit.com/user/"]:not([href*="/comments/"]), a[href^="/r/"]:not([href*="/comments/"], [href*="/wiki/"])';
/** Reddit's own profile and community icon files (256 px files drawn at 24-40 px). */
const AVATAR_FILE = /^https:\/\/(?:styles\.redditmedia\.com|www\.redditstatic\.com|i\.redd\.it\/snoovatar)\/.*(?:profileIcon|communityIcon|avatar|snoovatar)/i;
/** A promoted post (an ad): judged on its own words only, never on the page's (0.1.8 report: an ad's picture covered in a game community). */
// YouTube's (0.1.10 report: a "Sponsored" video ad on a channel page about the game): in-feed, promoted, masthead, display and companion ads.
const AD_SELECTOR = 'shreddit-ad-post, shreddit-post[promoted], .thing.promotedlink, .thing.promoted, ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-sparkles-web-renderer, ytd-promoted-sparkles-text-search-renderer, ytd-promoted-video-renderer, ytd-display-ad-renderer, ytd-video-masthead-ad-v3-renderer, ytd-banner-promo-renderer, ytd-companion-slot-renderer, ytd-action-companion-ad-renderer, ytd-search-pyv-renderer';
/** A page's own controls: words in them are covered at the smallest piece (CONTROL_PIECE), never the whole menu, bar or button row (0.1.8). */
const CONTROL_SELECTOR = 'nav, [role="navigation"], [role="tablist"], [role="menu"], [role="menubar"], [role="toolbar"], button, label, [role="tab"], [role="menuitem"]';
/** The entry of a control (a tab, a menu entry, a button): covered whole before the link inside it. */
const CONTROL_ENTRY = 'li, button, label, [role="tab"], [role="menuitem"]';
const CONTROL_PIECE = 'a, li, button, label, [role="tab"], [role="menuitem"], h1, h2, h3, h4, h5, h6';
/** Smallest units whose text is read as one piece, so a name split by bold or link markup is still caught. */
const JOIN_SELECTOR = 'p, li, h1, h2, h3, h4, h5, h6, a, blockquote, td, dd, figcaption';
/** How far up from a video's cover the decorative copy of its picture is looked for (layerPair): 7 on Instagram's reels. */
const LAYER_DEPTH = 10;
const BAR_ACTS = new WeakMap<Element, Record<string, (e: Event) => void>>();
const GUARDED = new WeakSet<Window>();
/**
 * A click on one of our bars is ours alone, and the page's own handlers must not see it: Facebook's photo viewer closes on a
 * click (or mousedown) that is not on its media, with handlers on the window in the capture phase, ahead of the bar. So the window
 * takes these events first, from the start of the page (before the page's scripts add theirs): for a bar it runs the bar's own
 * action and stops the event there. It does nothing for anything else.
 */
export function guardBars(doc: Document): void {
  const win = doc.defaultView;
  if (!win || GUARDED.has(win)) return;
  GUARDED.add(win);
  // Which bar each kind of release is owed to: the one its press landed on. A drag that ends over a bar (a seek bar, a swiped
  // carousel, a text selection) is the page's own, so a release is stopped only when its press was on that bar.
  // Each press is kept by its pointer (or finger), so a second finger does not take the first one's place.
  const pressed = new Map<string, Element | null>();
  let swallowUntil = 0;
  // The label the pointer last went down on (a `click` is no release of RELEASES: see below).
  let down: Element | undefined;
  // The releases owed to presses stopped on a cover (see below), by kind and pointer.
  const eaten = new Set<string>();
  const idsOf = (e: Event): string[] => {
    const t = (e as TouchEvent).changedTouches;
    if (t && t.length) return [...t].map((x) => String(x.identifier));
    const id = (e as PointerEvent).pointerId;
    return [id === undefined ? '' : String(id)];
  };
  const guard = (e: Event) => {
    let bar: Element | undefined;
    let acts: Record<string, (e: Event) => void> | undefined;
    for (const n of e.composedPath()) if ((acts = BAR_ACTS.get(n as Element))) { bar = n as Element; break; }
    let layered = false;
    if (!bar && doc.documentElement.hasAttribute(LAYERS_ATTR)) {
      bar = barUnderLayer(doc, e);
      layered = !!bar;
      acts = bar && BAR_ACTS.get(bar);
    }
    if (e.type === 'pointerdown') down = bar;
    // Under a layer the browser's click lands on the layer even when the press began away from the label: a drag onto a label is no press.
    if (layered && e.type === 'click' && down !== bar) return;
    const press = PRESS_TO_RELEASE[e.type];
    const ids = idsOf(e);
    if (press) {
      // Only a new pointer or key starts over: the compatibility mouse events after a tap are part of the same press.
      if (e.type === 'pointerdown' || e.type === 'keydown') swallowUntil = 0;
      for (const id of ids) bar ? pressed.set(press + ':' + id, bar) : pressed.delete(press + ':' + id);
    }
    // A cancelled touch (a swipe) on a label under a layer has no point to find the label by, and the label hears nothing: its hold ends here.
    if ((e.type === 'pointercancel' || e.type === 'touchcancel') && doc.documentElement.hasAttribute(LAYERS_ATTR)) for (const id of ids) { const o = pressed.get('pointerup:' + id); if (o && o !== bar) BAR_ACTS.get(o)?.pointercancel?.(e); }
    if (e.type === 'pointercancel' || e.type === 'touchcancel') for (const id of ids) { for (const k of ['pointerup:', 'touchend:']) { pressed.delete(k + id); eaten.delete(k + id); } }
    const release = RELEASES.has(e.type);
    let mine = true;
    let gone = false;
    let owners: (Element | null)[] = [];
    if (release) {
      owners = ids.map((id) => pressed.get(e.type + ':' + id) ?? null);
      mine = !!bar && owners.every((o) => o === bar);
      // The press was on a bar the page took away before the release: the release and the click that follows are ours too.
      gone = !e.type.startsWith('key') && owners.some((o) => !!o && !o.isConnected);
      for (const id of ids) pressed.delete(e.type + ':' + id);
      // A label under a layer gets no pointerleave: a hold on it ends on a release anywhere.
      if (doc.documentElement.hasAttribute(LAYERS_ATTR)) for (const o of owners) if (o && o !== bar && o.isConnected) BAR_ACTS.get(o)?.[e.type]?.(e);
    }
    if (gone) {
      // A hold that ends with its bar gone still ends the peek.
      for (const o of owners) if (o && !o.isConnected) BAR_ACTS.get(o)?.[e.type]?.(e);
      swallowUntil = Date.now() + 500;
      e.stopImmediatePropagation();
      return;
    }
    if ((e.type === 'click' || e.type === 'mousedown' || e.type === 'mouseup') && swallowUntil > Date.now()) {
      if (e.type === 'click') swallowUntil = 0;
      e.stopImmediatePropagation();
      e.preventDefault();
      return;
    }
    // On a site whose pictures sit in its own buttons (Instagram: a double-click likes the post), a click that lands on a blurred cover goes
    // no further: only its bar shows it. A cover is inert and takes no pointer events, so the event is aimed at what holds it (or at a
    // see-through layer the site lays over the picture): the point is looked up among the covers inside the control around the target.
    // A release is stopped only when its press was (a drag that started elsewhere and ends over a cover is the page's own).
    // On every site, a link that opens the picture itself (an old-Reddit thumbnail to i.redd.it) would show it uncovered: a press on a
    // cover in one goes no further either; so does one on a covered post thumbnail's own link (THUMB_LINK_ATTR, whatever it opens). Another
    // link to a post or a page opens it as it would anyway (the cover's bar shows the picture).
    const t = e.composedPath()[0];
    const a = !bar && !release && t instanceof Element ? t.closest('a[href]') : null;
    const picLink = !!a && (a.hasAttribute(THUMB_LINK_ATTR) || opensPicture(a));
    if (!bar && (doc.documentElement.hasAttribute(EAT_ATTR) || picLink || (release && eaten.size > 0))) {
      let eat = false;
      if (release) eat = ids.some((id) => eaten.delete(e.type + ':' + id));
      // A click from the keyboard (Enter on the focused link: detail 0) has no point: the link's own content decides.
      else if (picLink && e.type === 'click' && (e as MouseEvent).detail === 0) eat = holdsCover(a!);
      else if (EATS.has(e.type)) eat = t instanceof Element && onCover(t, e);
      if (eat) {
        if (press) for (const id of ids) eaten.add(press + ':' + id);
        e.stopImmediatePropagation();
        if (e.cancelable && e.type !== 'touchstart') e.preventDefault();
        return;
      }
    }
    if (!bar || !acts || (e.type.startsWith('key') && !isActKey(e))) return;
    if (!mine) {
      // Hold mode ends a peek on any release over its bar; the page still gets the event.
      if (!e.type.startsWith('key')) acts[e.type]?.(e);
      return;
    }
    e.stopImmediatePropagation();
    acts[e.type]?.(e);
  };
  for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'auxclick', 'dblclick', 'touchstart', 'touchend', 'touchcancel', 'pointercancel', 'keydown', 'keyup']) win.addEventListener(t, guard, true);
}
/** On the root when blurred covers take their own clicks (Adapter `swallowClicks`). */
export const EAT_ATTR = 'data-gsb-eat';
/** On the root where a site's click layer can lie over a label (Adapter `clickLayers`, `videoLayers`). */
const LAYERS_ATTR = 'data-gsb-layers';
/**
 * Our label under such a layer, at the point of a press (a trusted press with the left button, the layer first in the stack above the label):
 * only when the layer lies at least 85% inside what the label covers and that is at most 1.6 times the layer's area, never a menu or a
 * dialog of the page's over it. A layer or unit with no area is refused. With a selector on the root, the unit must match it.
 */
function barUnderLayer(doc: Document, e: Event): Element | undefined {
  const { clientX: x, clientY: y } = e as MouseEvent;
  if (!e.isTrusted || x === undefined || (!x && !y) || typeof doc.elementsFromPoint !== 'function') return;
  const at = doc.elementsFromPoint(x, y);
  const bar = at.find((n) => BAR_ACTS.has(n));
  const unit = bar?.nextElementSibling;
  if (!unit || at[0] === bar || (e as MouseEvent).button > 0) return;
  // A selector on the root: only those pictures (Reddit's thumbnails). Elsewhere a site's own control could pass for a layer.
  const only = doc.documentElement.getAttribute(LAYERS_ATTR);
  if (only && !unit.closest(only)) return;
  const top = at[0]!.getBoundingClientRect();
  const u = unit.getBoundingClientRect();
  const shared = Math.max(0, Math.min(top.right, u.right) - Math.max(top.left, u.left)) * Math.max(0, Math.min(top.bottom, u.bottom) - Math.max(top.top, u.top));
  // The layer is mostly inside what the label covers. That one may be drawn a little larger than the layer (a blurred copy of the picture,
  // scaled up behind it), never much: then it is a bigger thing under a menu or a panel of the page's.
  if (!u.width || !u.height || !top.width || !top.height || shared < 0.85 * top.width * top.height) return;
  return u.width * u.height <= 1.6 * top.width * top.height ? bar : undefined;
}
/** On the link of a post thumbnail we covered (Adapter `thumbs`): a press on the cover there goes no further. Only a press on a cover is ever stopped, so a left-over mark does nothing. */
export const THUMB_LINK_ATTR = 'data-gsb-thumb';
/** On the page's root while the pointer is on a covered card: the site's hover player (PlayerLayers.preview) is hidden. */
const HOVER_ATTR = 'data-gsb-hover-covered';
/** Hosts that serve only pictures and videos (Reddit's uploads and previews, Imgur). Keep in step with scripts/qa/cover-quality-page.js. */
const PICTURE_HOSTS = new Set(['i.redd.it', 'v.redd.it', 'preview.redd.it', 'external-preview.redd.it', 'i.imgur.com']);
/** A link whose address is a picture or video file, or on a host that serves only those: following it shows the media itself. */
export const opensPicture = (a: Element | null): boolean => {
  const href = a?.getAttribute('href');
  if (!href) return false;
  try {
    const u = new URL(href, a!.ownerDocument.baseURI);
    return (u.protocol === 'https:' || u.protocol === 'http:') && (PICTURE_HOSTS.has(u.hostname.toLowerCase()) || /\.(?:jpe?g|png|gif|gifv|webp|avif|bmp|mp4|webm)$/i.test(u.pathname));
  } catch {
    return false;
  }
};
/** Presses and clicks looked at on a cover (their releases follow their presses). */
const EATS = new Set(['pointerdown', 'mousedown', 'touchstart', 'click', 'auxclick', 'dblclick']);
/** The site's own controls: a click is looked up from the one around its target. */
const CONTROL = 'a, button, [role="button"], [role="link"]';
/**
 * Does the event's point lie on a blurred cover (any kind: a post, its comments covered with it, a part held) inside the site control around
 * the target, or around the target itself (not one shown for a peek)? A control of its own laid over a picture (a carousel arrow) holds
 * no cover, so its clicks pass.
 */
/** Is the link covered, or does it hold a blurred cover (not one shown for a peek)? For a click with no point (from the keyboard). */
const holdsCover = (a: Element): boolean => {
  const covers = COVERS('blur');
  const own = a.closest(covers);
  return [...(own ? [own] : []), ...a.querySelectorAll(covers)].some((c) => !c.closest('[data-gsb-peek]'));
};
const onCover = (t: Element, e: Event): boolean => {
  if (t === t.ownerDocument.documentElement || t === t.ownerDocument.body) return false;
  const p = (e as TouchEvent).changedTouches?.[0] ?? (e as MouseEvent);
  const x = p.clientX, y = p.clientY;
  if (typeof x !== 'number' || typeof y !== 'number') return false;
  const covers = COVERS('blur');
  const own = t.closest(covers);
  const root = t.closest(CONTROL) ?? t;
  for (const c of own ? [own] : root.querySelectorAll(covers)) {
    if (c.closest('[data-gsb-peek]')) continue;
    const r = c.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
  }
  return false;
};
const PRESS_TO_RELEASE: Record<string, string> = { pointerdown: 'pointerup', mousedown: 'mouseup', touchstart: 'touchend', keydown: 'keyup' };
const RELEASES = new Set(Object.values(PRESS_TO_RELEASE));

/** Enter or Space on a bar. */
const isActKey = (e: Event): boolean => (e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ';
/** Not covered when a dialog is: nothing to see. */
const DIALOG_SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK']);
/** A dialog's content is not stepped into past these: they are covered as they are. */
const DIALOG_LEAF = new Set(['SVG', 'IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'PRE', 'IFRAME', 'AUDIO', 'TEXTAREA', 'INPUT', 'SELECT']);
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'CODE', 'PRE', 'SVG']);
/** The nearest enclosing blocks whose heading can name the game for what sits under it. */
const SECTION_SELECTOR = 'section, article, aside, [role="region"], li, [role="listitem"]';
const HEADING_SELECTOR = 'h1, h2, h3, h4, [role="heading"]';
const HEADING_BLOCKS = 3;
const HEADING_READ_CHARS = 300;
/** A block longer than this, or holding more blocks than this, is a page wrapper and not a section. */
const SECTION_MAX_CHARS = 6000;
const SECTION_MAX_BLOCKS = 40;
const STYLE_ID = 'gsb-style';
const HIDDEN = '[data-gsb], [data-gsb-revealed], .gsb-bar';

/**
 * What is covered when something is hidden in `mode`. Normally the element itself. A comment hidden
 * "own content only" (data-gsb-own) instead covers each of its children except the way down to its
 * replies: the wrappers on that way carry data-gsb-in=<mode> and cover their other children in turn,
 * and a reply or reply area carries data-gsb-in="keep". Anything unmarked stays covered, so content
 * that arrives late inside the comment is hidden without any script having to notice it.
 * A post covered with its header and action rows in view (data-gsb-keep, see ScanOptions.keepParts) covers each child but those
 * (data-gsb-kept) in the same way; a row deeper in the card has the wrappers on its way marked data-gsb-via, which cover their other children.
 * data-gsb-hold=<mode> keeps an old cover on while a restart rescans with a new list or settings (content.ts holdCovers).
 */
export const COVERS = (mode: HideMode): string =>
  `[data-gsb="${mode}"]:not([data-gsb-own],[data-gsb-keep]),[data-gsb="${mode}"][data-gsb-own]>:not([data-gsb-in],.gsb-bar),[data-gsb="${mode}"][data-gsb-keep]>:not([data-gsb-kept],[data-gsb-via],.gsb-bar),[data-gsb="${mode}"][data-gsb-keep] [data-gsb-via]>:not([data-gsb-kept],[data-gsb-via],.gsb-bar),[data-gsb-in="${mode}"]>:not([data-gsb-in],.gsb-bar),[data-gsb-under="${mode}"],[data-gsb-hold="${mode}"]`;

/** On an open top-layer element inside a cover (a modal dialog, an open popover, the fullscreen element): that cover's mode (syncTop). */
const TOP_ATTR = 'data-gsb-top';
/**
 * On the cover holding an open modal (syncTop): blur, it carries no reader marks (the modal makes the rest of the page inert, and the
 * modal's own content is marked instead); collapsed or removed, it is drawn as a box of no size so the modal can show.
 */
const TOP_HOLD = 'data-gsb-tophold';

const BLUR_CSS: Record<BlurStrength, string> = {
  light: 'filter:blur(6px)',
  medium: 'filter:blur(14px)',
  heavy: 'filter:blur(32px)',
  solid: 'filter:brightness(0)!important;box-shadow:inset 0 0 0 100000px #000', // a plain dark box: black text on a clear background would stay readable without its own fill. A shadow, so that peeking can lift it and leave the site's own background alone
};

/** In every rule that hides: a page's own `transition: all .3s` would else fade the cover in (or, for a box taken away, let it wait). */
const NOW = 'transition:none!important;';

/** A held label shows its element and what is in it, except a reply inside it that is hidden on its own. */
const PEEK = '[data-gsb-peek]'.repeat(4);
/**
 * Added to every rule that puts the blur on or takes it off (known issue #13): it counts as three ids, so a page or user style rule with
 * an id or a few classes and !important (`#card{filter:none!important}`) no longer lifts a cover; one needs four ids to win. Each rule
 * that lifts a cover (peek, the top-layer bar) carries it too, and so still outranks the cover rule it lifts (peek ties it and wins by
 * coming later). Three different ids: no element has all three, so `:not` never drops an element (one repeated id would drop an element
 * carrying it).
 */
const BOOST = ':not(#gsb-a#gsb-b#gsb-c)';
const peeked = (el: Element): boolean => {
  const p = el.closest('[data-gsb-peek]');
  const c = el.closest('[data-gsb]');
  return !!p && !(c && c !== p && p.contains(c));
};

/** The page's stylesheet for covers. The peek rule (four equal attributes and BOOST) is as strong as the blur cover rule (which counts as its
 *  strongest selector, inside :is) and comes after it, so it wins. */
/**
 * Picture layers a site lays over its player as siblings of the video (YouTube's poster when autoplay is off, its end-screen
 * tiles): a cover on the video alone left them in plain view under its label. They are covered whenever the player's video is
 * (held through a restart too), and come out with it when it is shown or peeked. Only the pictures: the buttons stay pressable.
 */
export interface PlayerLayers {
  player: string;
  layers: string;
  /** The player's big play button: a press of the person's on it over a covered video shows and plays it, like the label and then play. */
  play?: string;
  /**
   * The site's hover player, mounted once in the page and laid over the card under the pointer (YouTube's inline preview): hidden while
   * the pointer is on a covered card (onHover), so a covered thumbnail does not play in plain view.
   */
  preview?: string;
}
const layersCss = (pl: PlayerLayers | undefined, blur: BlurStrength): string => {
  if (!pl) return '';
  const rule = (m: HideMode, css: string) => {
    const on = `:is([data-gsb="${m}"]:not([data-gsb-peek]),[data-gsb-hold="${m}"])`;
    return `:is(${pl.player}):is(:has(video${on}),:has(${on} video)) :is(${pl.layers})${m === 'blur' ? BOOST : ''}{${css}}`;
  };
  return `${rule('blur', `${NOW}${BLUR_CSS[blur]}!important;clip-path:inset(0)!important;pointer-events:none!important`)}
${rule('collapse', `${NOW}display:none!important`)}
${rule('remove', `${NOW}display:none!important`)}
${pl.preview ? `${pl.preview.split(',').map((p) => `html[${HOVER_ATTR}] ${p.trim()}`).join(',')}{${NOW}visibility:hidden!important;opacity:0!important}` : ''}
`;
};

export const cssFor = (blur: BlurStrength = 'medium', layers?: PlayerLayers): string => `
/* A covered nameplate (an inline author link, see checkNameplate) is collapsed: its short label stands in the line where the name was. */
.gsb-bar[data-gsb-name]{display:inline-block!important;margin:0 2px!important;max-width:14em;vertical-align:baseline}
:is(${COVERS('blur')})${BOOST}{${NOW}${BLUR_CSS[blur]}!important;clip-path:inset(0)!important;user-select:none!important;pointer-events:none!important}
/* Nothing inside a blurred cover takes a click (a player's own buttons set pointer-events:auto); the label is a sibling. No pointer also
   means no hover tooltip (a title with the name): the same under a comment covered own-content-only, its wrappers' children, and a covered main post. */
[data-gsb="blur"]:not([data-gsb-own],[data-gsb-keep]) *,[data-gsb="blur"][data-gsb-own]>:not([data-gsb-in],.gsb-bar) *,[data-gsb-in="blur"]>:not([data-gsb-in],.gsb-bar) *,[data-gsb-under="blur"] *,[data-gsb-hold="blur"] *,[data-gsb="blur"][data-gsb-keep]>:not([data-gsb-kept],[data-gsb-via]) *,[data-gsb="blur"][data-gsb-keep] [data-gsb-via]>:not([data-gsb-kept],[data-gsb-via]) *{pointer-events:none!important}
${COVERS('collapse')},${COVERS('remove')}{${NOW}display:none!important}
.gsb-bar{all:initial;display:block;flex:none;align-self:flex-start;min-width:max-content;position:relative;z-index:2147483647;box-sizing:border-box;margin:6px 0 2px;padding:3px 10px;font:500 12px/1.4 system-ui,sans-serif;
 color:#fff;background:#23262a;border:0;border-radius:999px;cursor:pointer;text-align:left;user-select:none}
.gsb-bar:hover{background:#3a3f45}
.gsb-bar[data-gsb-held]::after{content:" · paused until you press"}
.gsb-bar[data-gsb-stacked]{display:none!important}
.gsb-tip{all:initial;position:fixed;z-index:2147483647;display:flex;gap:8px;align-items:center;box-sizing:border-box;padding:3px 10px;border-radius:999px;background:#23262a;color:#fff;font:500 12px/1.4 system-ui,sans-serif;white-space:nowrap}
.gsb-tip[popover]:not(:popover-open){display:none}
.gsb-tip:popover-open{display:flex}
.gsb-tip::before{content:attr(data-reason)}
.gsb-tip .gsb-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.gsb-change{all:initial;cursor:pointer;color:#9cc4ff;font:600 12px/1.4 system-ui,sans-serif;text-decoration:underline}
.gsb-change:focus-visible{outline:2px solid #fff;outline-offset:2px}
.gsb-bar[data-gsb-icon]:is(:hover,:focus-visible)::after{content:attr(aria-label);position:absolute;left:26px;top:-1px;white-space:nowrap;padding:3px 10px;border-radius:999px;background:#23262a;color:#fff;font:500 12px/1.4 system-ui,sans-serif;pointer-events:none}
.gsb-bar[data-gsb-icon][data-gsb-tipped]::after{content:none}
.gsb-bar[data-gsb-short]{min-width:0;margin:0;padding:2px 8px;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:6px;opacity:.92}
.gsb-bar[data-gsb-line]{margin:2px 0;padding:2px 8px;font-size:11px;font-weight:500;opacity:.8}
.gsb-bar[data-gsb-icon]{width:20px;height:20px;min-width:0;margin:2px 0;padding:0;border-radius:50%;font-size:0;opacity:1;overflow:visible;
 background:#23262a url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23fff' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z'/%3E%3Ccircle cx='12' cy='12' r='3'/%3E%3Cpath d='M4 4l16 16'/%3E%3C/svg%3E") center/14px no-repeat}
${PEEK}${BOOST},${PEEK} :not(${PEEK} [data-gsb],${PEEK} [data-gsb] *)${BOOST}{filter:none!important;clip-path:none!important;pointer-events:auto!important${blur === 'solid' ? ';box-shadow:none!important' : ''}}
${layersCss(layers, blur)}
/* An open top-layer element inside a cover (syncTop): no ancestor's filter or display reaches the top layer. Blurred, it gets a cover of
   its own. Collapsed or removed, the cover holding a modal one is drawn as a box of no size, so the modal (which blocks the page) can
   show its bar, nothing else. The bar is a top-layer box of its own (a filter on the element would blur a child). */
/* The element itself is hidden (visibility): a reader gets neither its name (aria-labelledby to its own words) nor words put straight
   into it, which no mark can reach. Blurred, what it holds is still drawn under its blur (hidden from readers by syncReaders). */
[${TOP_ATTR}]{${NOW}visibility:hidden!important}
[${TOP_ATTR}="blur"]>*{visibility:visible!important}
[${TOP_ATTR}="blur"]${BOOST}{${NOW}${BLUR_CSS[blur]}!important;clip-path:inset(0)!important;user-select:none!important;pointer-events:none!important}
${`[${TOP_HOLD}="collapse"]`.repeat(4)},${`[${TOP_HOLD}="remove"]`.repeat(4)}{display:block!important;position:fixed!important;left:0!important;top:0!important;width:0!important;height:0!important;min-width:0!important;min-height:0!important;margin:0!important;padding:0!important;border:0!important;overflow:hidden!important;visibility:hidden!important;contain:strict!important}
:is([${TOP_ATTR}="collapse"],[${TOP_ATTR}="remove"]){min-width:16em!important;min-height:3em!important}
:is([${TOP_ATTR}="collapse"],[${TOP_ATTR}="remove"])>:not(.gsb-top){${NOW}display:none!important}
/* A bar of a cover inside it (its own words covered on their own) is blurred with it: one bar shows, the top-layer one. */
[${TOP_ATTR}] .gsb-bar:not(.gsb-top){visibility:hidden!important}
${'.gsb-bar.gsb-top'.repeat(3)}${BOOST}{position:fixed!important;margin:0!important;pointer-events:auto!important;filter:none!important;visibility:visible!important}
.gsb-bar.gsb-top:not(:popover-open){display:none!important}
.gsb-bar[data-gsb-behind]{visibility:hidden!important}`;
export const CSS = cssFor('medium');

/** Inline filters taken off covered elements (Scanner.keepBlur), kept across restarts: each start makes a new Scanner. */
const TAKEN_FILTER = new WeakMap<Element, { value: string; tries: number }>();
/** The inline filter taken off an element goes back on (its cover came off, or a hold was lifted with no new cover). */
export function giveBackFilter(el: Element): void {
  const t = TAKEN_FILTER.get(el);
  if (!t) return;
  TAKEN_FILTER.delete(el);
  const s = (el as HTMLElement).style;
  if (s && !s.getPropertyValue('filter')) s.setProperty('filter', t.value, 'important');
}

/**
 * Screen readers skip exactly what is blurred (the cover selector itself), so a hidden spoiler is never read out; collapsed and
 * removed covers are off the page already. The page's own values come back exactly when a cover comes off: data-gsb-aria keeps them
 * (readMark), and a change the page makes meanwhile is kept there too (READER_WATCH), so ours never stays and the page's is never lost.
 */
const READER_ATTR = 'data-gsb-aria';
/** What an element had before we hid it from readers: its own aria-hidden (null: none), and whether the inert is ours. */
interface ReaderMark { hidden: string | null; inert: boolean }
/** '-' or '=<value>' for its aria-hidden, then '|1' when the inert is ours. An empty mark (an older build's) had neither: both ours. */
const readMark = (v: string): ReaderMark => {
  if (!v) return { hidden: null, inert: true };
  const k = v.lastIndexOf('|');
  const h = v.slice(0, k);
  return { hidden: h === '-' ? null : h.slice(1), inert: v.slice(k + 1) === '1' };
};
const writeMark = (m: ReaderMark) => `${m.hidden === null ? '-' : `=${m.hidden}`}|${m.inert ? 1 : 0}`;
/** Hidden from readers and the keyboard now, the page's own values kept in the mark. */
const hideFromReaders = (el: Element, m: ReaderMark): void => {
  el.setAttribute(READER_ATTR, writeMark(m));
  if (el.getAttribute('aria-hidden') !== 'true' && !paused(el, 'aria-hidden')) el.setAttribute('aria-hidden', 'true');
  if (m.inert && !el.hasAttribute('inert') && !paused(el, 'inert')) el.setAttribute('inert', '');
};
/**
 * A page that takes a value of ours back at once, again and again (its own watcher against ours), is not fought for ever: after FIGHT_MAX
 * rounds in one task (a loop of watchers never lets the page go on), or FIGHT_RATE in a second, that value is left to the page on that
 * element for a while, then tried again once (each pause twice the last, up to a minute). The cover stays, and so do our other values:
 * aria-hidden left alone, our inert still keeps readers out. A page rewriting a value once a frame is no fight, on a 240 Hz screen too
 * (FIGHT_RATE well above that): set aside every time.
 */
const FIGHT_MAX = 3;
const FIGHT_RATE = 400;
const FIGHT_PAUSE_MS = 2000;
interface Fight { task: number; n: number; t0: number; m: number; until: number; pause: number }
const FIGHTS = new WeakMap<Element, Map<string, Fight>>();
/** Counts the tasks (a timer after a round of a fight, siteTook), so rounds within one are told apart. */
let task = 0;
let taskSoon = false;
const nextTask = (): void => {
  if (taskSoon) return;
  taskSoon = true;
  setTimeout(() => { taskSoon = false; task++; }, 0);
};
const paused = (el: Element, attr: string): boolean => (FIGHTS.get(el)?.get(attr)?.until ?? 0) > performance.now();
/** The page took `attr` of ours back on `el`: one more round, and a pause when there were too many (the retry is timed here). */
const siteTook = (el: Element, attr: string): void => {
  let per = FIGHTS.get(el);
  if (!per) FIGHTS.set(el, (per = new Map()));
  const now = performance.now();
  let f = per.get(attr);
  if (!f) per.set(attr, (f = { task, n: 0, t0: now, m: 0, until: 0, pause: FIGHT_PAUSE_MS }));
  if (f.until > now) return;
  if (f.task !== task) {
    f.task = task;
    f.n = 0;
  }
  if (now - f.t0 > 1000) {
    f.t0 = now;
    f.m = 0;
  }
  // The task count moves on after this task only: a round the page answers within it is the same task (asked here, not by every pass).
  nextTask();
  if (++f.n <= FIGHT_MAX && ++f.m <= FIGHT_RATE) return;
  f.until = now + f.pause;
  setTimeout(() => tryAgain(el), f.pause);
  f.pause = Math.min(f.pause * 2, 60000);
  f.n = f.m = 0;
};
/** Our values on `el` once more after a pause, if it is still hidden or set aside by us. */
const tryAgain = (el: Element): void => {
  const v = el.getAttribute(READER_ATTR);
  if (v !== null) hideFromReaders(el, readMark(v));
  const root = el.getRootNode() as Document | ShadowRoot;
  if (el.isConnected && 'getElementById' in root && REF_ATTRS.some(([, keep]) => el.hasAttribute(keep))) syncRef(el, root);
  READER_WATCH?.takeRecords(); // our own writes
};
/** The page's own values back, and our mark gone. */
const giveBackReaders = (el: Element): void => {
  const m = readMark(el.getAttribute(READER_ATTR) ?? '');
  if (m.hidden === null) el.removeAttribute('aria-hidden');
  else el.setAttribute('aria-hidden', m.hidden);
  if (m.inert) el.removeAttribute('inert');
  el.removeAttribute(READER_ATTR);
  FIGHTS.delete(el);
};
/**
 * The page changing aria-hidden or inert on an element we hid: that is its own value from now on, and the element stays hidden. A name or
 * description it puts in or changes later anywhere (the roots are watched once a cover is on) is set aside as well while its words are
 * covered: our own writes never reach here (taken off the watcher right after).
 */
const siteChanged = (recs: MutationRecord[]): void => {
  let late: Set<Element> | undefined;
  /** The elements we hid whose aria-hidden or inert the page wrote, and which. */
  let touched: Map<Element, Set<string>> | undefined;
  /** Per element and attribute set aside: the values before each of the page's writes. */
  let edits: Map<Element, Map<string, (string | null)[]>> | undefined;
  for (const r of recs) {
    if (r.type === 'childList') {
      for (const n of r.addedNodes) {
        if (n.nodeType !== 1) continue;
        const e = n as Element;
        // Our own bars and tips (a tip's button is described by our words) are no names of the page.
        if (e.matches('.gsb-bar, .gsb-tip') || e.parentElement?.closest('.gsb-bar, .gsb-tip')) continue;
        // REF_ALL: one put back with its name or description set aside has only our mark left of it.
        if (e.matches(REF_ALL)) (late ??= new Set()).add(e);
        if (e.firstElementChild) for (const x of e.querySelectorAll(REF_ALL)) (late ??= new Set()).add(x);
      }
      continue;
    }
    const el = r.target as Element;
    const ref = REF_ATTRS.find(([a]) => a === r.attributeName);
    if (ref) {
      (late ??= new Set()).add(el);
      // The page wrote a name or description we set aside: what it held before each write (oldValue), in order (see below).
      if (!el.hasAttribute(ref[1])) continue;
      let per = edits?.get(el);
      if (!per) (edits ??= new Map()).set(el, (per = new Map()));
      let was = per.get(ref[0]);
      if (!was) per.set(ref[0], (was = []));
      was.push(r.oldValue);
      continue;
    }
    if (!el.hasAttribute(READER_ATTR)) continue;
    let a = touched?.get(el);
    if (!a) (touched ??= new Map()).set(el, (a = new Set()));
    a.add(r.attributeName!);
  }
  // Each element once, after all its records: what it holds now is the page's last write (a value read per record could be ours, put on
  // for an earlier record of the same batch).
  if (touched) {
    for (const [el, a] of touched) {
      const v = el.getAttribute(READER_ATTR);
      if (v === null) continue;
      const m = readMark(v);
      if (a.has('aria-hidden')) {
        m.hidden = el.getAttribute('aria-hidden');
        if (m.hidden !== 'true') siteTook(el, 'aria-hidden');
      }
      if (a.has('inert')) {
        m.inert = !el.hasAttribute('inert');
        if (m.inert) siteTook(el, 'inert');
      }
      hideFromReaders(el, m);
    }
  }
  // A page edits what it reads (an id of its own added, then taken off again): each write's change, the ids it took off and put on, is
  // made to the page's own value kept aside, so the covered ids it never saw stay in it. A list it puts in whole is taken as such an edit
  // too (the ids it did not see stay).
  if (edits) {
    const ids = (v: string | null) => (v ?? '').split(/\s+/).filter(Boolean);
    for (const [el, per] of edits) {
      for (const [attr, was] of per) {
        const keep = attr === 'aria-labelledby' ? 'data-gsb-labelledby' : 'data-gsb-describedby';
        if (!el.hasAttribute(keep)) continue;
        const now = el.getAttribute(attr);
        const steps = [...was, now];
        let list = ids(el.getAttribute(keep));
        let changed = false;
        for (let k = 0; k + 1 < steps.length; k++) {
          const a = ids(steps[k]!);
          const b = ids(steps[k + 1]!);
          const off = a.filter((x) => !b.includes(x));
          const on = b.filter((x) => !a.includes(x));
          if (!off.length && !on.length) continue;
          changed = true;
          list = list.filter((x) => !off.includes(x));
          for (const x of on) if (!list.includes(x)) list.push(x);
        }
        if (changed) {
          if (list.length || now !== null) el.setAttribute(keep, list.join(' '));
          else el.removeAttribute(keep);
        }
        siteTook(el, attr);
      }
    }
  }
  if (late) {
    const seen = new Map<Element, boolean>();
    for (const el of late) {
      const root = el.getRootNode() as Document | ShadowRoot;
      REF_NONE.delete(root);
      if (el.isConnected && 'getElementById' in root) syncRef(el, root, seen);
    }
  }
  READER_WATCH?.takeRecords(); // our own writes just now
};
const READER_WATCH = typeof MutationObserver === 'undefined' ? null : new MutationObserver(siteChanged);
/** One filter for every element watched: a second observe of an element replaces the first one's filter. */
const READER_WATCHED: MutationObserverInit = { attributes: true, attributeOldValue: true, attributeFilter: ['aria-hidden', 'inert', 'aria-labelledby', 'aria-describedby'] };
/** A root (the page, a shadow root) once a cover is on in it: names and descriptions put in or changed later (siteChanged). */
const ROOT_WATCHED: MutationObserverInit = { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ['aria-labelledby', 'aria-describedby'] };
let rootsWatched = new WeakSet<Node>();
let watching = false;
/**
 * A watched root found with no name or description from other elements: the passes skip it (no look over the whole page each pass, the
 * scroll of a pane late in a 9000-post page paid two). Anything put in or changed later reaches the watcher, which takes the root out.
 */
let REF_NONE = new WeakSet<Node>();
/** Set while a look waits for DOMContentLoaded (watchRoot). */
let afterParse = false;
/**
 * A root with a cover on in it is watched for names and descriptions put in later, but only once the page is parsed: while it is, every
 * node the parser puts in was a record for the watcher to look at (the saved Reddit page's DOMContentLoaded came later). What the parse
 * put in is looked at once at DOMContentLoaded instead (and by each pass before it, syncRefs).
 */
function watchRoot(doc: Document, r: Document | ShadowRoot): void {
  if (!READER_WATCH || rootsWatched.has(r) || !r.querySelector('[data-gsb], [data-gsb-under], [data-gsb-hold]')) return;
  if (doc.readyState === 'loading') {
    if (!afterParse) {
      afterParse = true;
      doc.addEventListener('DOMContentLoaded', () => { afterParse = false; refsAfterParse(doc); }, { once: true });
    }
    return;
  }
  rootsWatched.add(r);
  READER_WATCH.observe(r, ROOT_WATCHED);
  watching = true;
}
/** At DOMContentLoaded: the roots watched from now on, and every name and description of the parse looked at once. */
function refsAfterParse(doc: Document): void {
  siteChanged(READER_WATCH?.takeRecords() ?? []);
  const roots = [doc, ...shadowRoots()];
  const seen = new Map<Element, boolean>();
  const quick = !roots.some((r) => r !== doc && r.querySelector(COVER_MARKS));
  for (const r of roots) {
    watchRoot(doc, r);
    syncRefs(r, seen, quick && r === doc);
  }
  READER_WATCH?.takeRecords(); // our own writes
}
const REF_SEL = '[aria-labelledby], [aria-describedby]';
/**
 * A name or description read from covered words is read out though the words are hidden (aria-labelledby, aria-describedby point at
 * them from an element outside the cover: a link named by a covered heading). Such an attribute of an uncovered element is set aside
 * while its words are covered (kept in the second name) and put back once they are shown; a change the page makes meanwhile is kept.
 */
const REF_ATTRS = [['aria-labelledby', 'data-gsb-labelledby'], ['aria-describedby', 'data-gsb-describedby']] as const;
let anyCover = '';
/** On every element a cover selector matches, or on one of its ancestors in the same tree (COVERS). */
const COVER_MARKS = '[data-gsb], [data-gsb-in], [data-gsb-under], [data-gsb-hold]';
/**
 * Under a cover of any mode, along the flat tree (not one held open for a peek). `seen` keeps the answer for each element on the way, for
 * one pass. `quick`: no shadow root holds a cover, so an element of the page with no cover mark above it is not covered (one native look).
 */
const coveredHere = (e: Element, seen?: Map<Element, boolean>, quick = false): boolean => {
  if (quick && !e.closest(COVER_MARKS)) return false;
  anyCover ||= COVER_MODES.map((m) => COVERS(m)).join(',');
  const way: Element[] = [];
  let res = false;
  for (let x: Element | null = e; x; x = flatUp(x)) {
    const k = seen?.get(x);
    if (k !== undefined) {
      res = k;
      break;
    }
    way.push(x);
    if (x.matches(anyCover)) {
      res = !peeked(x);
      break;
    }
  }
  if (seen) for (const w of way) seen.set(w, res);
  return res;
};
/**
 * The name and description of `el` without the ids of covered words (the page's own value kept in the second name, given back exactly
 * once they are shown); the ids of words in view stay (an id that names nothing counts as in view). Not for an element under a cover.
 */
function syncRef(el: Element, r: Document | ShadowRoot, seen = new Map<Element, boolean>(), quick = false): void {
  if (el.closest('.gsb-tip, .gsb-bar')) return;
  let inside: boolean | undefined;
  for (const [attr, keep] of REF_ATTRS) {
    const own = el.getAttribute(keep) ?? el.getAttribute(attr);
    if (own === null) continue;
    const ids = own.split(/\s+/).filter(Boolean);
    const open = ids.filter((id) => { const t = r.getElementById(id); return !t || !coveredHere(t, seen, quick); });
    if (open.length < ids.length && !(inside ??= coveredHere(el, seen, quick))) {
      if (!el.hasAttribute(keep)) el.setAttribute(keep, own);
      READER_WATCH?.observe(el, READER_WATCHED);
      // Left as the page set it while it keeps taking ours back (siteTook).
      if (paused(el, attr)) continue;
      const left = open.join(' ');
      if (!left) el.removeAttribute(attr);
      else if (el.getAttribute(attr) !== left) el.setAttribute(attr, left);
    } else if (el.hasAttribute(keep)) {
      el.setAttribute(attr, own);
      el.removeAttribute(keep);
    }
  }
}
const REF_ALL = '[aria-labelledby], [aria-describedby], [data-gsb-labelledby], [data-gsb-describedby]';
/**
 * The names and descriptions of a root, in one pass (answers kept in `seen`). `quick` (see coveredHere): the ids held inside cover marks are
 * gathered first, and an element none of whose ids is among them, with nothing set aside, is passed by at once (most of a long feed).
 */
function syncRefs(r: Document | ShadowRoot, seen: Map<Element, boolean>, quick: boolean): void {
  if (REF_NONE.has(r)) return;
  // A page with no name or description from other elements (most feeds) pays one native look, not the gathering below; watched, none again.
  const refs = r.querySelectorAll(REF_ALL);
  if (!refs.length) {
    if (rootsWatched.has(r)) REF_NONE.add(r);
    return;
  }
  let held: Set<string> | undefined;
  if (quick) {
    held = new Set();
    for (const m of r.querySelectorAll(COVER_MARKS)) {
      if (m.parentElement?.closest(COVER_MARKS)) continue; // inside another one, gathered with it
      if (m.id) held.add(m.id);
      for (const x of m.querySelectorAll('[id]')) held.add(x.id);
    }
  }
  // (One id, the usual case, without a split.)
  const hits = (v: string | null) => !!v && !!held && (held.has(v) || (/\s/.test(v) && v.split(/\s+/).some((id) => held.has(id))));
  for (const el of refs) {
    if (held && !hits(el.getAttribute('aria-labelledby')) && !hits(el.getAttribute('aria-describedby'))
      && !el.hasAttribute('data-gsb-labelledby') && !el.hasAttribute('data-gsb-describedby')) continue;
    syncRef(el, r, seen, quick);
  }
}

export function syncReaders(doc: Document, reopened?: Set<Element>, everywhere = false): void {
  syncTop(doc, reopened, everywhere);
  // What the page changed on elements we hid since the watcher last ran, before anything is decided.
  siteChanged(READER_WATCH?.takeRecords() ?? []);
  const blurred = COVERS('blur');
  // A modal open inside a blurred cover: its own content is what is covered for a reader (never its bar); the cover around it is not
  // marked, or the bar in the modal could not be reached (the modal makes the rest of the page inert by itself).
  const topKid = (el: Element) => !el.classList.contains('gsb-bar') && !!el.parentElement?.hasAttribute(TOP_ATTR) && isTop(el.parentElement, `[${TOP_ATTR}="blur"]:modal`);
  // Inert as well, so links and buttons in a blurred post cannot be reached with the keyboard; lifted while peeking.
  const covered = (el: Element) => (el.matches(blurred) && !peeked(el) && el.getAttribute(TOP_HOLD) !== 'blur') || topKid(el);
  // data-gsb-via: a wrapper on the way to a row kept in view (keepRows) covers its other children.
  const marks = `[data-gsb="blur"], [data-gsb-in="blur"], [data-gsb-under="blur"], [data-gsb-hold="blur"], [data-gsb-via], [${TOP_ATTR}="blur"]`;
  const roots = [doc, ...shadowRoots()];
  // Names and descriptions: each element's answer once for the pass; only a cover inside a shadow root needs the whole walk up for each.
  const seen = new Map<Element, boolean>();
  const quick = !roots.some((r) => r !== doc && r.querySelector(COVER_MARKS));
  // Any mark of a blurred cover or of ours found by the pass (then the watcher is still needed: no second look to know it).
  let marked = false;
  for (const r of roots) {
    // One pass over the page. Whatever the cover selector matches carries one of these marks itself or is a child of one:
    // a quick attribute search and a check of those few, instead of running the long selector over the whole page.
    r.querySelectorAll(`[${READER_ATTR}], ${marks}`).forEach((m) => {
      marked = true;
      if (m.hasAttribute(READER_ATTR) && !covered(m)) giveBackReaders(m);
      if (!m.matches(marks)) return;
      for (const el of [m, ...m.children]) {
        const mark = el.getAttribute(READER_ATTR);
        if (mark !== null) {
          // The page took our aria-hidden or inert off or changed it (a change the watcher did not see): its value is its own from now on.
          const was = readMark(mark);
          const hid = el.getAttribute('aria-hidden');
          if (hid !== 'true' || !el.hasAttribute('inert')) hideFromReaders(el, { hidden: hid === 'true' ? was.hidden : hid, inert: was.inert || !el.hasAttribute('inert') });
          continue;
        }
        if (!covered(el)) continue;
        // Its own aria-hidden="false" no longer keeps a covered element readable; its own "true" stays, with our inert for the keyboard. Its
        // own inert stays too, with our aria-hidden, so lifting it later lets no reader in (the watcher puts ours on). Both come back as they
        // were (giveBackReaders).
        hideFromReaders(el, { hidden: el.getAttribute('aria-hidden'), inert: !el.hasAttribute('inert') });
        READER_WATCH?.observe(el, READER_WATCHED);
      }
    });
    watchRoot(doc, r);
    // While the page is parsed, names and descriptions wait for the one look at DOMContentLoaded (refsAfterParse): a look over the whole
    // page in each pass of the parse put DOMContentLoaded later (the saved Reddit control page: 2700 ms against 2380 on most loads).
    if (doc.readyState !== 'loading') syncRefs(r, seen, quick && r === doc);
  }
  READER_WATCH?.takeRecords(); // our own writes
  // Nothing covered and nothing of ours left anywhere (all shown, or switched off): the watcher stops, so the page pays nothing for it.
  if (watching && !marked && !roots.some((r) => r.querySelector(`${COVER_MARKS}, [data-gsb-labelledby], [data-gsb-describedby]`))) {
    READER_WATCH?.disconnect();
    rootsWatched = new WeakSet();
    REF_NONE = new WeakSet();
    watching = false;
  }
  if (topFocus) {
    const t = topFocus as HTMLElement;
    topFocus = null;
    const first = t.querySelector<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    (first ?? t).focus?.({ preventScroll: true });
  }
}

/** The parent along the flat tree (a slotted element's slot, a shadow root's host). */
const flatUp = (e: Element): Element | null => e.assignedSlot ?? e.parentElement ?? ((e.parentNode as ShadowRoot | null)?.host ?? null);
/** The built-in tags that can hold a shadow root (attachShadow's list); any custom element can too. */
const ROOT_TAGS = new Set(['article', 'aside', 'blockquote', 'body', 'div', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'main', 'nav', 'p', 'section', 'span']);
/**
 * The shadow root on `e`, open or closed: a closed one through chrome.dom.openOrClosedShadowRoot (content scripts, no permission). One call
 * into the extension per element, so in a walk only custom elements are asked (a closed root on a built-in tag is passed over there);
 * `wide` asks the built-in tags that take a root too (a single element). Null with no root, or no such call (an older browser, the test DOM).
 */
export function rootOf(e: Element, wide = false): ShadowRoot | null {
  if (e.shadowRoot) return e.shadowRoot;
  if (!e.localName.includes('-') && !(wide && ROOT_TAGS.has(e.localName))) return null;
  try {
    return (globalThis as unknown as { chrome?: { dom?: { openOrClosedShadowRoot?: (e: Element) => ShadowRoot | null } } }).chrome?.dom?.openOrClosedShadowRoot?.(e) ?? null;
  } catch {
    return null;
  }
}
/** Where an event happened, through closed roots too: their part of the path is hidden from us, and the focus inside one is found
 *  through it (a focus event only: a press inside a closed root is seen from its host, see lateRoots). */
export function deepTarget(e: Event): Element | null {
  const first = e.composedPath()[0];
  if (!(first instanceof Element)) return null;
  let t: Element = first;
  if (e.type !== 'focusin') return t;
  for (let i = 0; i < 16; i++) {
    const a = rootOf(t, true)?.activeElement;
    if (!a || a === t) break;
    t = a;
  }
  return t;
}
const COVER_MODES: HideMode[] = ['blur', 'collapse', 'remove'];
/** `e.matches(sel)` for the top-layer states, false where the engine does not know them (an older browser, the test DOM). */
const isTop = (e: Element, sel: string): boolean => {
  try {
    return e.matches(sel);
  } catch {
    return false;
  }
};
/** The bar shown for an open top-layer element inside a cover, by element; made by the running scanner (topMaker). */
const TOP_BARS = new Map<Element, { bar: HTMLElement; owner: Scanner; behind: HTMLElement | null }>();
let topMaker: Scanner | null = null;
/** An element whose bar had the focus when it went (shown from it with the keyboard): the focus goes into it once its reader marks are
 *  off, with no scroll. A press of the pointer moves nothing (the site's focus handlers do not run). */
let topFocus: Element | null = null;
/** Top bars pressed from the keyboard (a click with no point). */
const KEYED_BARS = new WeakSet<Element>();
/**
 * The site took the bar out of an open top-layer element (its content built again, or wrapped with the bar in a new box): it is made again
 * at once a few times, then at most once a second while the site keeps at it (a look is asked for then), and the count starts over once
 * the site has left it alone for a while. Meanwhile the post's own bar is not marked behind.
 */
const TOP_REMADE = new Map<Element, { n: number; at: number; timer?: number }>();
const REMAKE_QUICK = 3;
const REMAKE_GAP_MS = 1000;
const REMAKE_QUIET_MS = 3000;
/** Top-layer elements seen opening (the watchers in content.ts, one search at each start) and the elements carrying our marks: syncTop
 *  looks at these only, never the whole page. */
const TOP_SEEN = new Set<Element>();
const TOP_MARKED = new Set<Element>();
/** Set when a root found by now held an open one (seedTop): the next look runs syncTop (topFresh). */
let topFound = false;
/** A shadow root just found (#11): its toggle events and open attributes were not watched until now, so a dialog or popover already open
 *  in it is looked for in it once (that root only, not the roots inside it: they are found on their own). */
function seedTop(r: ShadowRoot): void {
  for (const e of r.querySelectorAll('dialog[open], [popover]')) {
    if (isTop(e, ':modal, :popover-open')) (TOP_SEEN.add(e), (topFound = true));
  }
}
/** Whether a root found since the last call held an open dialog or popover (seedTop): then syncTop must run. */
export function topFresh(): boolean {
  const f = topFound;
  topFound = false;
  return f;
}
/** Custom elements inside covers that had no shadow root when the cover was made (noteRoots): one may get it later (a menu the site
 *  builds on first use), with no change the page watcher sees. Looked at on a press or a focus (lateRoots), never on a timer. */
const LATE_HOSTS = new Set<Element>();

const COVER_SELS = COVER_MODES.map((mode) => [mode, COVERS(mode)] as const);
/** The nearest cover on `t` or around it along the flat tree, its mode, and whether it is peeked (held open). On `t` itself: a dialog that
 *  is the part covered (a child of a data-gsb-in wrapper) is blurred by its own cover, but its post's bar is behind it. */
function coverAround(t: Element): { el: Element; mode: HideMode; peek: boolean } | null {
  for (let x: Element | null = t; x; x = flatUp(x)) {
    for (const [mode, sel] of COVER_SELS) if (x.matches(sel)) return { el: x, mode, peek: peeked(x) };
  }
  return null;
}

/** A popover about to open inside a blurred cover (its beforetoggle): covered now, so the frame it is first painted in shows it covered (one
 *  the site opens inside an animation frame is painted in that frame, before a look in the next one). syncTop then gives it its bar. */
export function preTop(t: Element): void {
  const c = coverAround(t);
  if (!c || c.peek || c.mode !== 'blur') return;
  t.setAttribute(TOP_ATTR, 'blur');
  TOP_MARKED.add(t);
  TOP_SEEN.add(t);
}

/** Whether page changes took away or put in a top-layer element we know (seen opening, or carrying our marks or bar): a modal removed
 *  while open (no close) leaves our marks unless syncTop runs, and one moved while open (moveBefore keeps it modal) may now be in a cover.
 *  Free while we know of none. */
export function topTouched(muts: MutationRecord[]): boolean {
  if (!TOP_SEEN.size && !TOP_MARKED.size && !TOP_BARS.size) return false;
  const known = [...TOP_SEEN, ...TOP_MARKED, ...TOP_BARS.keys()];
  for (const m of muts) {
    if (m.type !== 'childList') continue;
    // The content of a covered one changed (built again: our bar may have gone with the old content; new children need marks).
    if ((m.target as Element).hasAttribute?.(TOP_ATTR)) return true;
    for (const list of [m.removedNodes, m.addedNodes]) {
      for (const n of list) if (n.nodeType === 1 && known.some((t) => n === t || n.contains(t))) return true;
    }
  }
  return false;
}

/** A dialog or popover opening or closing (`opening`): kept in view for syncTop while open (a cover can come around it later), and whether
 *  it is ours to look at now: one inside a cover, or one carrying our marks or bar. A site's own tooltips and menus elsewhere cost this
 *  walk up the page only. */
export function topMatters(t: Element, opening: boolean): boolean {
  if (opening) TOP_SEEN.add(t);
  else TOP_SEEN.delete(t);
  return TOP_BARS.has(t) || TOP_MARKED.has(t) || !!coverAround(t);
}

/**
 * A modal dialog, an open popover or the fullscreen element is drawn in the top layer, where a cover around it does not reach: blurred,
 * it was drawn sharp; collapsed or removed, it was not drawn but a modal still blocked the page. Such an element inside a cover gets a
 * cover of its own (TOP_ATTR), the cover holding a modal one is marked (TOP_HOLD), and the running scanner gives it a bar in the top layer
 * that shows the cover's post. Derived from the state each time, like syncReaders, and only our own marks are taken back. It looks at the
 * elements seen opening (`reopened`: just opened again, their bar goes back on top, as the top layer is drawn in the order things opened)
 * and, with `everywhere` (a start), searches the page once for ones opened before it watched.
 */
export function syncTop(doc: Document, reopened?: Set<Element>, everywhere = false): void {
  if (everywhere) {
    for (const r of [doc, ...shadowRoots()]) for (const e of r.querySelectorAll('dialog[open], [popover]')) if (isTop(e, ':modal, :popover-open')) TOP_SEEN.add(e);
  }
  for (const e of reopened ?? []) TOP_SEEN.add(e);
  let f: Element | null = doc.fullscreenElement ?? null;
  // Into its shadow roots, closed ones too (rootOf).
  while (f) {
    const inner: Element | null = rootOf(f, true)?.fullscreenElement ?? null;
    if (!inner || inner === f) break;
    f = inner;
  }
  if (f) TOP_SEEN.add(f);
  const open = new Set<Element>();
  for (const e of TOP_SEEN) {
    if (e.isConnected && isTop(e, ':modal, :popover-open, :fullscreen') && !e.matches('.gsb-tip, .gsb-bar')) open.add(e);
    else TOP_SEEN.delete(e);
  }
  const live = new Map<Element, { el: Element; mode: HideMode; peek: boolean }>();
  for (const t of open) {
    const c = coverAround(t);
    // A popover in a collapsed or removed post has no box and blocks nothing.
    if (c && (c.mode === 'blur' || isTop(t, ':modal, :fullscreen'))) live.set(t, c);
  }
  const holds = new Map<Element, string>();
  for (const [t, c] of live) if (!c.peek && (c.mode !== 'blur' || isTop(t, ':modal'))) holds.set(c.el, c.mode);
  // Collapsed or removed, a post held for its modal is drawn: another open popover or dialog in it would be drawn too (the top layer
  // escapes the post's box), so it gets the same hidden cover, with no bar of its own.
  const quiet = new Map<Element, string>();
  if ([...holds.values()].some((m) => m !== 'blur')) {
    for (const t of open) {
      if (live.has(t)) continue;
      for (let x = flatUp(t); x; x = flatUp(x)) {
        const m = holds.get(x);
        if (m && m !== 'blur') { quiet.set(t, m); break; }
      }
    }
  }
  for (const e of TOP_MARKED) {
    const c = live.get(e);
    if (e.hasAttribute(TOP_ATTR) && (!c || c.peek) && !quiet.has(e)) e.removeAttribute(TOP_ATTR);
    if (e.hasAttribute(TOP_HOLD) && !holds.has(e)) e.removeAttribute(TOP_HOLD);
    if (!e.hasAttribute(TOP_ATTR) && !e.hasAttribute(TOP_HOLD)) TOP_MARKED.delete(e);
  }
  for (const [t, tb] of TOP_BARS) {
    // Where it was put (right in the modal, else at the page's root): a bar the site wrapped in a box of its own is inert there.
    const home = tb.bar.parentElement === (isTop(t, ':modal') ? t : doc.documentElement);
    if (live.has(t) && tb.owner === topMaker && tb.bar.isConnected && home) continue;
    // Taken out by the site: made again below (topBar), soon enough (TOP_REMADE).
    if (live.has(t) && tb.owner === topMaker) {
      // The entry is kept and changed in place: a look asked for by its timer still finds it.
      const r = TOP_REMADE.get(t);
      const now = Date.now();
      if (!r) TOP_REMADE.set(t, { n: 1, at: now });
      else {
        r.n = now - r.at < REMAKE_QUIET_MS ? r.n + 1 : 1;
        r.at = now;
      }
    }
    // Shown from this bar with the keyboard: the focus goes to the element, not out to the page it blocks (syncReaders, once marks are off).
    else if (KEYED_BARS.has(tb.bar) && (tb.bar.getRootNode() as Document | ShadowRoot).activeElement === tb.bar && t.isConnected) topFocus = t;
    tb.bar.remove();
    tb.behind?.removeAttribute('data-gsb-behind');
    TOP_BARS.delete(t);
  }
  for (const [t, r] of TOP_REMADE) if (!live.has(t)) (window.clearTimeout(r.timer), TOP_REMADE.delete(t));
  for (const [el, mode] of holds) if (el.getAttribute(TOP_HOLD) !== mode) (el.setAttribute(TOP_HOLD, mode), TOP_MARKED.add(el));
  for (const [t, mode] of quiet) if (t.getAttribute(TOP_ATTR) !== mode) (t.setAttribute(TOP_ATTR, mode), TOP_MARKED.add(t));
  for (const [t, c] of live) {
    if (!c.peek && t.getAttribute(TOP_ATTR) !== c.mode) (t.setAttribute(TOP_ATTR, c.mode), TOP_MARKED.add(t));
    topMaker?.topBar(t, c.el, !!reopened?.has(t));
  }
}

/**
 * Open shadow roots found on the page (Reddit's chat draws its messages inside them). The page's own stylesheet does not
 * reach inside one, so a root that gets a cover is given its own copy of the cover style.
 */
const ROOTS = new Set<ShadowRoot>();
const ROOT_STYLES = new Map<ShadowRoot, HTMLStyleElement>();
/** The open shadow roots seen so far that are still on the page. */
export function shadowRoots(): ShadowRoot[] {
  for (const r of ROOTS) if (!r.host.isConnected) { ROOTS.delete(r); ROOT_STYLES.delete(r); }
  return [...ROOTS];
}

export interface ScanOptions {
  /** Called once for each open shadow root found, so the page watcher can observe it too. */
  onShadowRoot?: (root: ShadowRoot) => void;
  hideMode: HideMode;
  /** Names a sentence of an article about the game may keep readable when they are all it holds (article-words.ts readableNames). */
  readableNames?: { full: readonly string[]; first: readonly string[] };
  /** The other list entries that share a word with one of those names (article-words.ts nearEntries): matched beyond the name, they cover as before. */
  nearEntries?: readonly string[];
  /** False for a person who asked for more to be hidden (strictness, levels, blackout): an article then only gets its story sections covered. */
  articleRelax?: boolean;
  /** How strongly a cover blurs. 'medium' unless set. */
  blur?: BlurStrength;
  /** The label says what kind of thing is hidden. On unless switched off. */
  showReason?: boolean;
  /** Opt-in debug: each cover also carries the rule and matched terms (data-gsb-debug and the label's tooltip). Shows spoilers. */
  debugWhy?: boolean;
  /** How a cover is lifted. 'click' unless set. */
  revealMode?: RevealMode;
  /** Selector for page parts the user switched off: nothing inside them is read or hidden. */
  offParts?: string | null;
  /** Site adapter selector for what is never covered as a picture or video (a live stream's player): its title or card is covered by its words, the player is not. */
  keepClear?: string;
  /** Paths of a feed that mixes everything (Adapter `feeds`): the page is never about the game as a whole there. */
  feeds?: RegExp;
  /** The site leaves the first page's description tags in place when it moves on without a reload (Adapter `staleTags`). */
  staleTags?: boolean;
  /** Addresses (host + path + query) where keepClear does not apply: recorded broadcasts and clips are spoiler media, only a LIVE player is never covered. */
  keepClearNot?: RegExp;
  /** Site adapter: the site's own signs that a kept-clear player is live (Adapter `liveMarks`). */
  liveMarks?: string;
  /** Site adapter: picture layers over a player's video, covered with it (see PlayerLayers). */
  playerLayers?: PlayerLayers;
  /** Site adapter: the site's own search page (path). What was searched for does not make it about the game: see refreshPageContext. */
  searchPath?: RegExp;
  /** Site adapter: media laid over a card from a layer of their own (a hover preview) go with the card under them. See withCardUnder. */
  overCards?: boolean;
  /** Site adapter selector for a category's or game's box art: official cover art, never covered as a picture. */
  boxArt?: string;
  /** Site adapter selectors for people's names: never read (display names, handles). `people`: person cards, whose only readable part is the `bio`. */
  names?: string;
  /** Site adapter: nameplates inside `names` where a STRONG list name covers the nameplate itself (see checkNameplate). */
  nameplates?: string;
  people?: string;
  bio?: string;
  /** Pause video that would play by itself, and mute audio, on pages about the game. */
  pauseVideo?: boolean;
  muteAudio?: boolean;
  /**
   * The picture settings, resolved once by settings.ts picturesFor (the content script). A setting left out takes the bare
   * scanner's value (BARE_PICTURES); hideImages is always given.
   */
  pictures: Partial<Pictures> & Pick<Pictures, 'hideImages'>;
  /** Selector for GIFs a site's own picker inserts (media with no library address). */
  gifs?: string;
  /** Items the user lifted a cover from, kept across rescans (a restart after a settings change) when given. */
  keepRevealed?: WeakSet<Element>;
  /**
   * The posts the person showed, by id (the adapter's threadKey): a press on a post's card in a feed or grid, or on the main post of its own page.
   * Its own page or dialog opens with the post shown. Kept by the caller, in memory only, for as long as the page is open, when given.
   */
  shownThreads?: Set<string>;
  /** Site adapter selector for one post/card (see src/adapters). */
  containers?: string;
  /** A fan map of the game (Adapter.entries): always about the game, also when our plain title stands in for an entry page's own. */
  gameMap?: boolean;
  /** See Adapter.contextBlocks, contextPath and strictBlocks. */
  contextBlocks?: string;
  contextPath?: RegExp;
  strictBlocks?: string;
  threadStrictBlocks?: string;
  /** Site adapter selector for parts of a page that are not its subject: their pictures are judged on their own words. */
  apart?: string;
  /** Trailers are let through (Settings.allowTrailers): an official source's own trailer media are not covered for the game. */
  allowTrailers?: boolean;
  /** The big official stores and the publisher's site and accounts are let through (Settings.allowStores): see storePass. */
  allowStores?: boolean;
  /** Site adapter selector for regions hidden whole, even when they hold smaller cards. */
  panels?: string;
  /** Card selector -> its children that stay in view when it is covered for its words (header and action rows): Adapter.keepParts. */
  keepParts?: Record<string, string>;
  /** Panels that are no panel when they hold two or more cards (Adapter.panelSplit). */
  panelSplit?: string;
  /** The cards counted for panelSplit (Adapter.splitCards); default subCards, else containers. */
  splitCards?: string;
  /** Cards that are blocks of several units of one kind (Adapter.subCards): the unit holding a match is its own card. */
  subCards?: string;
  /** A self-starting player and its words: a card for its pictures only (Adapter.playerCards). */
  playerCards?: string;
  /** Cards named by a bare generic tag: one longer than a post is read and covered with the general rules (Adapter.cardCap). */
  cardCap?: string;
  /** Messages are a flat list (a chat). */
  chat?: boolean;
  /** A fast chat's message rows: each is judged on its own words at Strict, whatever the person's level. */
  chatLines?: string;
  /** Hiding a comment hides the replies nested under it too. On unless switched off. */
  hideReplies?: boolean;
  /** Site adapter selector for comments that hold their replies (see src/adapters). */
  threads?: string;
  /** Which of `threads` count as replies for reply pictures (default: all of them). */
  replies?: string | null;
  /** Site adapter selector for post thumbnails: small, but still covered next to the game's name. */
  thumbs?: string;
  /** Site adapter selector for the piece whose arrival makes a box a post (see src/adapters). */
  postMaker?: string;
  /** Site adapter selector for the areas and buttons inside a thread that belong to its replies. */
  replyAreas?: string;
  /**
   * Site adapter selector for the main post of a thread page, on sites where replies are not nested
   * but follow it as separate posts. Replies then answer it, and are covered with it when it is hidden.
   */
  main?: string;
  /** Site adapter selector for the page's own post, on sites whose comments sit beside it (new Reddit): its cover covers their reply pictures. */
  primaryPost?: string;
  /** Links that are only a picture's own link (Facebook photo links): a link of this kind with no words and no label is not a quoted post. */
  picLinks?: string;
  /** Dialogs are photo viewers (Facebook): see viewerOf. */
  viewers?: boolean;
  /** A picture-only post on a page about the game: only its pictures are covered, not the post (its author row stays). */
  mediaPostPictures?: boolean;
  /** Per container selector: the part of it that is covered when the container is (see Adapter.coverParts). */
  coverParts?: Record<string, string>;
  /** Containers covered only for a strong listed name by itself (see Adapter.strongOnly). */
  strongOnly?: string;
  /** Discord: link previews and attachments, and the server and channel as the place a message is in (see Adapter.embeds). */
  embeds?: boolean;
  /** Pattern whose first group names the thread an address belongs to; `main` counts only where it matches. */
  threadKey?: RegExp;
  /** The replies of a thread page are never covered with its main post: each is judged on its own words (see Adapter.ownReplies). */
  ownReplies?: boolean;
  /** Main posts whose replies are judged as with ownReplies (old Reddit's post): see Adapter.ownRepliesOf. */
  ownRepliesOf?: string;
  /** Comments always covered "own content only", their replies judged on their own (old Reddit): see Adapter.ownThreads. */
  ownThreads?: string;
  /** The site's own header, whose words are never read: see Adapter.siteChrome. */
  siteChrome?: string;
  /** Site adapter selector for blocks that end the replies of a thread page (Reddit's "more posts" feed), whatever they hold. */
  threadEnd?: string;
  /** Comments that sit inside the main post (Instagram): covered with it, and no run after it is (see inMain). */
  commentsInside?: string;
  /** A post's pictures that are cards of their own (Instagram's carousel slides): see Adapter.slides and postOf. */
  slides?: string;
  /** Cards that count only on a thread page (`threadKey` matches the address): Instagram's live post block, which a feed must never be. */
  threadCards?: string;
  /** Where a main post that holds its comments sits, before it is one (see refreshMain): only that block is tried when a node lands in it. */
  mainBlock?: string;
  /** Blurred covers take their own clicks, so none reaches the site's handler under them (Instagram's double-click like). */
  swallowClicks?: boolean;
  /** See Adapter.videoLayers. */
  videoLayers?: boolean;
  /** See Adapter.clickLayers. */
  clickLayers?: string;
  /** Spoiler accounts (src/accounts.ts keys): a post holding a link to one is hidden whole, whatever it says. */
  accounts?: ReadonlySet<string>;
  /** Site adapter rule for the page's own post (a watch page): see src/adapters `ownPage`. */
  ownPage?: { owner: string; parts?: string; page: string };
  /** Where the settings here come from: a cover a changed setting made says which (cover-source.ts). Left out: no source, no tag. */
  coverSource?: SourceContext;
}

/** The rule that hid something: a name that blocks alone, or a weak name qualified in one of these ways. */
/** The rule that hid an item, in plain words. Never the matched words. */
export const WHY_TEXT: Record<Why, string> = {
  alone: 'A name here hides on its own, wherever it appears.',
  mention: 'The text names the game and holds something from the spoiler list.',
  page: 'The page is about the game and this text holds a name from the list.',
  'two-names': 'This post holds two different names from the list.',
  hint: 'This post holds a name from the list beside a word like a reaction or a gaming word.',
  reply: 'This replies to a post that names the game.',
  chat: 'Chat messages are checked strictly: this one holds a name from the list.',
  'spoiler-word': 'The game is named here with a spoiler word.',
  media: 'A picture or video in a post that names the game.',
  'near-game': "A picture or video next to the game's name.",
  heading: 'The heading names the game.',
  account: 'A spoiler account you chose to hide.',
  'story-section': 'This section of the article tells the story.',
};
export type { Why };

/**
 * What the label on a cover says: the reason, in a few plain words ("Hidden: picture next to GTA 6", "Hidden: character spoiler").
 * Never the matched words. The setting "say why" off gives a plain "Hidden" (see hide).
 */
/** Counter for the ids our bars get when a tip ties its button to them. */
let tipIds = 0;

export function reasonLabel(why: Why, res: MatchResult, el: Element): string {
  const noun = el.matches('video') || el.querySelector('video') ? 'video' : 'picture';
  switch (why) {
    case 'account': return 'Hidden: spoiler account';
    case 'near-game': return `Hidden: ${noun} next to GTA 6`;
    case 'media': return `Hidden: ${noun} in a GTA 6 post`;
    case 'reply': return 'Hidden: reply to a GTA 6 post';
    case 'heading': return 'Hidden: heading about GTA 6';
    case 'story-section': return 'Hidden: GTA 6 story section';
    default: return labelFor(res);
  }
}

/** A cover at least this wide, too narrow for the full label, shows the reason in a few words inside it, at the bottom; narrower, only the eye. */
const SHORT_MIN_PX = 96;
/** ...and at least this tall (the short reason lies over its bottom edge). */
const SHORT_MIN_H = 40;

/** The reason in a few words, from its category only (no name): "Hidden: character spoiler" -> "Character spoiler", "...next to GTA 6" -> "...near the game". */
export function shortReason(full: string): string {
  const t = full.replace(/^Hidden:\s*/, '').replace(/next to GTA 6/g, 'near the game').replace(/\ba GTA 6/g, 'a game').replace(/GTA 6/g, 'the game').trim();
  return t ? t[0]!.toUpperCase() + t.slice(1) : full;
}

/** A site post with fewer words than this beside its picture or video is treated as media only. */
const MEDIA_ONLY_WORDS = 10;
/** Media smaller than this (tracking pixels, avatars) does not stop a video's player wrapper from being found. */
const TINY_MEDIA_PX = 100;
const BIG_MEDIA_PX = 150;
/** Inside a post or card the floor is lower: a post's thumbnails (143 px on Bluesky) are its pictures. Avatars (40-48 px) stay out. */
const CARD_MEDIA_PX = 96;
/** In a card naming the game on a page about it: below this a picture is an avatar, emoji or icon and is left alone. */
const NAMED_CARD_MEDIA_PX = 56;
/** Above this many covers on a page, bars are not grouped by spot (every pair would be compared). */
const STACK_MAX = 400;
/** A bar counts as clickable where all five of its probe points (centre and four inner ones) lie on it. */
const SPOT_OK = 5;
/** How long a watch-page player covered before its channel row and title arrived is looked at again. */
const TRAILER_WAIT_MS = 15_000;
/** The label's font and side padding, as in the stylesheet (.gsb-bar, and its collapsed line): to measure a label before it is laid out. */
const BAR_FONT = { full: ['500 12px system-ui,sans-serif', 20], line: ['500 11px system-ui,sans-serif', 16] } as const;
/** Address parameters that hold what someone searched for (search engines, sites' own search): they say what the page is about. */
const SEARCH_PARAMS = new Set(['q', 'query', 'search_query', 'search', 'searchterm', 'term', 'text', 'p', 'k', 'keyword', 'keywords', 'keys', 'wd', 'word', 's', '_nkw']);

/** How much of a post or page is read when judging what it is about. */
const POST_READ_CHARS = 4000;
const PAGE_READ_CHARS = 20_000;
/** A chat message counts as part of the talk started by a game mention this many messages back. */

/** Media this extension turned the sound off on (a covered video): only those are turned back on. Lives as long as the page. */
const HELD_MUTED = new WeakSet<HTMLMediaElement>();
/**
 * Media this extension muted or paused, by any rule (a cover, a page about the game). Turning hiding off for the page gives
 * exactly these back (giveBackMedia); the person's own play or unmute drops them, so a mute or pause of theirs is never undone.
 */
const TOOK_SOUND = new WeakSet<HTMLMediaElement>();
const TOOK_PLAY = new WeakSet<HTMLMediaElement>();
const tookWatched = new WeakSet<Node>();
/**
 * The last press, click or key of the person's (trusted events only), and whether the video page came by itself: YouTube moves to
 * the next video in place (yt-navigate-start), and with no press of theirs in the 2 s before, its autoplay chose it. A full load
 * (a typed or pasted address, a link opened) is theirs.
 */
const PRESS_WINDOW = 2000;
let lastPress = 0;
let autoNav = false;
const pressWatched = new WeakSet<Window>();
const pressedLately = (): boolean => Date.now() - lastPress <= PRESS_WINDOW;
function watchPresses(win: Window | null): void {
  if (!win || pressWatched.has(win)) return;
  pressWatched.add(win);
  const stamp = (e: Event) => { if (e.isTrusted) lastPress = Date.now(); };
  for (const t of ['pointerdown', 'click', 'keydown']) win.addEventListener(t, stamp, true);
  win.addEventListener('yt-navigate-start', () => movedOn(win.document), true);
}
/**
 * The watch page moved on to another video in place (yt-navigate-start, or only its address: the player loads the next one with no
 * navigation event, Scanner.addressChanged): with no press of the person's in the 2 s before, autoplay chose it.
 */
function movedOn(doc: Document): void {
  autoNav = !pressedLately();
  // YouTube keeps the player and its cover for the next video: one the person picked carries no paused tag from before.
  if (!autoNav) for (const b of doc.querySelectorAll('[data-gsb-held]')) b.removeAttribute('data-gsb-held');
}
/** Under a cover, through shadow roots (a player inside one is held by a cover around its host). */
function underCover(node: Element): boolean {
  for (let n: Element | null = node; n; ) {
    if (n.closest('[data-gsb]:not([data-gsb-peek])')) return true;
    const root = n.getRootNode();
    n = root instanceof ShadowRoot ? root.host : null;
  }
  return false;
}
/**
 * Listens on the media's own root and the page: volumechange and play stay inside a shadow root (new Reddit's player), so the
 * page alone would never hear the person use such a player.
 */
function watchTook(m: HTMLMediaElement): void {
  const root = m.getRootNode();
  for (const r of root instanceof ShadowRoot ? [m.ownerDocument, root] : [m.ownerDocument]) {
    if (tookWatched.has(r)) continue;
    tookWatched.add(r);
    // Sound turned on again, or play under no cover (the person, or a player no longer held): no longer ours to give back.
    r.addEventListener('volumechange', (e) => { const t = e.target as HTMLMediaElement; if (t.muted === false) TOOK_SOUND.delete(t); }, true);
    r.addEventListener('play', (e) => { const t = e.target as HTMLMediaElement; if (t instanceof Element && !underCover(t) && (!autoNav || pressedLately())) TOOK_PLAY.delete(t); }, true);
    // After autoplay moved on, a play with no press of the person's is the site's own: the pause stays ours to give back.
  }
}
function tookMute(m: HTMLMediaElement): void {
  watchTook(m);
  if (!m.muted) { m.muted = true; TOOK_SOUND.add(m); }
}
function tookPause(m: HTMLMediaElement): void {
  watchTook(m);
  if (!m.paused) { m.pause(); TOOK_PLAY.add(m); }
}
/** Hiding was turned off for this page: the sound and play this extension took come back (a refused play stays paused). */
export function giveBackMedia(roots: (Document | ShadowRoot)[]): void {
  for (const r of roots) giveBack(r.querySelectorAll('video, audio') as Iterable<HTMLMediaElement>);
}
/** The sound and play this extension took from these media come back; what the page or the person did stays. */
function giveBack(media: Iterable<HTMLMediaElement>): void {
  for (const m of media) {
    if (TOOK_SOUND.delete(m) && m.muted) { HELD_MUTED.delete(m); m.muted = false; }
    if (TOOK_PLAY.delete(m) && m.paused) m.play()?.catch(() => {});
  }
}

/** Hides spoilers inside `root`. Holds no copy of the matched text. */
export class Scanner {
  private hidden = new Map<Element, HTMLElement | null>(); // element -> its label bar
  private revealed: WeakSet<Element>;
  /**
   * A label over something that takes up no room (a collapsed panel's rows) is a stray yellow bar.
   * Each label follows the size of what it hides: shown while that has a size, tucked away while it does not.
   */
  private sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
    // All sizes are read first, then the bars written: a write between two reads would lay the page out again.
    const narrow: { bar: HTMLElement; el: Element; w: number; h: number }[] = [];
    for (const e of entries) {
      const bar = this.hidden.get(e.target);
      if (!bar || bar.hasAttribute('data-gsb-icon') || (e.contentRect.width === 0 && e.contentRect.height === 0)) continue;
      // A label wider than what it covers would hang over the page: it becomes the eye button. Only that way, never back, so a
      // unit whose width follows its bar's (both in one row) cannot flip between the two.
      // The label is measured from its words, not laid out: a bar hidden while its unit had no size measures 0 on the page.
      // The physical width: for vertical text the inline size is the unit's height, which would make a 19 px column look wide enough.
      const w = (e.target as HTMLElement).offsetWidth || e.borderBoxSize?.[0]?.inlineSize || e.contentRect.width;
      const wide = bar.hasAttribute('data-gsb-short') ? Infinity : this.labelWidth(this.barName.get(bar) ?? bar.textContent ?? '', bar.hasAttribute('data-gsb-line'));
      if (w < wide || bar.hasAttribute('data-gsb-short')) narrow.push({ bar, el: e.target, w, h: (e.target as HTMLElement).offsetHeight || e.contentRect.height });
    }
    for (const e of entries) {
      const bar = this.hidden.get(e.target);
      // An inline unit around block content (Instagram's grid tile links, display:inline) is always 0 x 0 to the watcher: its laid-out
      // box decides (0.1.10: every label of a search grid was hidden), only when it holds the whole label (as wide as its words, twice a
      // label's height) and is shown. A text link or a small inline element keeps its label hidden, as before.
      const t = e.target as HTMLElement;
      const zero = e.contentRect.width === 0 && e.contentRect.height === 0;
      const st = zero && bar && t.offsetWidth > 0 ? getComputedStyle(t) : null;
      let boxed = false;
      if (st && st.display === 'inline' && st.visibility !== 'hidden') {
        // Its content's box (an inline box around a block spans the whole line): the union of its children, or its own for bare text.
        const kids = [...t.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width || r.height);
        const r = kids.length ? kids.reduce((a, b) => ({ left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) }) as DOMRect) : t.getBoundingClientRect();
        boxed = r.bottom - r.top >= 48 && r.right - r.left >= this.labelWidth(this.barName.get(bar!) ?? bar!.textContent ?? '', bar!.hasAttribute('data-gsb-line'));
      }
      if (bar) bar.style.display = boxed ? '' : (e.contentRect.width === 0 && e.contentRect.height === 0) || (bar.hasAttribute('data-gsb-short') && e.contentRect.height === 0) ? 'none' : '';
    }
    for (const n of narrow) this.narrowBar(n.bar, n.el, n.w, n.h);
    this.settleBars(entries.flatMap((e): [Element, HTMLElement][] => { const bar = this.hidden.get(e.target); return bar ? [[e.target, bar]] : []; }));
    // The page grew or shrank (a banner, a late picture or an ad above a unit): units may have moved without a size change of their own.
    if (entries.some((e) => e.target === this.doc.documentElement || e.target === this.doc.body)) this.queueRefit();
    // Bars changed size or showed (eye buttons, a unit laid out): which ones sit at one spot is looked at again after this.
    this.scheduleStack();
  });
  /**
   * On hover or keyboard focus of a cover's bar: a small tip with the reason and "Change this", which opens the options page at the setting
   * that decides this kind of cover (REASON_ANCHOR). It is made when asked for and goes soon after; its words are not in the page text.
   */
  private addChangeTip(bar: HTMLElement, el: Element, why: Why, reason: string, source: Source | null): void {
    const doc = this.doc;
    const anchor = anchorFor(why, source);
    let tip: HTMLElement | null = null;
    let button: HTMLElement | null = null;
    let timer = 0; // the leave timer
    let wait = 0; // the hover delay
    let watch = 0;
    let skip = false; // Tab came back from the button: the tip stays away until the bar has lost focus
    const focused = () => (bar.getRootNode() as Document | ShadowRoot).activeElement ?? doc.activeElement;
    const onScroll = () => drop();
    const drop = () => {
      window.clearInterval(watch);
      window.clearTimeout(timer);
      window.clearTimeout(wait);
      doc.removeEventListener('scroll', onScroll, true);
      tip?.remove();
      tip = null;
      button = null;
      bar.removeAttribute('data-gsb-tipped');
    };
    const hideSoon = () => {
      window.clearTimeout(wait);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!tip) return;
        const a = focused();
        if (!bar.isConnected || !(tip.matches(':hover') || bar.matches(':hover') || a === bar || (!!a && tip.contains(a)))) drop();
      }, 250);
    };
    const open = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      // Only a real press or key: a page script cannot make the extension open its settings.
      if (!e.isTrusted) return;
      drop();
      try { void Promise.resolve(chrome.runtime.sendMessage({ type: 'openSetting', anchor })).catch(() => {}); } catch { /* the extension was reloaded: nothing to open */ }
    };
    const place = (t: HTMLElement) => {
      const r = bar.getBoundingClientRect();
      const win = doc.defaultView;
      const vw = win?.innerWidth ?? 0;
      const vh = win?.innerHeight ?? 0;
      const w = t.offsetWidth || 200;
      let left = r.left;
      let top: number;
      if (bar.hasAttribute('data-gsb-line')) {
        // A collapsed line: the tip beside it, on the same line, never over the line below.
        left = r.right + 6;
        top = r.top;
      } else top = r.bottom + 30 < vh ? r.bottom + 2 : Math.max(0, r.top - 30);
      t.style.setProperty('left', `${Math.max(0, Math.min(left, vw - w - 4))}px`);
      t.style.setProperty('top', `${Math.max(0, top)}px`);
    };
    const show = () => {
      window.clearTimeout(timer);
      if (tip?.isConnected || !bar.isConnected || bar.hasAttribute('data-gsb-stacked')) return;
      const t = doc.createElement('div');
      t.className = 'gsb-tip';
      t.setAttribute('data-reason', reason);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'gsb-change';
      btn.textContent = 'Change this';
      btn.setAttribute('aria-label', `Change this setting (${reason})`);
      // Tied to its cover for a screen reader (B-039): the button is described by a hidden line in the tip with the reason (our words, never the page's).
      const desc = doc.createElement('span');
      desc.id = `gsb-tip-desc-${++tipIds}`;
      desc.className = 'gsb-sr';
      desc.textContent = reason;
      btn.setAttribute('aria-describedby', desc.id);
      btn.addEventListener('click', open);
      btn.addEventListener('keydown', (k) => {
        if (k.key === 'Escape' || (k.key === 'Tab' && !k.shiftKey)) {
          k.preventDefault();
          if (k.key === 'Escape') k.stopPropagation();
          // skip first: the focus event of the bar fires inside bar.focus() and must not bring the tip back
          skip = true;
          drop();
          bar.focus();
          if (focused() !== bar) skip = false;
        } else if (k.key === 'Tab') {
          k.preventDefault();
          bar.focus();
        }
      });
      BAR_ACTS.set(btn, { click: open });
      guardBars(doc);
      t.append(btn, desc);
      // Outside the page's own tree, in the top layer: no ancestor of the page's (a transform, a filter, a clip) can move or hide it, it is
      // never inside a covered part, and the page's sibling rules and text reads never meet it. In a modal dialog (everything outside it is
      // inert) it goes inside that dialog, still in the top layer.
      const host = bar.closest('dialog:modal, [aria-modal="true"]') ?? doc.documentElement;
      host.append(t);
      try {
        t.setAttribute('popover', 'manual');
        (t as HTMLElement & { showPopover?: () => void }).showPopover?.();
      } catch {
        /* an older browser: it stays a fixed box */
      }
      place(t);
      tip = t;
      button = btn;
      // The tip says the reason: an eye button's own hover label goes while it is open (one label, not two).
      bar.setAttribute('data-gsb-tipped', '');
      t.addEventListener('pointerleave', hideSoon);
      t.addEventListener('focusout', hideSoon);
      // It does not follow the page: a scroll puts it away.
      doc.addEventListener('scroll', onScroll, true);
      window.clearInterval(watch);
      // A cover shown (its bar gone) takes its tip with it; so does a bar put out of sight (a suggestion list closed under a pointer that did
      // not move: no leave event comes), and a tip with neither the pointer nor the focus on it or its bar two looks in a row (it was stuck on).
      let away = 0;
      watch = window.setInterval(() => {
        const a = focused();
        const held = bar.matches(':hover') || !!tip?.matches(':hover') || a === bar || (!!a && !!tip?.contains(a));
        away = held ? 0 : away + 1;
        if (!bar.isConnected || !bar.getClientRects().length || bar.hasAttribute('data-gsb-stacked') || away >= 2) drop();
      }, 300);
    };
    // A pointer waits a moment (a pointer passing over a list of bars shows nothing); the keyboard does not.
    bar.addEventListener('pointerenter', (e) => {
      if (!e.isTrusted || skip) return;
      window.clearTimeout(wait);
      wait = window.setTimeout(() => { if (bar.matches(':hover')) show(); }, 350);
    });
    bar.addEventListener('focus', (e) => { if (e.isTrusted && !skip && bar.matches(':focus-visible')) show(); });
    bar.addEventListener('pointerleave', hideSoon);
    bar.addEventListener('blur', () => { skip = false; hideSoon(); });
    bar.addEventListener('keydown', (k) => {
      if (!tip) return;
      if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); drop(); } else if (k.key === 'Tab' && !k.shiftKey && button) {
        button.focus();
        // Only when the focus really went to the button (it cannot in a page that locks focus): else Tab goes on as it would.
        if (doc.activeElement === button) k.preventDefault();
      }
    });
  }

  /** The full label of each bar (its short reason and the eye are made from it). */
  private barName = new WeakMap<HTMLElement, string>();
  /** The label without any hold-to-peek hint or source tag: what the short reason is made from. */
  private barBase = new WeakMap<HTMLElement, string>();
  /** The source tag of a bar ("Strict"), shown after " · " where it fits. */
  private barTag = new WeakMap<HTMLElement, string>();
  /** The short reason a bar draws (with its tag where that fits). */
  private barShort = new WeakMap<HTMLElement, string>();
  /** Bars whose tag is only in the aria-label and the tip (a table, a dialog): never drawn, the short form included. */
  private ariaTagOnly = new WeakSet<HTMLElement>();
  /** `text` with the bar's source tag, if it has one. */
  private tagged(bar: HTMLElement, text: string): string {
    const tag = this.barTag.get(bar);
    return tag ? `${text} · ${tag}` : text;
  }

  /**
   * A label wider than what it covers: at least SHORT_MIN_PX wide and SHORT_MIN_H tall, the reason in a few words inside the cover at its
   * bottom (one line, an ellipsis, the full words in the aria-label); narrower, the eye button. Only ever narrower (full -> short -> eye,
   * never back), so a unit whose width follows its bar's cannot flip. With the reason switched off or a collapsed line: the eye as before.
   */
  private narrowBar(bar: HTMLElement, el: Element, w: number, h: number): void {
    if (bar.hasAttribute('data-gsb-icon')) return;
    const name = this.barName.get(bar) ?? bar.textContent ?? '';
    const collapsed = this.opts.hideMode === 'collapse' || el.hasAttribute('data-gsb-name');
    const short = bar.hasAttribute('data-gsb-short');
    if (!short && w >= this.labelWidth(name, collapsed)) return;
    // The source tag goes first: the full reason without it, when that fits (the aria-label keeps it).
    const tag = this.barTag.get(bar);
    if (!short && tag && name.includes(` · ${tag}`)) {
      const plain = name.replace(` · ${tag}`, '');
      if (w >= this.labelWidth(plain, collapsed)) {
        bar.textContent = plain;
        this.barName.set(bar, plain);
        return;
      }
    }
    // In hold-to-peek mode the hint is part of the label and stays visible: no short form (the eye carries it on hover). A part of a viewer keeps
    // its bar near the top left, where the page's own controls were looked for.
    const hold = (this.opts.revealMode ?? 'click') === 'hold' && this.opts.hideMode === 'blur';
    // A height of 0 is a picture not loaded yet: the short form is tried, and the eye comes if it turns out too low.
    if (this.opts.showReason !== false && !collapsed && !hold && !this.inViewer(el) && el.getClientRects().length <= 1 && w >= SHORT_MIN_PX && (h === 0 || h >= SHORT_MIN_H)) {
      if (!short) {
        const base = this.barBase.get(bar) ?? name;
        const full = this.tagged(bar, shortReason(base));
        bar.setAttribute('data-gsb-short', '');
        // The tag only where it fits; the tip and the aria-label carry it anyway.
        bar.textContent = !this.ariaTagOnly.has(bar) && this.labelWidth(full, true) <= w ? full : shortReason(base);
        this.barShort.set(bar, bar.textContent);
        // The visible words are inside the accessible name (WCAG: label in name).
        bar.setAttribute('aria-label', `${full} (click to show)`);
        this.undecided.set(bar, el);
      }
      bar.style.setProperty('max-width', `${Math.floor(w)}px`);
      return;
    }
    if (short) { bar.removeAttribute('data-gsb-short'); bar.style.removeProperty('max-width'); bar.textContent = this.barName.get(bar) ?? name; bar.setAttribute('aria-label', `${this.tagged(bar, this.barBase.get(bar) ?? name)} (click to show)`); }
    this.iconBar(bar);
  }

  /** The eye button in place of the label: its words stay for screen readers. */
  private iconBar(bar: HTMLElement): void {
    if (!bar.hasAttribute('aria-label')) bar.setAttribute('aria-label', bar.textContent ?? '');
    bar.setAttribute('data-gsb-icon', '');
  }
  private pageContext = false;
  /** Discord: the server, channel, topic or category names the game (see refreshChatPlace). */
  private chatGame = false;
  /** Pictures covered only for that (out of caution): they come off when the place no longer names the game. */
  private cautioned = new Set<Element>();
  /** The page's own verdict, and the one told by the top page when this is a frame inside it. */
  private ownContext = false;
  private outerContext = false;
  /** The page stopped being about the game, but only since the last page check: its covers stay on until the next. */
  private offPending = false;
  /** A turn to "not about the game" is waiting for its second look (see setContext): the caller looks again soon, without waiting for another change of the page. */
  get contextPending(): boolean { return this.offPending; }
  /** Per block: how many headings it held last time, and which of them name the game. */
  private headings = new WeakMap<Element, { n: number; pass: number; ok: boolean; naming: Element[] }>();
  private pass = 0;
  /** Set while a block is re-read because its heading turned up late: texts are looked at again even if unchanged. */
  private forceJoin = false;
  /** Joined text last checked per block (at most MAX_POST_CHARS), so an unchanged block is not matched twice (its length alone let a same-length rewrite through). */
  private joined = new WeakMap<Element, string>();
  /** The scan pass, cover count and context generation at which each block was last joined. */
  private joinedPass = new WeakMap<Element, { pass: number; changes: number; gen: number }>();
  /** Per post: whether it is about the game, and the text that answer was based on (textKey). */
  private about = new WeakMap<Element, { key: number; why: Why | null }>();
  /** Posts holding a weak term that nothing has qualified yet; re-checked if a game mention arrives later. */
  private waiting = new WeakSet<Element>();
  /** When a wide unit's waiting units were last read again (judgePost): once per pass while nothing changed. */
  private rescanPass = new WeakMap<Element, { pass: number; changes: number }>();
  /** Per post: text length at which the "game plus spoiler word" rule was last tried. */
  /** Chat lines judged with a spoiler word but no game mention in reach yet, with a hash of the text they were judged with. */
  private spoilTried = new WeakMap<Element, number>();
  private spoilPass = new WeakMap<Element, { pass: number; changes: number; gen: number }>();
  /** Goes up each time the page context changes: a block or post judged under the old one is read again, even if unchanged. */
  private contextGen = 0;
  private bodyAbout = false;
  /** The thread or guide address a block named the game on (kept for that address: blocks scroll or page away). */
  private blockHit = '';
  /** Blocks already read for the game's name, with the length they had. */
  private readonly blockRead = new WeakMap<Element, number>();
  private blockCheckedAt = 0;
  private blockCheckedFor = '';
  private blockCount = 0;
  private blockLater: ReturnType<typeof setTimeout> | undefined;
  /** Guide parts already judged, with the length of their words and the context they were judged in. */
  private readonly strictRead = new WeakMap<Element, { length: number; gen: number; about: boolean }>();
  private bodyCheckedAt = 0;
  private bodyKey = '';
  private bodyMain: Element | null = null;
  /** Per comment hidden "own content only": the elements marked on the way down to its replies. */
  private marks = new Map<Element, Set<Element>>();
  /** Comments that could not be opened up safely (loose text beside the replies); they stay hidden whole. */
  private whole = new WeakSet<Element>();
  private rescanning = new WeakSet<Element>();
  private shadowSeen = new WeakSet<ShadowRoot>();
  /** Custom elements read before their definition arrived: they may get a shadow root without any change the page watcher sees. */
  private undefinedHosts = new Set<Element>();
  /** The main post of a flat thread page, looked up once per scan pass. */
  private mc: { n: number; el: Element | null; key: string | null; names?: boolean; namesPass: number } | null = null;
  /** A main post just found that holds its comments, not read whole yet (it became one when its first comment arrived): see scan. */
  private mainFresh: Element | null = null;
  /** The site's cards without `threadCards`, and whether these are in `containers` now (see syncCards). */
  private baseCards: string | undefined;
  private threadCardsOn = false;
  /** The main post's block in its list, and the list: the replies are the blocks after it. */
  private anchor: { cell: Element; parent: Element | null } | null = null;
  /** Blocks of that list known to be in the run after the main post, and known to be outside it. */
  /** A post turned up inside the block taken for the main post's own (it grew after it was worked out): see inRun. */
  private anchorStale = false;
  /** Blocks of the list judged to end the replies; one that stops being a boundary (it got a card) is judged again. */
  private ended = new WeakSet<Element>();
  private run = new WeakSet<Element>();
  private out = new WeakSet<Element>();
  /** The thread whose replies are covered now, so replies arriving after the main post is unmounted are still covered. */
  private coverKey: string | null = null;
  /** Threads whose main post the user showed: it is not hidden or covered again on them. */
  private revealedThreads: Set<string>;
  /**
   * Where the comments are named (Facebook), whose main post rule takes any top post box: the post the person showed whole, with its thread and
   * whether it sat in a dialog. Only it (or the post the site builds again in its place) stays shown, not another post box at the same address.
   */
  private shownMain: { el: Element; key: string; dialog: boolean } | null = null;
  /** The picture settings in full: what the content script resolved, the bare scanner's value for any left out. */
  private pics: Pictures;

  constructor(
    private doc: Document,
    private matcher: Matcher,
    private opts: ScanOptions,
  ) {
    // A value given as undefined counts as left out.
    this.pics = { ...BARE_PICTURES, ...Object.fromEntries(Object.entries(opts.pictures).filter(([, v]) => v !== undefined)) };
    if (!doc.getElementById(STYLE_ID)) {
      const st = doc.createElement('style');
      st.id = STYLE_ID;
      (doc.head ?? doc.documentElement).append(st);
    }
    // Always rewritten, so a restart with a new blur strength takes effect.
    const style = doc.getElementById(STYLE_ID);
    if (style) style.textContent = cssFor(opts.blur, opts.playerLayers);
    // A site whose player autoplays the next video (YouTube): who started the watch page counts. On every site a play right after a
    // press of the person's on a cover is a refused try, not a play this extension took (onPlay).
    watchPresses(doc.defaultView);
    this.revealed = opts.keepRevealed ?? new WeakSet();
    this.revealedThreads = opts.shownThreads ?? new Set();
    this.baseCards = opts.containers;
    if (opts.swallowClicks) doc.documentElement.setAttribute(EAT_ATTR, '');
    else doc.documentElement.removeAttribute(EAT_ATTR);
    if (opts.videoLayers) doc.documentElement.setAttribute(LAYERS_ATTR, '');
    else if (opts.clickLayers) doc.documentElement.setAttribute(LAYERS_ATTR, opts.clickLayers);
    else doc.documentElement.removeAttribute(LAYERS_ATTR);
    // This scan makes the bars of open top-layer elements inside its covers (syncTop).
    topMaker = this;
  }

  /**
   * The bar of an open top-layer element `t` inside the cover `unit` (syncTop): a top-layer box of its own (a popover), so the cover on `t`
   * does not blur it; inside a modal (everything outside it is inert), else at the page's root, above the popover or the fullscreen element.
   * A press shows the post, as the cover's own bar does, which is hidden meanwhile (one bar per post). `reopened`: back on top.
   */
  topBar(t: Element, unit: Element, reopened: boolean): void {
    let tb = TOP_BARS.get(t);
    if (!tb) {
      // Taken out again and again: not before the gap is over; a look is asked for then.
      const rm = TOP_REMADE.get(t);
      const wait = rm && rm.n > REMAKE_QUICK ? rm.at + REMAKE_GAP_MS - Date.now() : 0;
      if (rm && wait > 0) {
        // The look is made by whichever scan runs then (a restart in the wait made a new one).
        if (rm.timer === undefined) rm.timer = window.setTimeout(() => { rm.timer = undefined; if (topMaker) syncReaders(this.doc); }, wait);
        return;
      }
      let owner: Element | null = null;
      for (let x: Element | null = unit; x && !owner; x = flatUp(x)) if (this.hidden.has(x)) owner = x;
      // A reply covered with its main post (data-gsb-under) is shown by the post's bar.
      if (!owner && unit.hasAttribute('data-gsb-under') && this.mc?.el && this.hidden.has(this.mc.el)) owner = this.mc.el;
      if (!owner) return;
      const r = t.getRootNode();
      if (r !== this.doc && (r as ShadowRoot).host) this.styleRoot(r as ShadowRoot);
      const behind = this.hidden.get(owner) ?? null;
      const bar = this.doc.createElement('button');
      bar.type = 'button';
      bar.className = 'gsb-bar gsb-top';
      this.wireReveal(owner, bar, (behind && (this.barName.get(behind) ?? behind.textContent)) || 'Hidden');
      // A press from the keyboard is told apart (detail 0): only then does the focus go into the element once it is shown.
      const acts = BAR_ACTS.get(bar);
      const press = acts?.click;
      if (acts && press) acts.click = (e) => { if ((e as MouseEvent).detail === 0) KEYED_BARS.add(bar); press(e); };
      bar.setAttribute('popover', 'manual');
      (isTop(t, ':modal') ? t : this.doc.documentElement).append(bar);
      behind?.setAttribute('data-gsb-behind', '');
      tb = { bar, owner: this, behind };
      TOP_BARS.set(t, tb);
      reopened = true;
    }
    const bar = tb.bar as HTMLElement & { showPopover?: () => void; hidePopover?: () => void };
    if (reopened || !isTop(bar, ':popover-open')) {
      try {
        if (isTop(bar, ':popover-open')) bar.hidePopover?.();
        bar.showPopover?.();
      } catch {
        /* an older browser: no top layer for it either */
      }
    }
    const b = t.getBoundingClientRect();
    bar.style.setProperty('left', `${Math.max(0, b.left + 8)}px`, 'important');
    bar.style.setProperty('top', `${Math.max(0, b.top + 8)}px`, 'important');
  }

  /** `threadCards` are cards on a thread page only: added to the cards when the address is one, taken out when it is not. */
  private syncCards(): void {
    const extra = this.opts.threadCards;
    if (!extra || !this.baseCards) return;
    const on = this.threadKey() !== null;
    if (on === this.threadCardsOn) return;
    this.threadCardsOn = on;
    this.opts.containers = on ? `${this.baseCards}, ${extra}` : this.baseCards;
  }

  /** Goes up whenever a cover is put on or taken off, so the page watcher re-reads them for screen readers only then. */
  changes = 0;

  get count(): number {
    return this.hidden.size;
  }

  /** Why-kinds of each hidden item, for the popup's counts. Group names only, never the matched words. */
  private hideKeys = new WeakMap<Element, HideKey[]>();

  /** How many hidden items fall under each group (an item can count under more than one). */
  get groups(): HiddenTally {
    const t: HiddenTally = {};
    for (const el of this.hidden.keys()) addKeys(t, this.hideKeys.get(el) ?? []);
    return t;
  }

  /** The page's description tags as last read, and the path and title the page had when they last changed (see refreshPageContext). */
  private metaSeen = { tags: '', path: '', title: '' };

  /**
   * The page judge: is the whole page about the game? Read from what the page says about itself
   * (title, heading, description, address) and, on ordinary sites, from the article text.
   */
  refreshPageContext(): boolean {
    const d = this.doc;
    // The video the watch page opened on (see watchMovedOn).
    if (!this.watchKey) this.watchKey = this.videoKey();
    // The three tags in one search of the page (asked on every pass; a page without them was searched to the end three times).
    const metas = [...d.querySelectorAll('meta[name="description"], meta[property="og:title"], meta[property="og:description"]')];
    const title = this.realTitle && d.title === this.realTitle.label ? this.realTitle.title : d.title;
    // A site that moves on without a reload and leaves the tags of the first page in place (Adapter `staleTags`: Reddit, from a game
    // thread to its home feed): there they no longer count once both the path and the title differ from when they last changed (a page
    // that only tidies its own address keeps its title, and its tags). Other sites keep the same tags on every page on purpose.
    const tags = metas.map((m) => m.getAttribute('content') ?? '').join('\n');
    const path = d.location?.pathname ?? '';
    if (tags !== this.metaSeen.tags) this.metaSeen = { tags, path, title };
    const metaHere = !this.opts.staleTags || this.metaSeen.path === path || this.metaSeen.title === title;
    const meta = (sel: string) => (metaHere ? metas.find((m) => m.matches(sel))?.getAttribute('content') ?? '' : '');
    // The path, and of the query only what someone searched for: a referrer or tracking parameter (?ref=, ?utm_...) is not what
    // the page is about. A path that will not decode ("/50%-off") is read as it is.
    const asked = [...new URLSearchParams(d.location?.search ?? '')].filter(([k]) => SEARCH_PARAMS.has(k.toLowerCase())).map(([, v]) => v);
    // A site's own search page (the adapter's searchPath: Twitch) is a list of results, each judged on its own words: what was searched
    // for, in the address and echoed in the title, heading or description, does not make it about the game. A search engine's results
    // page keeps the query (its results are all about it).
    const ownSearch = !!this.opts.searchPath && asked.some((q) => q.trim()) && this.opts.searchPath.test(d.location?.pathname ?? '');
    const drop = ownSearch ? (t: string) => withoutQuery(t, asked) : (t: string) => t;
    const address = `${safe(d.location?.pathname ?? '')} ${ownSearch ? '' : asked.join(' ')}`;
    const self = [title, this.headingText(d.querySelector('h1')), meta('meta[name="description"]'), meta('meta[property="og:title"]'), meta('meta[property="og:description"]')].map(drop).concat(address).join(' ');
    const pending = this.offPending;
    // A feed that mixes everything (a site's home page) is never about the game as a whole: each post decides.
    const feed = !!this.opts.feeds?.test(path);
    if (this.opts.embeds) this.refreshChatPlace();
    this.setContext({ own: !feed && (!!this.opts.gameMap || this.matcher.marksPage(self) || this.articleAbout() || this.blocksAbout()) });
    // Still not about the game one pass later: now the page covers come off (a quick turn back never shows them).
    if (pending && this.offPending) {
      this.offPending = false;
      this.pageContext = false;
      this.contextChanged(false);
    }
    return this.ownContext || this.outerContext;
  }

  /**
   * Discord: is the open channel in a game place (its server, channel, topic or category names the game)? Read again on every page check, so a
   * channel switch (the address changes in place) is followed. On a turn every message's pictures are judged again; off, the caution covers go.
   */
  private refreshChatPlace(inScan = false): void {
    this.placePath = this.doc.location?.pathname ?? '/';
    const place = readChatPlace(this.doc, this.doc.location?.pathname ?? '/');
    const now = isGamePlace(place, (t) => this.matcher.namesGame(t) || this.matcher.marksPage(t));
    if (now === this.chatGame) return;
    this.chatGame = now;
    if (!now) {
      for (const el of this.cautioned) if (el.isConnected && this.hidden.has(el) && !this.revealed.has(el) && ['near-game', 'spoiler-word'].includes(el.getAttribute('data-gsb-why') ?? '')) this.uncoverEl(el);
      this.cautioned.clear();
      this.changes++;
    }
    // Found while reading a message (a channel switch before the next page check): the page is read again once this read is done.
    if (this.pass) { if (inScan) queueMicrotask(() => this.rescanAll()); else this.rescanAll(); }
  }

  /** The address the place was last read at: a switch is noticed while reading messages too, not only at the next page check. */
  private placePath = '';
  private placeFresh(): void {
    if ((this.doc.location?.pathname ?? '/') !== this.placePath) this.refreshChatPlace(true);
  }

  /**
   * Discord: a picture of a link preview or an attachment. Outside a game place an official store or publisher preview is let through (its words
   * are still read with the message). In a game place every one is covered out of caution, a library GIF excepted (its label decides). True when handled here.
   */
  private embedMedia(el: Element): boolean {
    const at = this.lightHost(el);
    if (!at.closest(ACCESSORIES)) return false;
    this.placeFresh();
    // Only a link preview Discord unfurled from the message's own link (never a bot's embed, never a forwarded upload), and never in a game
    // place: a bot or webhook can write the store link in the message too, so there every picture is covered out of caution.
    const emb = at.closest(LINK_PREVIEW);
    const msg = this.opts.chatLines ? at.closest(this.opts.chatLines) : null;
    if (!this.chatGame && emb && msg && isOfficialEmbed(emb, msg)) return true;
    if (!this.chatGame) return false;
    if (this.skip(at) || isEmote(el)) return true;
    if (this.mediaVerdict(el) === 'clean') return false;
    if (!this.bigMedia(el)) return false;
    this.hideMedia(at, this.pictureRes((g) => g.mediaNearGame !== 'off'), 'near-game');
    const c = at.closest('[data-gsb]') ?? at.querySelector('[data-gsb]');
    if (c) this.cautioned.add(c);
    return true;
  }

  /** What each embed's text was when last judged (a hash of it): judged again only when it changed. */
  private embedRead = new WeakMap<Element, number>();

  /** Discord: the embeds (link previews, forwarded messages) of the messages in or around `root`, each judged as a whole (see judgeEmbed). */
  private judgeEmbeds(root: Element): void {
    const lines = this.opts.chatLines;
    if (!lines || this.pics.thumbsOnly) return;
    this.placeFresh();
    const msgs = new Set<Element>();
    const own = root.closest(lines);
    if (own) msgs.add(own);
    root.querySelectorAll(lines).forEach((m) => msgs.add(m));
    for (const m of msgs) for (const e of embedsIn(m)) this.judgeEmbed(m, e);
  }

  /**
   * One embed, read to its end (a message is read only to its first 2000 characters), judged two ways and the stricter one taken: by Discord's
   * own rule for a message (its chat level), and as on the site it shows: X's rule for a display name written as a spoiler (glued names split),
   * and a picture next to the game (its text names the game: its pictures are covered, as on X, YouTube or Reddit). An official store or
   * publisher embed is read the same way; only its pictures are let through, outside a game place (see embedMedia).
   */
  private judgeEmbed(msg: Element, emb: Element): void {
    if (this.skip(msg)) return;
    const text = embedText(emb);
    const hash = textHash(text);
    if (this.embedRead.get(emb) === hash) return;
    this.embedRead.set(emb, hash);
    return this.keyed(() => this.embedRead.delete(emb), () => {
      const found = this.matcher.inspect(text);
      const level = this.chatLevel(msg);
      const ctx = this.pageContext || this.gamePlace(msg);
      let res = this.matcher.decide(found, ctx, ctx, level);
      let why: Why = found.strong.size ? 'alone' : found.context ? 'mention' : level ? 'chat' : 'page';
      const site = adapterFor(SOURCE_HOST[embedSource(emb)] || 'h.invalid');
      if (!res && site?.names) {
        const author = emb.querySelector(EMBED_AUTHOR);
        const named = author ? this.nameSpoiler(` ${this.textOf(author, 400)}`) : null;
        if (named) { res = named; why = 'spoiler-word'; }
      }
      if (res) {
        this.hide(this.containerFor(msg), this.settleStrict(res, msg), why, emb);
        return;
      }
      if (!found.context || (!this.chatGame && isOfficialEmbed(emb, msg)) || this.pics.mediaNearGame === 'off' || !this.matcher.judgesPosts || !this.pics.hideImages) return;
      for (const m of this.mediaIn(emb)) {
        if (this.skip(m) || isEmote(m) || this.mediaVerdict(m) === 'clean' || !this.bigMedia(m)) continue;
        this.hideMedia(this.lightHost(m), this.pictureRes((g) => g.mediaNearGame !== 'off'), 'near-game');
      }
    });
  }

  /**
   * The page this frame sits in (the top page) is, or is not, about the game. A frame cannot read it
   * across origins, so it is told. When that turns the frame's own answer to yes, the frame is read again.
   */
  setOuterContext(about: boolean): void {
    this.setContext({ outer: about });
  }

  /**
   * The one way the page context is set: from the page itself, from the top page, or both. A turn to "not about
   * the game" after the first scan only waits here; the next page check makes it count, if it still holds.
   */
  private setContext(next: { own?: boolean; outer?: boolean }): void {
    const was = this.pageContext;
    this.ownContext = next.own ?? this.ownContext;
    this.outerContext = next.outer ?? this.outerContext;
    const now = this.ownContext || this.outerContext;
    this.offPending = was && !now && this.pass > 0;
    if (this.offPending) return;
    this.pageContext = now;
    if (was !== now) this.contextChanged(now);
  }

  /**
   * The page has turned out to be about the game: weak terms read earlier now count, so everything is read again.
   * Every turn counts, also a second one on a single-page site. Before the first scan there is nothing read yet
   * to read again (a frame told at its start). No longer about the game: what was hidden only because of the page
   * (label "page") comes off, and the page is read again, since another rule may still hide it or what it held.
   */
  private contextChanged(about: boolean): void {
    if (!this.pass) return;
    if (!about) {
      let off = false;
      for (const [el, bar] of this.hidden) {
        // Covers that rested on the page being about the game: the page cover itself, and a picture or a result's picture beside it. What
        // stands by its own words (a name next to the picture, a post that names the game) is covered again by the read below.
        const why = el.getAttribute('data-gsb-why');
        if (why !== 'page' && why !== 'near-game' && why !== 'media') continue;
        if (this.revealed.has(el) || this.mapCovered.has(el)) continue;
        this.uncoverEl(el, bar);
        off = true;
      }
      if (!off) return;
      this.changes++;
    }
    this.rescanAll();
  }

  /**
   * The page's context changed: everything already read is read again, inside the shadow roots too. A parent scan
   * never enters a root it has seen, so the known ones are scanned on their own (once each: not those found just now).
   */
  private rescanAll(): void {
    this.contextGen++;
    const known = this.knownShadows();
    if (this.doc.body) this.scan(this.doc.body);
    for (const r of known) this.scan(r);
  }

  /**
   * A check's work after it wrote its key (the text it judged, so the same text is not judged twice): when the work throws, `drop` lets the key
   * go first, so the read again judges it (review Q2 of 5d209622: the backlog read the node again, found the key and skipped it, and the node
   * stayed uncovered until its text changed).
   */
  private keyed<R>(drop: () => void, work: () => R): R {
    try {
      return work();
    } catch (e) {
      drop();
      throw e;
    }
  }

  /** The open shadow roots this scanner has read (a read of a node around one does not enter it again). */
  knownShadows(): ShadowRoot[] {
    return shadowRoots().filter((r) => this.shadowSeen.has(r));
  }

  /**
   * What a block's headings say, cached. A block that is a page wrapper (very long, or holding many
   * blocks of its own) is not a section and marks nothing. The heading count is re-read at most once per scan pass.
   */
  private blockHeadings(block: Element): { n: number; pass: number; ok: boolean; naming: Element[] } {
    let e = this.headings.get(block);
    if (e && (e.pass === this.pass || !e.ok)) return e;
    const heads = block.querySelectorAll(HEADING_SELECTOR);
    if (e && e.n === heads.length) {
      e.pass = this.pass;
      return e;
    }
    const ok = (block.textContent?.length ?? 0) <= SECTION_MAX_CHARS && block.querySelectorAll(SECTION_SELECTOR).length <= SECTION_MAX_BLOCKS;
    const naming: Element[] = [];
    // A heading marks only the block it is the own heading of, not the blocks around that one.
    for (let i = 0; ok && i < heads.length && i < 40; i++) {
      const h = heads[i]!;
      if (h.closest(SECTION_SELECTOR) === block && this.matcher.hasContext(this.textOf(h, HEADING_READ_CHARS))) naming.push(h);
    }
    e = { n: heads.length, pass: this.pass, ok, naming };
    this.headings.set(block, e);
    return e;
  }

  /**
   * A heading that names the game marks the section under it. True if `el` sits in one of its nearest
   * blocks after such a heading. Only asked when the text holds a weak name.
   */
  private headingAbout(el: Element): boolean {
    let block = el.closest(SECTION_SELECTOR);
    for (let depth = 0; block && depth < HEADING_BLOCKS; depth++, block = block.parentElement?.closest(SECTION_SELECTOR) ?? null) {
      for (const h of this.blockHeadings(block).naming) {
        // Only content after the heading, and not the heading itself.
        if (h.isConnected && h !== el && !h.contains(el) && h.compareDocumentPosition(el) & 4 /* FOLLOWING */) return true;
      }
    }
    return false;
  }

  /** A weak name (or a short case-sensitive one) under a heading that names the game: hide it. Only at Medium and Strict, on a page not about the game as a whole. */
  private headingHide(parent: Element, found: Found, at: Element): boolean {
    if (!(found.weak.size || found.short?.size) || this.pageContext || !this.matcher.judgesPosts || !this.headingAbout(parent)) return false;
    const res = this.matcher.decide(found, true);
    if (!res) return false;
    this.hide(this.containerFor(parent), this.settleStrict(res, parent), 'heading', at);
    return true;
  }

  /** A heading naming the game has turned up: what is already under it is read again, once. */
  private headingArrived(parent: Element): void {
    const block = parent.closest(SECTION_SELECTOR);
    if (!block || this.rescanning.has(block)) return;
    this.headings.delete(block);
    this.rescanning.add(block);
    const before = this.forceJoin;
    this.forceJoin = true;
    try {
      this.scan(block);
    } finally {
      this.forceJoin = before;
      this.rescanning.delete(block);
    }
  }

  /**
   * An article that keeps naming the game is about it even if its headline does not say so.
   * Not used on sites with a post rule: there the "main" area is a feed of unrelated posts.
   */
  private articleAbout(): boolean {
    if (this.opts.containers) return false;
    const main = this.doc.querySelector('article, main, [role="main"]') ?? this.doc.body;
    // Which article this is: its box, the address, the title and heading. Text that only goes (a page dropping what scrolled
    // away) keeps the answer; another article in its place (a single-page site moving on) is read at once.
    const key = `${this.doc.location?.href ?? ''}\n${this.doc.title}\n${this.doc.querySelector('h1')?.textContent?.trim() ?? ''}`;
    const same = key === this.bodyKey && main === this.bodyMain;
    if (same && this.bodyAbout) return true;
    const now = Date.now();
    if (same && now - this.bodyCheckedAt < 1500) return this.bodyAbout;
    this.bodyCheckedAt = now;
    this.bodyKey = key;
    this.bodyMain = main;
    const f = this.matcher.inspect(main ? this.textOf(main, PAGE_READ_CHARS) : '');
    // Several mentions, and often enough that it is the subject and not one story among many.
    this.bodyAbout = f.mentions >= 3 && f.mentions * 400 >= f.words;
    return this.bodyAbout;
  }

  /** A thread or guide where one block names the game (Adapter.contextBlocks). */
  private blocksAbout(): boolean {
    const { contextBlocks, contextPath } = this.opts;
    // The path only: the pages of one thread (?ctp=2) are one thread.
    const path = this.doc.location?.pathname ?? '';
    if (!contextBlocks || !contextPath?.test(path)) return false;
    // One guide of many under one path is told apart by its id.
    const at = path + (new URLSearchParams(this.doc.location?.search ?? '').get('id') ?? '');
    if (this.blockHit === at) return true;
    // Not read again within a moment unless blocks have come or gone (a long thread is looked at on every pass).
    const blocks = this.doc.querySelectorAll(contextBlocks);
    const now = Date.now();
    if (this.blockCheckedFor === at && this.blockCount === blocks.length && now - this.blockCheckedAt < 800) {
      // Text filled in or swapped without a new block: one more look a moment later.
      if (!this.blockLater) this.blockLater = setTimeout(() => { this.blockLater = undefined; this.refreshPageContext(); }, 850);
      return false;
    }
    this.blockCheckedAt = now;
    this.blockCheckedFor = at;
    this.blockCount = blocks.length;
    for (const el of blocks) {
      const length = (el.textContent ?? '').length;
      if (this.blockRead.get(el) === length) continue;
      this.blockRead.set(el, length);
      if (!this.matcher.namesGame(this.plainText(el))) continue;
      this.blockHit = at;
      return true;
    }
    return false;
  }

  /** A part's words without our own bars and without the site's people's names (Adapter.names): a name is never read as a mention. */
  private plainText(el: Element): string {
    const read = el.cloneNode(true) as Element;
    const names = this.opts.names;
    for (const x of read.querySelectorAll(names ? `.gsb-bar, ${names}` : '.gsb-bar')) x.remove();
    return read.textContent ?? '';
  }

  /** Guide parts (Adapter.strictBlocks) on a page about the game, or naming it: judged as a story article's parts are. */
  private coverStrict(root: Node): void {
    const { strictBlocks, threadStrictBlocks } = this.opts;
    const inThread = !!threadStrictBlocks && (this.doc.location?.pathname ?? '').includes('/discussions/');
    const sel = inThread ? (strictBlocks ? `${strictBlocks}, ${threadStrictBlocks}` : threadStrictBlocks) : strictBlocks;
    if (!sel) return;
    const at = root.nodeType === 1 ? (root as Element) : root.parentElement;
    if (!at) return;
    const own = at.closest(sel);
    for (const el of own ? [own] : at.querySelectorAll(sel)) {
      if (this.hidden.has(el) || this.revealed.has(el)) continue;
      // A note or caption inside a part already covered (or shown by the person) is not covered a second time.
      if (el.parentElement?.closest('[data-gsb], [data-gsb-revealed]')) continue;
      // Read again only when its words or the page's context changed.
      const seen = this.strictRead.get(el);
      const length = (el.textContent ?? '').length;
      if (seen && seen.length === length && seen.gen === this.contextGen && seen.about === this.pageContext) continue;
      this.strictRead.set(el, { length, gen: this.contextGen, about: this.pageContext });
      const text = this.plainText(el);
      // In a list (no page context) a tile that itself names the game is still judged strictly.
      if (this.pageContext || this.matcher.namesGame(text)) this.coverEntry(el, false, text);
    }
  }

  /** An entry of a fan map (content/site-entries.ts): covered for its category, or when its words read as story. */
  coverEntry(el: Element, byKind: boolean, words?: string, ofMap = false): void {
    // "Cover pictures only, never words": an entry is words.
    if (this.pics.thumbsOnly || this.revealed.has(el) || (this.hidden.has(el) && !ofMap)) return;
    const text = words ?? el.textContent ?? '';
    const story: MatchResult = { categories: ['story'], custom: false };
    const res: MatchResult | null = byKind ? story : this.articleJudge(text, false) ?? (mapFate(text) || mapHint(text) ? story : null);
    // Already covered (by the page's own pass, a heading for one): the fan map's judgment still holds it (see below).
    if (this.hidden.has(el)) {
      if (res) this.mapCovered.add(el);
      return;
    }
    this.mapCovered.delete(el);
    if (res) {
      this.hide(el, res, 'page');
      // A fan map's entry stands by its own judgment (its category or its words), not by the page being about the game: its cover stays when
      // the page check turns to "not about the game" (a retitled entry page, a node added to the head). Steam's strict parts (ofMap off) come off.
      if (ofMap) this.mapCovered.add(el);
    }
  }

  /** Entries a fan map's own judgment covered (see coverEntry). */
  private readonly mapCovered = new WeakSet<Element>();

  scan(root: Node): void {
    if (this.unfinished.size) this.finishCovers(root);
    if (this.opts.playerLayers?.preview && !this.hoverOn) {
      this.hoverOn = true;
      this.doc.addEventListener('pointerover', this.onHover, { capture: true, signal: this.playAbort.signal });
    }
    this.syncCards();
    this.coverStorySections(root);
    this.coverStrict(root);
    this.scanRoot(root);
    // A main post that holds its comments became one only now (its first comment arrived), outside what was read: read it whole too.
    const fresh = this.freshToRead;
    this.freshToRead = null;
    if (fresh?.isConnected) this.scanRoot(fresh);
    // A cover can arrive while the pointer is on its card.
    if (this.hoverCard) this.markHover();
  }

  /** The card under the pointer, on a site with a hover player (PlayerLayers.preview). */
  private hoverCard: Element | null = null;
  private hoverOn = false;

  private onHover = (e: Event): void => {
    const t = e.target;
    const pl = this.opts.playerLayers;
    if (!(t instanceof Element) || !pl?.preview) return;
    // The hover player laid over the card: the pointer is still on that card.
    if (t.closest(pl.preview)) return;
    this.hoverCard = this.opts.containers ? t.closest(this.opts.containers) : null;
    this.markHover();
  };

  /** The hover player is hidden while the card under the pointer is covered, whole or in part (its thumbnail), and not shown or peeked. */
  private markHover(): void {
    const c = this.hoverCard;
    const covers = c?.isConnected ? [...(c.closest('[data-gsb]') ? [c.closest('[data-gsb]')!] : []), ...c.querySelectorAll('[data-gsb]')] : [];
    const on = covers.some((h) => this.hidden.has(h) && !this.revealed.has(h) && !h.hasAttribute('data-gsb-peek'));
    const root = this.doc.documentElement;
    if (root.hasAttribute(HOVER_ATTR) !== on) root.toggleAttribute(HOVER_ATTR, on);
  }

  /** See scan: a fresh main post outside the root just read. */
  private freshToRead: Element | null = null;

  private readable: RegExp[] | null = null;
  private longer: RegExp[] | null = null;
  private heavyAt = 0;
  private heavyTimer = 0;

  /** An article about the game that is read on its own terms (sentence covers, items, captions): not for a person who asked for more. */
  private get relaxed(): boolean {
    return !!this.article && !this.addOnly && this.opts.articleRelax !== false && this.pics.mediaNearGame !== 'page';
  }

  /** The text of an article about the game, while this page is one. */
  private article: Element | null = null;
  /** The article's story sections, as last found (coverStorySections). */
  private sections: Element[] | null = null;
  private sectionsTitle = '';
  private heading: Element | null = null;
  /** The page's own heading and title, as the article gate reads them (asked cheaply: the heading is kept once found). */
  private title(): string {
    if (!this.heading?.isConnected) this.heading = this.doc.getElementById('firstHeading');
    return `${this.heading?.textContent ?? ''}\n${this.doc.title}`;
  }

  /**
   * An article about the game: a prose block the text rules would cover is judged sentence by sentence instead, so the rest of the paragraph
   * stays readable. A sentence is covered for a listed name (read as on a page about the game) or a story word; news of trailers and leaks
   * alone is not a reason here. False when the whole block must be covered: a sentence that cannot be wrapped alone, or a match that no
   * single sentence holds (the block's own reason, spoiler words excepted).
   */
  private hideSentences(block: Element, why: Why): boolean {
    const all = sentences(block);
    const flagged = all.map((s) => {
      const res = this.articleJudge(s.text);
      return res ? { s, res } : null;
    }).filter((x): x is NonNullable<typeof x> => !!x);
    if (!flagged.length) {
      // Nothing in any sentence and nothing in the block as a whole (only names it may keep readable): left shown.
      if (why !== 'spoiler-word' && this.articleJudge(block.textContent ?? '')) return false;
      this.declined = true;
      return true;
    }
    // One sentence that is the whole block: the block's own cover says it better than a wrapper.
    if (all.length === 1) return false;
    // Only words added since 0.1.27 flag a sentence, and before them the block had a reason of its own: it stays covered whole. The words may
    // add covers, never take one off the sentences beside them. Whatever asked: the block read as one text (checkJoined) has no turn after a
    // sentence is wrapped. Read to its end, without our own labels: "story spoiler" on a covered sentence is no reason.
    if (!flagged.some(({ s }) => this.articleJudge(s.text, true, true)) && this.articleJudge(this.joinedText(block, Infinity), true, true)) return false;
    // Last first: wrapping splits text nodes, never the offsets before them.
    for (const { s, res } of flagged.reverse()) {
      const wraps = wrappersIn(block, s);
      const wrap = wraps.length === 1 && (wraps[0]!.textContent ?? '').includes(s.text) ? wraps[0]! : wraps.length ? null : wrapSentence(block, s);
      if (!wrap) return false;
      if (this.hidden.has(wrap) || this.revealed.has(wrap) || wrap.hasAttribute('data-gsb-revealed')) continue;
      // Covered as a nameplate is: inline, with its small label in the line.
      wrap.setAttribute('data-gsb-name', '');
      this.hide(wrap, res, why === 'spoiler-word' ? why : 'page', wrap);
      this.hidden.get(wrap)?.setAttribute('data-gsb-name', '');
      this.askNotes();
    }
    return true;
  }

  /**
   * A stretch of an article about the game: a listed name (read as on a page about the game), a story word, or story talk (article-words.ts).
   * News of trailers and leaks alone is not a reason. With `earlier`, only the story words 0.1.27 had are asked.
   */
  private articleJudge(whole: string, mayMask = true, earlier = false): MatchResult | null {
    // A word of the person's own is never made readable by a name inside it.
    const raw = this.matcher.decide(this.matcher.inspect(whole), true, true);
    if (raw?.custom) return raw;
    // Any other entry that holds a readable name (a longer name) still covers.
    if (this.opts.nearEntries?.length && beyondNames(whole, (this.longer ??= nameRegexes(this.opts.nearEntries)), [...nameRegexes(this.opts.readableNames?.full ?? []), ...firstNameRegexes(this.opts.readableNames?.first ?? [])])) return raw ?? { categories: ['story'], custom: false };
    const text = !mayMask ? whole : maskNames(whole, (this.readable ??= [...nameRegexes(this.opts.readableNames?.full ?? []), ...firstNameRegexes(this.opts.readableNames?.first ?? [])]));
    const found = this.matcher.inspect(text);
    const spoils = [...found.spoil].some((c) => c !== 'leaks' && c !== 'trailers');
    return this.matcher.decide(found, true, true) ?? (this.matcher.coversStory && (spoils || (earlier ? earlierStoryTalk(text) || earlierCastCredit(text) : storyTalk(text) || castCredit(text))) ? { categories: ['story'], custom: false } : null);
  }

  /**
   * In an article about the game, what the ordinary rules would cover is judged again on the article's terms. True when that is done with it:
   * a prose block covered sentence by sentence, or an item, or a picture, left shown because its own words (a reference's title, a
   * picture's caption) hold nothing.
   */
  private articleRules(el: Element, why: Why): boolean {
    if (!this.relaxed || !this.article?.contains(el) || this.hidden.has(el) || this.revealed.has(el) || el.hasAttribute(SENTENCE_ATTR)) return false;
    if (why === 'near-game' || why === 'media') {
      // A picture with no words of its own is covered as before.
      const caption = captionText(el);
      if (!hasWords(caption) || this.articleJudge(caption)) return false;
    } else if (!SENTENCE_WHY.has(why)) return false;
    else if (el.matches(PROSE)) return this.hideSentences(el, why);
    // A figure (or a skin's picture box) is its caption.
    else if (el.matches('figure, .thumb, .gallerybox')) {
      if (this.articleJudge(captionText(el))) return false;
    }
    else {
      const item = el.closest('li, td, th, dt');
      // A list item, a table cell or a reference keeps the announced names covered: only sentences of prose and captions may show them.
      if (!item || !this.article.contains(item) || this.articleJudge(itemText(item), false) || this.titleTalk(item)) return false;
    }
    this.declined = true;
    return true;
  }

  /** The notes a covered sentence cites are looked at again shortly (they follow the sentence). */
  private askNotes(): void {
    if (this.heavyTimer) return;
    this.heavyTimer = window.setTimeout(() => { this.heavyTimer = 0; if (this.article) this.coverStorySections(); }, 250);
  }

  /** A reference whose own title speaks of the story or a character. */
  private titleTalk(item: Element): boolean {
    return this.matcher.coversStory && !!item.closest(REFERENCE_LIST) && !!item.querySelector('cite') && TITLE_TALK.test(itemText(item));
  }

  /** Story talk with no listed name never reaches the ordinary rules: asked for each text of the article. */
  private articleTalk(parent: Element, text: string): void {
    if (!this.article?.contains(parent) || !this.matcher.coversStory) return;
    const entry = parent.closest('li, dd, td, th');
    const entryText = entry && this.article.contains(entry) ? boundedEntryText(entry) : null;
    if (entry && entryText !== null && actingEntry(entryText)) {
      this.hide(this.containerFor(entry), { categories: ['story'], custom: false }, 'page', entry);
      return;
    }
    const item = TITLE_TALK.test(text) ? parent.closest('li') : null;
    if (!storyTalk(text) && !castCredit(text) && !(item && this.titleTalk(item))) return;
    this.hide(this.containerFor(parent), { categories: ['story'], custom: false }, 'page', parent);
  }

  /**
   * An article about the game: its story sections are covered whole (story-article.ts), whatever their words, before anything in them is
   * read. Asked with every read: a section's markup can arrive piece by piece. Not with the story topic off or in pictures-only mode.
   */
  coverStorySections(root?: Node): void {
    // A part that cannot change which sections tell the story reads with the ones already found: asking again for every part took 12 of
    // the 14 seconds a long article's read needed, and its reference list stayed readable until then. A part that can (a heading, a
    // section, a new child of the article's box, the box itself) is judged below, before it is drawn.
    // Nor one with a heading or a story box beside it (a wrapper's own flat section), nor one read after the page was retitled.
    if (root && this.article?.isConnected && this.sections && this.title() === this.sectionsTitle && !mayChangeSections(root, this.article) && !besideHeading(root, this.article)) {
      this.coverCategories();
      if (this.matcher.coversStory && mayChangeNotes(root, this.article)) this.coverStory(this.article, this.sections.filter((x) => x.isConnected), root);
      return;
    }
    // Nearly free on every other page: the article's own box is asked for by its id.
    let world = false;
    const body = this.pics.thumbsOnly || !this.doc.getElementById('mw-content-text') ? null : articleBody(this.doc, (title) => this.titleIsGame(title) || (world = worldTitle(title, this.doc.location?.hostname ?? '')));
    const known = body === this.article;
    this.article = body;
    // An article known only by its title's hash (world-titles.ts) gains covers and loses none: the ordinary rules stay as they are.
    this.addOnly = !!body && world;
    this.sections = null;
    if (!body) return;
    this.sectionsTitle = this.title();
    // With story covering off there are no sections to find, but the article is judged once all the same.
    // On a world article the fact box is about its subject (who it is, who plays it, what it is tied to): covered whole with the track listings.
    this.sections = this.matcher.coversStory
      ? [...storySections(body, this.addOnly ? (t) => this.matcher.namesGame(t) : undefined), ...wholeTables(body, this.addOnly)]
      : [];
    this.coverCategories();
    if (this.matcher.coversStory) this.coverStory(body, this.sections, root, known);
  }

  /**
   * The category list under an article about the game itself (not under a world article): its links tell premise and events. It is outside
   * the article's own text, and the page's last part: asked by its id with every read, so it does not wait for its own turn.
   */
  private coverCategories(): void {
    const el = this.article && !this.addOnly && this.matcher.coversStory ? this.doc.getElementById('catlinks') : null;
    if (el?.querySelector('li') && !this.skip(el)) this.hide(el, { categories: ['story'], custom: false }, 'story-section', el);
  }

  /** Covers the story sections and, at most about every 150 ms, what hangs on them (the notes, names and contents). */
  private coverStory(body: Element, sections: readonly Element[], root?: Node, known = true): void {
    let notes = !known || !root || mayChangeNotes(root, body);
    // The notes, names and contents are rebuilt at most about every 150 ms while a page streams in; a later one is asked for once.
    const now = Date.now();
    if (notes && known && root && now - this.heavyAt < 150) {
      notes = false;
      if (!this.heavyTimer) this.heavyTimer = window.setTimeout(() => { this.heavyTimer = 0; if (this.article) this.coverStorySections(); }, 170);
    } else if (notes) this.heavyAt = now;
    for (const section of notes ? [...sections, ...storyContents(this.doc, sections), ...storyNotes(body, sections)] : sections) {
      if (this.skip(section)) continue;
      this.hide(section, { categories: ['story'], custom: false }, 'story-section', section);
    }
  }

  private addOnly = false;
  private lastTitle: { title: string; game: boolean } | null = null;
  private titleIsGame(title: string): boolean {
    if (this.lastTitle?.title !== title) this.lastTitle = { title, game: this.matcher.namesGame(title) };
    return this.lastTitle.game;
  }

  private scanRoot(root: Node): void {
    // A box can become a post only when its last piece arrives (Bluesky search: a post is the box holding its like button, which
    // can come after the words and pictures): when that piece lands, the whole post is read, now as a post.
    const maker = this.opts.postMaker;
    if (maker && this.opts.containers && root.nodeType === 1 && ((root as Element).matches(maker) || (root as Element).querySelector(maker))) {
      const card = (root as Element).closest(this.opts.containers!);
      if (card && card !== root) root = card;
    }
    this.pass++;
    // A live signal (Twitch's LIVE pill, viewer count, timer) arriving after the player was covered as recorded releases it.
    if (this.opts.liveMarks && this.hidden.size && root.nodeType === 1) this.liveArrived(root as Element);
    this.rejudge(root);
    this.storeRecheck(root);
    this.chatRowReused(root);
    if (root.nodeType === 1) this.coverLateInDialog(root as Element);
    if (this.opts.main) {
      this.syncCover(root);
      // A main post that holds its comments became one only now (its first comment arrived): read it whole once, its picture by its caption.
      // A root inside it is widened to it; a root elsewhere (or a text) is read as it is, and the post after it (see scan).
      const fresh = this.mainFresh;
      this.mainFresh = null;
      if (fresh?.isConnected && !root.contains(fresh) && fresh !== root) {
        if (root.nodeType === 1 && fresh.contains(root)) root = fresh;
        else this.freshToRead = fresh;
      }
      this.coverNew(root);
    }
    if (root.nodeType === 3) {
      this.checkText(root as Text);
      if (this.opts.embeds && (root as Text).parentElement) this.judgeEmbeds((root as Text).parentElement!);
      return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    // A new child of a comment hidden "own content only" is covered by the stylesheet alone: screen readers need telling.
    if (root.nodeType === 1 && (root as Element).parentElement?.matches('[data-gsb-own], [data-gsb-in]')) this.changes++;
    // 0.1.8: the same for the main post of ownMain, covered "own content only" whatever the reply option.
    const main = this.mc?.el;
    if (root.nodeType === 1 && (this.flagged || (!!main && this.hidden.has(main) && this.ownMain(main)))) {
      // A rescan of the whole page reaches replies no single added node announced: look under every hidden thread.
      if (root === this.doc.body) for (const h of [...this.hidden.keys()]) if ((this.flagged && h.matches(this.opts.threads!)) || this.ownMain(h)) this.openAll(h);
      this.adopt(root as Element);
    }
    if (this.opts.accounts?.size) this.checkLinks(root as Element | Document | DocumentFragment);
    if (this.pics.hideImages && root.nodeType === 1) this.readSizes(root as Element);
    const walker = this.doc.createTreeWalker(root, 4 /* SHOW_TEXT */);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) this.checkText(n as Text);
    if (this.opts.embeds && root.nodeType === 1) this.judgeEmbeds(root as Element);
    this.enterShadows(root as Element | Document | DocumentFragment);
    if (this.pics.hideImages && root.nodeType === 1) {
      const el = root as Element;
      this.liftCleanGif(el);
      if (el.matches('img, video')) this.checkMedia(el);
      el.querySelectorAll('img, video').forEach((m) => this.checkMedia(m));
      this.bgPictures(el).forEach((m) => this.checkMedia(m));
      this.thumbBoxes(el).forEach((m) => this.checkMedia(m));
    } else if (this.pics.hideImages) {
      (root as ParentNode).querySelectorAll?.('img, video').forEach((m) => this.checkMedia(m));
      this.bgPictures(root as ParentNode).forEach((m) => this.checkMedia(m));
      this.thumbBoxes(root as ParentNode).forEach((m) => this.checkMedia(m));
    }
  }

  /** Text drawn inside open shadow roots is read too; each new root is handed to the page watcher (content.ts) to observe. */
  private enterShadows(root: Element | Document | DocumentFragment): void {
    const hosts = root.nodeType === 1 && (root as Element).shadowRoot ? [root as Element] : [];
    for (const el of [...hosts, ...root.querySelectorAll('*')]) {
      const sr = el.shadowRoot;
      if (!sr || !this.takeRoot(sr)) continue;
      try {
        this.scan(sr);
      } catch (e) {
        // Not seen after all: a later read of the host or around it enters it again (review Q2 of 5d209622: a read that threw inside a root
        // left the rest of it unread for good, since a root seen is never entered again).
        this.shadowSeen.delete(sr);
        throw e;
      }
    }
    // A custom element not defined yet gets its shadow root when the page's code arrives, and the page watcher sees no change
    // then (about one load in eight left a chat spoiler showing). Kept here so lateShadows can look again.
    if (root.nodeType === 1 && (root as Element).matches(':not(:defined)')) this.undefinedHosts.add(root as Element);
    root.querySelectorAll(':not(:defined)').forEach((el) => this.undefinedHosts.add(el));
  }

  /** A shadow root not seen before is noted and handed to the page watcher; false when it was already known. */
  private takeRoot(sr: ShadowRoot): boolean {
    if (this.shadowSeen.has(sr)) return false;
    this.shadowSeen.add(sr);
    ROOTS.add(sr);
    this.opts.onShadowRoot?.(sr);
    seedTop(sr);
    return true;
  }

  /** A root not known yet is known from now on (handed to the page watcher) and what is open in it is looked for (seedTop). False when known. */
  private knowRoot(sr: ShadowRoot): boolean {
    if (ROOTS.has(sr)) return false;
    ROOTS.add(sr);
    this.opts.onShadowRoot?.(sr);
    seedTop(sr);
    return true;
  }

  /**
   * Shadow roots inside a new cover are known from now on (not read here: a root is read when its turn comes, as before), so a modal
   * opened in one is seen at once: the page watcher sees its open attribute, and syncTop finds it. Closed ones too, on custom elements
   * (rootOf; #11: a modal in one was drawn sharp). A custom element with no root yet may get one later (LATE_HOSTS, lateRoots).
   */
  private noteRoots(el: ParentNode): void {
    for (const e of el.querySelectorAll('*')) {
      // Still waiting for a root (LATE_HOSTS): not asked again by each cover around it, lateRoots asks it on a press or a focus. One
      // that has an open root now is taken off the list and its root known here, as before.
      if (LATE_HOSTS.has(e)) {
        if (!e.shadowRoot) continue;
        LATE_HOSTS.delete(e);
      }
      const sr = rootOf(e);
      if (!sr) {
        if (e.localName.includes('-')) LATE_HOSTS.add(e);
        continue;
      }
      if (this.knowRoot(sr)) this.noteRoots(sr);
    }
  }

  /**
   * The shadow roots around `el` that are not known yet (a root put on a host after its post was covered), known from now on: a modal
   * opened in one moves the focus into it, and the focus is what shows it (content.ts). True when one was new.
   */
  noteRootsAround(el: Element): boolean {
    let found = false;
    for (let r = el.getRootNode(); r instanceof ShadowRoot; r = r.host.getRootNode()) if (this.knowRoot(r)) found = true;
    return found;
  }

  /**
   * #11: a custom element in a cover that got its shadow root after the cover was made (LATE_HOSTS, closed ones too) is known from now on,
   * with the roots inside it, and what is open in it is looked for (seedTop). Its toggle events stay in that root, so content.ts calls this
   * on a press or a focus, in the next animation frame (after the site's own handlers, before the frame is drawn). Costs a look at each
   * such element still waiting; nothing while there are none. True when one was new.
   */
  lateRoots(): boolean {
    let found = false;
    for (const h of LATE_HOSTS) {
      // Its cover gone (shown, cleared, a restart): no longer waited for, or every press on a long feed looks at all of them. A new
      // cover around it lists it again (noteRoots).
      if (!coverAround(h)) LATE_HOSTS.delete(h);
      else if (this.lateRoot(h)) found = true;
    }
    return found;
  }

  /** One element of LATE_HOSTS (lateRoots): its root, if it has one now, known from now on. True when that root was new. */
  private lateRoot(h: Element): boolean {
    if (!h.isConnected) {
      LATE_HOSTS.delete(h);
      return false;
    }
    const sr = rootOf(h);
    if (!sr) return false;
    LATE_HOSTS.delete(h);
    if (!this.knowRoot(sr)) return false;
    this.noteRoots(sr);
    return true;
  }

  /** Whether some custom element in a cover still has no shadow root (lateRoots has something to look at). */
  get lateHosts(): boolean {
    return LATE_HOSTS.size > 0;
  }

  /** Whether some custom element is still waiting for its definition (content.ts keeps calling lateShadows meanwhile). */
  get lateWaiting(): boolean {
    return this.undefinedHosts.size > 0;
  }

  /**
   * Shadow roots that appeared on elements already read, for the caller to scan. Normally only the elements that were waiting
   * for their definition are looked at; `everywhere` also looks at every element on the page, for a defined element that
   * attaches its root later (a few times per page only: it reads every element).
   */
  lateShadows(everywhere = false): ShadowRoot[] {
    const found: ShadowRoot[] = [];
    for (const el of this.undefinedHosts) {
      if (el.shadowRoot && this.takeRoot(el.shadowRoot)) found.push(el.shadowRoot);
      if (!el.isConnected || el.matches(':defined')) {
        this.undefinedHosts.delete(el);
        // Defined now: a closed root it got is seen through rootOf only. One in a cover is known from now on, not read (as noteRoots).
        if (LATE_HOSTS.has(el)) this.lateRoot(el);
      }
    }
    if (everywhere) {
      for (const r of [this.doc, ...shadowRoots()]) for (const el of r.querySelectorAll('*')) if (el.shadowRoot && this.takeRoot(el.shadowRoot)) found.push(el.shadowRoot);
      // A root put on an element in a cover since, by a script with no press or focus (#11): found here at the latest.
      this.lateRoots();
    }
    return found;
  }

  private checkText(node: Text): void {
    const text = node.nodeValue;
    const parent = node.parentElement;
    if (!text || !parent) return;
    // Loose words in a wrapper on the way to a row kept in view (keepRows) are not under the cover: the whole card is covered instead.
    if (text.trim() && parent.hasAttribute('data-gsb-via')) {
      const card = parent.closest('[data-gsb-keep]');
      if (card) {
        this.clearKeep(card);
        this.changes++;
        return;
      }
    }
    // Loose text right beside a hidden comment's replies cannot be covered on its own: hide the comment whole.
    if (this.marks.size && text.trim() && (parent.hasAttribute('data-gsb-own') || this.onPath(parent))) {
      const h = parent.closest('[data-gsb][data-gsb-own]');
      if (h) this.widen(h);
      return;
    }
    if (this.opts.bio && this.opts.people && parent.closest(this.opts.people) && parent.closest(this.opts.bio)) {
      this.checkBio(parent);
      return;
    }
    if (this.opts.names && this.inNames(parent) && !(this.opts.bio && parent.closest(this.opts.bio))) {
      this.checkName(parent);
      return;
    }
    if (this.skip(parent)) return;
    // A search suggestion under a search box is judged on the words it adds to what was typed (checkSuggestion), nothing else.
    const sugg = this.suggestionOf(parent);
    if (sugg) return this.checkSuggestion(sugg.row, sugg.typed);
    // "GTA" and "6" in separate tags are each too short to match. Still read the block once.
    if (text.trim().length < 3) {
      this.checkJoined(parent);
      return;
    }
    const found = this.matcher.inspect(text);
    if (this.article) this.articleTalk(parent, text);
    if (this.pics.thumbsOnly) {
      // Pictures only: words are never covered, but the game's name still marks the pictures beside it.
      this.relook(parent, found);
      return;
    }
    // A reply under a covered main post (X) is read as on a page about the game (replyContext).
    const inThread = (this.ctxKey !== null || !!this.opts.ownThreads) && this.replyContext(this.containerFor(parent));
    const pageHere = this.pageAt(parent);
    const thread = !pageHere && inThread;
    const ctx = pageHere || thread || this.gamePlace(parent);
    const res = this.matcher.decide(found, ctx, ctx, this.chatLevel(parent));
    if (res) {
      this.hide(this.containerFor(parent), this.settleStrict(res, parent), found.strong.size ? 'alone' : found.context ? 'mention' : this.chatLevel(parent) ? 'chat' : thread ? 'reply' : 'page', parent);
      return;
    }
    if (found.context && !this.pageContext && this.matcher.judgesPosts && parent.closest(HEADING_SELECTOR)) this.headingArrived(parent);
    if (this.headingHide(parent, found, parent)) return;
    // The game's name has just turned up: pictures beside it that were looked at earlier are looked at again.
    this.relook(parent, found);
    if ((found.spoil.size || found.context || ((this.chatLevel(parent) || inThread) && CHAT_PLACE_PHRASES.test(text))) && this.spoilerPost(parent)) return;
    if (!pageHere && this.judgePost(parent, found)) return;
    this.checkJoined(parent);
  }

  /**
   * A row of the suggestion list under a search box (role=listbox rows, Google's li.sbct) while something is typed in that box: the row,
   * and what was typed. The box is the combobox whose aria-controls or aria-owns holds the list, else the only search combobox with words in it.
   */
  private suggestionOf(el: Element): { row: Element; typed: string } | null {
    const row = el.closest('[role="listbox"] [role="option"], [role="listbox"] li, li.sbct');
    const list = row?.closest('[role="listbox"]');
    if (!row || !list) return null;
    const boxes = [...this.doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[role="combobox"], textarea[role="combobox"], [role="combobox"] input, [role="combobox"] textarea')].filter((b) => b.value.trim());
    const owns = (b: Element) => `${b.getAttribute('aria-controls') ?? ''} ${b.getAttribute('aria-owns') ?? ''}`.split(/\s+/).some((id) => !!id && !!this.doc.getElementById(id)?.contains(list));
    const box = boxes.find(owns) ?? (boxes.length === 1 ? boxes[0] : undefined);
    if (!box) return null;
    // Watched for opening and closing: the page's bars under it are not shown while it is open (stackBars).
    if (!this.popLists.has(list)) { this.popLists.add(list); this.sizes?.observe(list); this.scheduleStack(); }
    return { row: this.opts.containers ? row.closest(this.opts.containers) ?? row : row, typed: box.value };
  }

  /** Rows of a suggestion list and the text they were last judged with: a row is judged again only when its words or the typed words change. */
  private suggestionSeen = new WeakMap<Element, string>();
  /** Suggestion lists seen under a search box (see suggestionOf and stackBars). */
  private popLists = new Set<Element>();

  /**
   * A suggestion repeats what the person typed: those words say nothing new and never cover it ("<typed> voice actor" stays). Only when it
   * holds a listed name or a spoiler word that what was typed does not hold is the whole suggestion judged, as any text is, and covered:
   * one in the words it adds ("<typed> dies"), or one the added words complete (typed "zorblax", suggestion "zorblax quux").
   */
  private checkSuggestion(row: Element, typed: string): void {
    const full = this.textOf(row, 500);
    const key = `${typed}\n${full}\n${this.pageContext}`;
    if (this.suggestionSeen.get(row) === key || this.hidden.has(row) || this.revealed.has(row)) return;
    this.suggestionSeen.set(row, key);
    return this.keyed(() => this.suggestionSeen.delete(row), () => {
      const added = this.matcher.inspect(withoutWords(full, typed));
      const found = this.matcher.inspect(full);
      const own = this.matcher.inspect(typed);
      const more = (a: ReadonlySet<string> | undefined, b: ReadonlySet<string> | undefined) => [...(a ?? [])].some((c) => !b?.has(c));
      const name = !!(added.strong.size || added.weak.size || added.real?.size || added.short?.size) || more(found.strong, own.strong) || more(found.weak, own.weak) || more(found.real, own.real) || more(found.short, own.short) || found.weakTerms > own.weakTerms;
      const spoil = new Set([...added.spoil, ...[...found.spoil].filter((c) => !own.spoil.has(c))]);
      if (!name && !spoil.size) return;
      const res = this.matcher.decide(found, true, this.pageContext);
      if (res && name) {
        this.hide(row, res, found.strong.size ? 'alone' : found.context ? 'mention' : 'page', row);
        return;
      }
      if (spoil.size && (found.context || this.pageContext)) this.hide(row, { categories: [...spoil], custom: false }, 'spoiler-word', row);
    });
  }

  /**
   * A post that names the game and holds a spoiler word ("GAME all endings explained") is hidden
   * even with no listed name in it. On a page about the game, the page itself names the game.
   * Triggered by either half arriving; the whole post is then read once.
   */
  private spoilerPost(el: Element): boolean {
    if (!this.matcher.judgesPosts && !this.chatLevel(el)) return false;
    const post = this.containerFor(el);
    // Already tried in this pass with nothing covered or shown since: the post reads the same, so the answer is the same no.
    const seen = this.spoilPass.get(post);
    if (seen && seen.pass === this.pass && seen.changes === this.changes) return false;
    this.spoilPass.set(post, { pass: this.pass, changes: this.changes, gen: this.contextGen });
    const cards = this.opts.containers;
    // A site post is judged on its own words: the replies nested inside it are posts in their own right.
    // A block of units (Adapter.subCards) read for words outside its units: each unit is read on its own.
    const own = cards && post.matches(cards) ? (this.hasUnits(post) ? this.outsideUnits(post) : this.ownText(post, cards)) : this.splitPanel(post) ? this.panelText(post, cards!) : this.textOf(post, POST_READ_CHARS);
    const text = `${own} ${this.unseenText(post)}`;
    // Keyed on a hash of the text, not its length: an edit to a text of the same length is judged again.
    const hash = textHash(text);
    if (seen?.gen === this.contextGen && this.spoilTried.get(post) === hash) return false;
    this.spoilTried.set(post, hash);
    return this.keyed(() => this.spoilTried.delete(post), () => {
      const f = this.matcher.inspect(text);
      // In a part that is not the page's subject (a recommendation beside a trailer) the page does not lend it the game: it needs its
      // own. Except for a story word ("ending", "dies"): beside a page about the game it is taken as about the game too.
      const apart = !!this.opts.apart && !!post.closest(this.opts.apart);
      // A reply under a covered main post (X): as on a page about the game, and a strong story phrase counts with no name.
      const inThread = this.replyContext(post);
      // A chat line in a Discord game place is read as on a page about the game.
      const gp = this.gamePlace(el);
      const page = (this.pageAt(post) || inThread || gp) && (!apart || f.spoil.has('story'));
      const phrase = inThread && CHAT_PLACE_PHRASES.test(own);
      // A chat line in a game place with a strong story phrase: covered with no name beside it (see CHAT_PLACE_PHRASES).
      const place = !!this.chatLevel(el) && (this.chatGame || this.pageContext) && CHAT_PLACE_PHRASES.test(own);
      if (!f.spoil.size && !place && !phrase) return false;
      const about = !!(f.context || page || place || phrase || this.repliesToMention(post));
      // A chat message is judged on its own words only: a mention of the game a few lines up does not make it about the game.
      if (!about) return false;
      this.declined = false;
      this.hide(post, { categories: f.spoil.size ? [...f.spoil] : ['story'], custom: false }, 'spoiler-word', el);
      // Covered only because the Discord channel is a game place: it comes off when the place no longer names the game.
      if ((place || gp) && !f.context && !this.pageContext && !inThread && this.chatGame && this.hidden.has(post)) this.cautioned.add(post);
      return !this.declined;
    });
  }

  /**
   * Words a post carries without showing them: picture and video descriptions, and the hashtags
   * and searches its links point at (a link to /hashtag/GTA6 names the game even when drawn as an icon).
   */
  /** Our own bar, tip and button: their words (the reason, "Change this") are never the page's. */
  private ownUi(el: Element): boolean {
    return el.classList.contains('gsb-bar') || !!el.closest('.gsb-tip, .gsb-change');
  }

  private unseenText(post: Element, basicOnly = false, leave?: (el: Element) => boolean): string {
    let out = '';
    const els = post.querySelectorAll('img[alt], [aria-label], a[href*="hashtag"], a[href*="/search"], a[href*="/tag/"]');
    const cards = this.opts.containers;
    const nested = !!cards && post.matches(cards) && !!post.querySelector(cards);
    for (let i = 0; i < els.length && i < 60 && out.length < 1500; i++) {
      const el = els[i]!;
      // Our own eye button's words are not the post's (nor, with `leave`, what the caller reads apart: blockTies).
      if (isEmote(el) || this.isOff(el) || this.ownUi(el) || leave?.(el)) continue;
      // Leave out what belongs to a reply nested inside this post.
      if (nested && el.closest(cards!) !== post) continue;
      out += ` ${el.getAttribute('alt') ?? ''} ${el.getAttribute('aria-label') ?? ''}`;
      const href = el.tagName === 'A' ? el.getAttribute('href') : null;
      if (href) out += ` ${safe(href).replace(/[/?&=#_+-]+/g, ' ')}`;
    }
    if (basicOnly) return out;
    // Community, wiki and account links (/r/GAME6unmoderated, /wiki/Grand_Theft_Auto_VI, /GAME6news) and the title of a link or
    // picture count only when they name the game itself: a listed name, an unusual name or a place in an account name, a page
    // path or a title adds nothing (an author link to /user/<name> must not cover a post's pictures).
    const more = post.querySelectorAll('a[href], img[title]');
    for (let i = 0, n = 0; i < more.length && i < 200 && n < 40 && out.length < 2000; i++) {
      const el = more[i]!;
      if (this.isOff(el) || this.ownUi(el) || (nested && el.closest(cards!) !== post) || leave?.(el)) continue;
      const title = el.getAttribute('title') ?? '';
      const path = el.tagName === 'A' ? linkPath(el.getAttribute('href') ?? '') : '';
      if (!title && !path) continue;
      n++;
      for (const w of [title, path]) if (w && this.matcher.namesGame(w)) out += ` ${w}`;
    }
    return out;
  }

  /**
   * The post judge. The page is not about the game, but this text holds a weak term or a game
   * mention: read the post around it as a whole. Returns true if the post was hidden.
   */
  private judgePost(el: Element, found: Found): boolean {
    const pending = this.matcher.decide(found, true);
    if (!pending && !found.context) return false;
    const post = this.containerFor(el);
    if (pending) {
      const why = this.postAbout(post);
      if (why) {
        this.declined = false;
        this.hide(post, this.settleStrict(pending, el), why, el);
        return !this.declined;
      }
      this.waiting.add(post);
      return false;
    }
    // A game mention with no name in it: it may complete a post whose name arrived first. Also one of the smaller units inside the wide
    // unit around it (see wideUnit): those are read again.
    const wide = this.wideUnit(el);
    // At most once per pass while nothing changed: a unit still undecided after it (its words past the read cap) does not start it again.
    const rp = this.rescanPass.get(wide);
    if (wide !== post && wide.contains(post) && !this.rescanning.has(wide) && !(rp && rp.pass === this.pass && rp.changes === this.changes)) {
      this.rescanPass.set(wide, { pass: this.pass, changes: this.changes });
      const held = [...wide.querySelectorAll('*')].filter((u) => this.waiting.has(u));
      if (held.length) {
        for (const u of held) { this.waiting.delete(u); this.about.delete(u); this.spoilTried.delete(u); }
        this.rescanning.add(wide);
        try {
          this.scan(wide);
        } finally {
          this.rescanning.delete(wide);
        }
      }
    }
    if (this.waiting.has(post) && !this.rescanning.has(post)) {
      this.waiting.delete(post);
      this.about.delete(post);
      // Replies under it were judged before the game was named: their "no" no longer stands.
      const cards = this.opts.containers;
      if (cards) post.querySelectorAll(cards).forEach((r) => (this.about.delete(r), this.spoilTried.delete(r)));
      // A post too long to be read whole can put itself back on the waiting list during this rescan;
      // without the guard its game mention would start the rescan again, without end.
      this.rescanning.add(post);
      try {
        this.scan(post);
      } finally {
        this.rescanning.delete(post);
      }
      return post.hasAttribute('data-gsb');
    }
    // A reply that names the game also settles the comment it answers, if that was waiting on a name.
    const threads = this.opts.threads;
    const up = threads && this.opts.containers ? post.parentElement?.closest(this.opts.containers) : null;
    if (up && threads && up.matches(threads) && this.waiting.has(up)) {
      const res = this.matcher.decide(this.matcher.inspect(this.ownText(up, this.opts.containers!)), true);
      if (res) {
        this.waiting.delete(up);
        this.hide(up, this.settleStrict(res, up), 'mention');
      }
    }
    return false;
  }

  /**
   * A match only Strict covers (MatchResult.byStrict), in a post that Medium covers too as a whole (two names, a hint word, a reply to
   * a post about the game): Medium would make the same cover, so Strict is not its source. Only asked when covers carry a source.
   */
  private settleStrict(res: MatchResult, at: Element): MatchResult {
    if (res.byStrict && this.opts.coverSource && this.postAbout(this.containerFor(at))) return { ...res, byStrict: false };
    return res;
  }

  /** The listed account a cover for a spoiler account was made for: one the person added, when any link that decides it is theirs. */
  private accountOf(at: Element | undefined): string | null {
    if (!at) return null;
    const own = this.opts.coverSource?.ownAccounts;
    const key = at.matches('a[href]') ? accountKey((at as HTMLAnchorElement).href) : null;
    if (!own?.size || (key && own.has(key))) return key;
    const row = this.opts.ownPage ? at.closest(this.opts.ownPage.owner) : null;
    for (const l of row?.querySelectorAll('a[href]') ?? []) {
      const k = accountKey((l as HTMLAnchorElement).href);
      if (k && own.has(k)) return k;
    }
    return key;
  }

  /** Why this post counts as being about the game, or null if it does not. */
  private postAbout(post: Element): Why | null {
    // A comment holds the replies under it. It is judged on its own words, or two names spread over
    // a whole reply chain would count as two names in one post.
    const cards = this.opts.containers;
    // A split panel (it holds results) on its own words only: its results are posts of their own.
    const own = cards && post.matches(cards) ? this.ownText(post, cards) : cards && this.splitPanel(post) ? this.panelText(post, cards) : this.textOf(post, POST_READ_CHARS);
    const text = `${own} ${this.unseenText(post)}`;
    const known = this.about.get(post);
    // The text, not its length (review F of 40c9b009: a second name arriving in a rewrite of the same length was never judged).
    const key = textKey(text);
    if (known && known.key === key) return known.why;
    const f = this.matcher.inspect(text);
    // It names the game itself, or is a post on a known site that holds two different names from the
    // list or a name beside a hint word ("the mission with X", "i hate X").
    // Neither is enough in ordinary prose: any biography is full of first names next to "loved" and "died".
    const sitePost = !!this.opts.containers && post.matches(this.opts.containers);
    // A post whose only sign of the game is one rare made-up name, with no other name, does not vouch for that name.
    const lone = !!f.selfMarked && !f.selfMarked.weak.size;
    const why: Why | null = f.strong.size ? 'alone'
      : f.context && !lone ? 'mention'
      : sitePost && f.namePair ? 'two-names'
      : sitePost && f.hinted ? 'hint'
      : this.repliesToMention(post) ? 'reply'
      : null;
    this.about.set(post, { key, why });
    return why;
  }

  /** A reply or comment sits inside the post it answers: does any enclosing post name the game in its own words? */
  private repliesToMention(post: Element): boolean {
    // A post of a short wrapper of posts (see containerFor): the wrapper's own words (its heading) are the thread it is in.
    // The unit this match had before units, controls and fields were split off (wideUnit): the game named anywhere in it counts.
    const wide = this.wideUnit(post);
    if (wide !== post && wide.contains(post)) {
      const cs = this.opts.containers;
      // 0.1.14 (audit 8): a unit of a block of units (Adapter.subCards) is read with the block's words outside its units (its heading), not
      // with its neighbours' words: a row naming the game made a weak name in the next row count. A neighbour that ties a listed name to the
      // game still counts (blockTies).
      const unit = cs && wide.matches(cs) && this.hasUnits(wide) ? this.unitIn(wide, post) : null;
      if (unit ? this.blockTies(wide, unit) : this.matcher.inspect(`${cs && wide.matches(cs) ? this.ownText(wide, cs) : this.textOf(wide, POST_READ_CHARS)} ${this.unseenText(wide)}`).context) return true;
    }
    const sel = this.opts.containers ?? POST_SELECTOR;
    // With no site rule, a paragraph inside an article is not a reply to it: only a post nested inside another post is (a comment
    // list item inside an article). Without this one mention in a long article made every later paragraph with a weak name a "reply".
    if (!this.opts.containers && !post.matches(sel)) return this.followsMain(post);
    let up = post.parentElement?.closest(sel) ?? null;
    // A unit of a block of units (Adapter.subCards) is not a reply to the block: its neighbours' words are not its post's.
    if (up && this.opts.subCards && up.matches(this.opts.subCards) && this.unitIn(up, post)) up = up.parentElement?.closest(sel) ?? null;
    for (let depth = 0; up && depth < 4; depth++, up = up.parentElement?.closest(sel) ?? null) {
      if (this.matcher.inspect(this.ownText(up, sel)).context) return true;
    }
    return this.followsMain(post);
  }

  /** The thread this address is: the address's own key, or null on a page that is not a thread page. */
  private threadKey(): string | null {
    const path = this.doc.location?.pathname ?? '';
    const re = this.opts.threadKey;
    if (!re) return path;
    // The query only for a pattern that names one (Facebook's permalink.php?story_fbid=): the other sites' keys stay the path's.
    const m = re.exec(re.source.includes('\\?') ? path + (this.doc.location?.search ?? '') : path);
    return m ? (m[1] ?? m[0]) : null;
  }

  /**
   * The main post, cached across passes. Looked up again only when it is gone, no longer matches, the
   * thread changed, or the part of the page being scanned holds an element matching `main`.
   */
  private refreshMain(root: Node | null): void {
    const sel = this.opts.main;
    if (!sel) return;
    const key = this.threadKey();
    let c = this.mc;
    if (key === null) {
      if (!c || c.el || c.n || c.key !== null) this.setMain(0, null, null);
      return;
    }
    let need = !c || c.key !== key || c.n > 1;
    if (!need && c!.n === 1) need = !c!.el!.isConnected || !c!.el!.matches(sel);
    // Where the comments are named (Facebook), whose rule takes any top post box: the main post stays while it is there and still one (same
    // thread), so a post box that lands later (a suggested post) does not end its cover.
    if (!need && c!.n === 1 && this.opts.replies) return;
    if (!need && root) {
      const scope = root.nodeType === 1 || root.nodeType === 9 || root.nodeType === 11 ? (root as ParentNode) : null;
      if (scope) {
        if (root.nodeType === 1 && (root as Element).matches(sel) && root !== c!.el) need = true;
        // No main post yet, on a site whose post holds its comments: its first comment, landing inside it, makes it one (Instagram's live page).
        // Only the block where the main post would be is tried (mainBlock): not every block up the page, each a :has over its subtree.
        else if (c!.n === 0 && this.opts.mainBlock && root.nodeType === 1 && (root as Element).parentElement?.closest(this.opts.mainBlock)?.matches(sel)) need = true;
        else {
          const hits = scope.querySelectorAll(sel);
          for (let i = 0; i < hits.length && !need; i++) if (hits[i] !== c!.el) need = true;
        }
      }
    }
    if (!need) return;
    let all: ArrayLike<Element> = [];
    try {
      all = this.doc.querySelectorAll(sel);
    } catch {
      /* a selector the browser rejects finds nothing */
    }
    this.setMain(all.length, all.length === 1 ? all[0]! : null, key);
  }

  private setMain(n: number, el: Element | null, key: string | null): void {
    const was = this.mc?.el;
    this.mc = { n, el, key, names: undefined, namesPass: -1 };
    // A new main post: where its list of replies starts is worked out again.
    if (el && el !== was) this.setAnchor(el);
    if (el && el !== was && this.opts.commentsInside) this.mainFresh = el;
  }

  /**
   * Where the main post's list of replies starts: the highest block around it that holds no other post. Worked out again when a post turns
   * up inside that block (a page that was still being read: the comments had not arrived yet), see inRun.
   */
  private setAnchor(el: Element): void {
    const cards = this.opts.containers;
    let cell: Element = el;
    // Never out of a dialog the post opened in (Instagram's post over the feed): the page under it is not its replies.
    const stop = (p: Element) => p === this.doc.body || p.matches('[role="dialog"]') || !!(cards && this.holdsOther(p, el, cards));
    while (cell.parentElement && !stop(cell.parentElement)) cell = cell.parentElement;
    this.anchor = { cell, parent: cell.parentElement };
    this.anchorStale = false;
    this.ended = new WeakSet();
    this.run = new WeakSet();
    this.out = new WeakSet();
  }

  /** Does `a` hold a site post other than `el` (and anything inside it)? */
  private holdsOther(a: Element, el: Element, cards: string): boolean {
    const all = a.querySelectorAll(cards);
    for (let i = 0; i < all.length; i++) if (all[i] !== el && !el.contains(all[i]!) && !all[i]!.contains(el)) return true;
    return false;
  }

  /** A block of the thread's list that ends the replies: it has a heading and holds no post ("Discover more"). */
  private isBoundary(c: Element): boolean {
    const end = this.opts.threadEnd;
    const cards = this.opts.containers;
    if (end && (c.matches(end) || (!!c.querySelector(end) && !(cards && [...c.querySelectorAll(cards)].some((x) => !x.closest(end)))))) return true;
    if (cards && (c.matches(cards) || c.querySelector(cards))) return false;
    return c.matches(THREAD_HEADING) || !!c.querySelector(THREAD_HEADING);
  }

  /**
   * Is `post` in the run of the main post's list that follows it, before the first boundary? Each block
   * of the list is judged once and remembered, so asking for a stream of posts costs nothing per post.
   */
  private inRun(post: Element): boolean {
    const { cell, parent } = this.anchor ?? {};
    if (!cell || !parent) return false;
    let a: Element | null = post;
    while (a && a.parentElement !== parent) a = a.parentElement;
    if (a === cell) {
      // A post inside the main post's block that is not the main post: the block was worked out too early (see setAnchor).
      const m = this.mc?.el;
      if (m && post !== m && !m.contains(post) && !post.contains(m) && this.opts.containers && post.matches(this.opts.containers)) this.anchorStale = true;
      return false;
    }
    if (!a) return false;
    if (this.run.has(a)) return true;
    if (this.out.has(a)) return false;
    const chain: Element[] = [a];
    let state: boolean;
    for (let p = a.previousElementSibling; ; p = p.previousElementSibling) {
      if (!p) { state = !cell.isConnected; break; } // the main post's own block is gone: what is left follows it
      if (p === cell || this.run.has(p)) { state = true; break; }
      if (this.out.has(p)) { state = false; break; }
      chain.push(p);
    }
    for (let i = chain.length - 1; i >= 0; i--) {
      if (state && this.isBoundary(chain[i]!)) { state = false; this.ended.add(chain[i]!); }
      (state ? this.run : this.out).add(chain[i]!);
    }
    return this.run.has(a);
  }

  /** A reply on a flat thread page: it follows the main post in its list, and the main post's own words name the game. */
  private followsMain(post: Element): boolean {
    const c = this.mc;
    if (!c?.el || !this.inRun(post)) return false;
    // Never a post of the feed that ends the thread (new Reddit's "more posts"), as in cover and replyContext.
    if (this.opts.threadEnd && post.closest(this.opts.threadEnd)) return false;
    if (c.namesPass !== this.pass) {
      c.names = this.matcher.inspect(this.ownText(c.el, this.opts.containers ?? POST_SELECTOR)).context;
      c.namesPass = this.pass;
    }
    return !!c.names;
  }

  /** Cover `post` with the hidden main post: no label of its own, and nothing it held earlier stays hidden on its own. */
  private cover(post: Element): void {
    // A reply the user showed stays shown, as it does for its own hide. A post of the feed that ends the thread is not one of its replies.
    if (this.revealed.has(post) || (this.opts.threadEnd && post.closest(this.opts.threadEnd))) return;
    if (this.hidden.has(post)) this.uncoverEl(post);
    post.setAttribute('data-gsb-under', this.opts.hideMode);
    this.changes++;
  }

  private strip(): void {
    this.coverKey = null;
    this.doc.querySelectorAll('[data-gsb-under]').forEach((e) => e.removeAttribute('data-gsb-under'));
    this.changes++;
  }

  /** Cover the posts in `el` (a block of the run) that are not covered yet. */
  private coverIn(el: Element): void {
    const cards = this.opts.containers!;
    if (el.matches(cards) && !el.hasAttribute('data-gsb-under')) this.cover(el);
    el.querySelectorAll(cards).forEach((p) => { if (!p.hasAttribute('data-gsb-under')) this.cover(p); });
  }

  /**
   * The main post is not hidden whole but its picture is (a picture-only post: only the picture is covered, the author row stays): for the
   * replies under it that counts as the post covered where the comments sit inside the post (Instagram, Facebook), and where each reply is
   * judged on its own words (X, old and new Reddit: as on a page about the game). Never to lay a comment section under the picture's cover.
   */
  private holdsPictureCover(main: Element): boolean {
    const cards = this.opts.containers;
    // Not under "pictures only", which never covers words, replies included.
    if (!cards || this.pics.thumbsOnly) return false;
    // A post that holds its comments (Instagram): its picture covered for the game named next to it counts too, else the comments beside the
    // covered picture stay in view. Any picture of the post that is not in a comment (a carousel's slide is a card of its own).
    // Otherwise only where a picture-only post is covered by its picture.
    // Where the comments are named (Facebook): only a picture-only post's cover, which needs a page about the game (near-game covers a picture
    // beside the game's name on any page).
    const inside = this.opts.commentsInside;
    if (inside) {
      const whys = this.opts.replies ? '[data-gsb][data-gsb-why="media"]' : '[data-gsb][data-gsb-why="media"], [data-gsb][data-gsb-why="near-game"]';
      for (const h of main.querySelectorAll(whys)) if (!h.closest(inside) && !this.revealed.has(h)) return true;
      return false;
    }
    // Elsewhere only where each reply is judged on its own words (X, old and new Reddit): there it opens the reply context (replyContext).
    // Never the comments covered with it: "Hide picture and video posts" covers the post's pictures, not its comment section.
    if (!this.ownRepliesHere()) return false;
    // ...and a picture covered beside the game's name (0.1.10, see gamePicture).
    if (this.gamePicture(main)) return true;
    if (!this.opts.mediaPostPictures) return false;
    for (const h of main.querySelectorAll('[data-gsb][data-gsb-why="media"]')) if (h.closest(cards) === main && !this.revealed.has(h)) return true;
    return false;
  }

  /** A comment inside the main post, on a site whose posts hold their comments (Instagram): covered with it like a reply that follows it. */
  private inMain(post: Element): boolean {
    const main = this.mc?.el;
    const sel = this.opts.commentsInside;
    return !!sel && !!main && post !== main && main.contains(post) && post.matches(sel);
  }

  /** Cover the comments inside the main post that are not covered yet. */
  private coverInMain(): void {
    const main = this.mc?.el;
    const sel = this.opts.commentsInside;
    if (main && sel) main.querySelectorAll(sel).forEach((p) => { if (!p.hasAttribute('data-gsb-under')) this.cover(p); });
  }

  /** Did the person show this main post (`el`) on thread `key`? Per thread; where the comments are named (Facebook), per post (see shownMain). */
  private mainShown(el: Element | null | undefined, key: string): boolean {
    if (!this.opts.replies) return this.revealedThreads.has(key);
    const s = this.shownMain;
    if (!s || !el || s.key !== key) return false;
    return el === s.el || (!s.el.isConnected && el === this.mc?.el && !!el.closest('[role="dialog"]') === s.dialog);
  }

  /**
   * A press on a post's card off a thread page (a feed, a grid): the post's id goes on the shown list, so its own page or dialog opens shown.
   * The id is the site's threadKey read from the card's own permalink only: Reddit's permalink attribute, or the card itself when it is the
   * post's link (an Instagram tile). With no such permalink, the card's post links count only when they all name the same post (Bluesky's time
   * link): a link to another post (old Reddit's link post, a quote) keeps nothing. A comment keeps nothing: its links carry its thread's id, a
   * post the person never saw. Not on a thread page (a reply's link there can carry the thread's key), and not where the comments are named
   * (Facebook: see shownMain).
   */
  private markShownId(card: Element): void {
    const re = this.opts.threadKey;
    if (!re || !this.opts.main || this.opts.replies || this.threadKey() !== null) return;
    if (this.opts.threads && card.closest(this.opts.threads)) return;
    const id = (href: string | null): string | null => {
      let u: URL;
      try { u = new URL(href ?? '', this.doc.baseURI); } catch { return null; }
      if (href === null || u.host !== this.doc.location?.host) return null;
      const m = re.exec(re.source.includes('\\?') ? u.pathname + u.search : u.pathname);
      return m ? (m[1] ?? m[0]) : null;
    };
    const own = card.getAttribute('permalink') ?? card.getAttribute('data-permalink') ?? (card.matches('a[href]') ? card.getAttribute('href') : null);
    let k = own !== null ? id(own) : null;
    if (own === null) {
      for (const a of [...card.querySelectorAll('a[href]')].slice(0, 30)) {
        const m = id(a.getAttribute('href'));
        if (m === null) continue;
        if (k !== null && m !== k) return;
        k = m;
      }
    }
    if (k !== null) this.revealedThreads.add(k);
  }

  /**
   * Inside the main post of a thread the person showed (by its id): its own words and pictures are not covered again. A comment or reply that
   * is a card of its own inside it (Instagram's comments) is judged on its own. Not where the comments are named (Facebook: see shownMain).
   */
  private inShownMain(el: Element): boolean {
    const m = this.mc?.el;
    // A picture in a player's shadow root counts at the host that holds the player (0.1.10: shown on the feed, opened in place).
    for (let r = el.getRootNode(); m && r instanceof ShadowRoot && !m.contains(el); r = el.getRootNode()) el = r.host;
    if (!m || this.opts.replies || !m.contains(el)) return false;
    const k = this.threadKey();
    if (k === null || !this.revealedThreads.has(k)) return false;
    const inside = this.opts.commentsInside ? el.closest(this.opts.commentsInside) : null;
    if (inside && inside !== m && m.contains(inside)) return false;
    const card = this.opts.containers ? el.closest(this.opts.containers) : null;
    return !card || card === m || !m.contains(card);
  }

  /** The main post is hidden: cover what follows it in its list, up to the first boundary. */
  private startCover(): void {
    const key = this.threadKey();
    const cell = this.anchor?.cell;
    // Where each reply is judged on its own words (X, Bluesky, Reddit), nothing is covered with the main post: the replies are read as on a page about the game.
    if (this.ownRepliesHere()) { this.startReplyContext(); return; }
    if (!this.opts.containers || key === null || !cell || this.opts.hideReplies === false || this.mainShown(this.mc?.el, key)) return;
    this.ensureAnchor();
    this.coverKey = key;
    // A post that holds its comments (Instagram): those are its replies, and what follows it (more posts) is not.
    if (this.opts.commentsInside) this.coverInMain();
    else for (let c = this.anchor!.cell.nextElementSibling; c && this.inRun(c); c = c.nextElementSibling) this.coverIn(c);
  }

  /** The thread whose main post is covered, where each reply is judged on its own (ownReplies): see replyContext. */
  private ctxKey: string | null = null;

  /**
   * Covers made for something else than the game: a spoiler account, or only the person's own words. They open no reply context: the
   * replies under them are judged as anywhere else (audit F1). See forGame.
   */
  private notGame = new WeakSet<Element>();

  /**
   * Does the cover on `el` count as a cover for the game (it opens the reply context)? Any cover but one made for an account or the
   * person's own words; one of those counts too when the element's own words match the list by themselves (a name, a phrase with the
   * game) or just mention the game, as in 0.1.7: a later match in it does not change the cover's reason.
   */
  private forGame(el: Element): boolean {
    if (!this.notGame.has(el)) return true;
    // A comment's own part (.entry) is read as its comment, without the replies in it.
    const cards = this.opts.containers;
    const card = cards ? el.closest(cards) : null;
    const text = card && cards ? this.ownText(card, cards) : this.textOf(el, POST_READ_CHARS);
    return this.matcher.hasContext(text) || !!this.matcher.match(text)?.categories.length;
  }

  /** Posts and comments with a picture covered for sitting beside the game's name (nearGame): see gamePicture. */
  private gamePics = new WeakSet<Element>();

  /**
   * Does `card` (a main post or a comment) count as covered for the game for its picture (0.1.10)? A picture of its own (not of a reply in it)
   * covered beside the game's name, and not shown. Never one covered only for a page about the game, a reply's context or its card's covered
   * words (nearGame does not mark those), and not while its words are covered for something else than the game (audit F1).
   */
  private gamePicture(card: Element): boolean {
    const cards = this.opts.containers;
    // Not under "pictures only", as holdsPictureCover.
    if (!cards || this.pics.thumbsOnly || !this.gamePics.has(card)) return false;
    const part = this.coverPartOf(card);
    for (const e of [card, ...card.children, ...(part ? [part] : [])]) if (this.hidden.has(e) && !this.revealed.has(e) && !this.forGame(e)) return false;
    for (const h of card.querySelectorAll('[data-gsb][data-gsb-why="near-game"]')) if (!this.revealed.has(h) && h.closest(cards) === card) return true;
    return false;
  }

  /** The main post is covered (ownReplies): the replies after it that were read already are read again, as on a page about the game. */
  private startReplyContext(): void {
    const key = this.threadKey();
    const cards = this.opts.containers;
    if (key === null || this.ctxKey === key || !cards || !this.anchor?.cell) return;
    const m = this.mc?.el;
    if (m && this.hidden.has(m) && !this.forGame(m)) return;
    this.ensureAnchor();
    this.ctxKey = key;
    // 0.1.8: where the comments sit inside the main post (Instagram, Facebook), those are its replies: each comment, and the cards in it.
    const inside = this.opts.commentsInside;
    if (inside) {
      for (const p of m?.querySelectorAll(inside) ?? []) {
        if (this.hidden.has(p)) continue;
        for (const x of [p, ...p.querySelectorAll(cards)]) { this.about.delete(x); this.spoilTried.delete(x); }
        this.scan(p);
      }
      return;
    }
    for (let c = this.anchor!.cell.nextElementSibling; c && this.inRun(c); c = c.nextElementSibling) {
      for (const p of c.matches(cards) ? [c] : [...c.querySelectorAll(cards)]) {
        if (this.hidden.has(p)) continue;
        this.about.delete(p);
        this.spoilTried.delete(p);
        this.scan(p);
      }
    }
  }

  /**
   * A reply of a thread whose main post is covered (ownReplies, X): judged as on a page about the game, so a name that waits for such a
   * page counts, and so does a strong story phrase with no name ("turns out"). Kept while the address is that thread, also once the
   * site has taken the main post out of the page (a virtual list). The same for a reply under a covered comment of the site's ownThreads
   * (old Reddit): the covered comment is its thread.
   */
  private replyContext(post: Element): boolean {
    // Never a post of the feed that ends the thread (new Reddit's "more posts"), as in cover.
    if (this.opts.threadEnd && post.closest(this.opts.threadEnd)) return false;
    // A comment inside the main post where the comments sit in it (0.1.8: Instagram, Facebook), else one of the run after it.
    // Not once the person showed the main post (audit F2): its replies are then judged as anywhere else.
    const reply = this.opts.commentsInside ? this.inMainComment(post) : this.inRun(post);
    if (this.ctxKey !== null && this.ownRepliesHere() && this.ctxKey === this.threadKey() && !this.revealedThreads.has(this.ctxKey) && post !== this.mc?.el && reply) return true;
    return this.underOwnThread(post);
  }

  /** Is `post` in a comment inside the main post (commentsInside), or one itself? */
  private inMainComment(post: Element): boolean {
    const m = this.mc?.el;
    const sel = this.opts.commentsInside;
    if (!m || !sel || post === m || !m.contains(post)) return false;
    const c = post.closest(sel);
    return !!c && c !== m && m.contains(c);
  }

  /**
   * 0.1.8: the main post of a thread whose comments sit inside it (commentsInside), where each reply is judged on its own words
   * (ownReplies): its cover is its own content only, the way a comment's is under the reply option (see open), and each comment inside
   * is left out of it, to be judged and covered on its own.
   */
  private ownMain(h: Element): boolean {
    return !!this.opts.commentsInside && h === this.mc?.el && this.ownRepliesHere();
  }

  /**
   * A comment of the site's ownThreads (or its own part) was just covered for its words: the replies under it that are not covered were read
   * before it was (a reply below that names the game covers it late), so they are read again, now as its replies (replyContext), as
   * startReplyContext does for a covered main post.
   */
  private rereadReplies(el: Element): void {
    const sel = this.opts.ownThreads;
    if (!sel) return;
    // ...or its own part deep inside it (new Reddit's words, coverParts).
    const up = el.parentElement?.closest(sel);
    const c = el.matches(sel) ? el : el.parentElement?.matches(sel) ? el.parentElement : up && this.coverPartOf(up) === el ? up : null;
    if (!c) return;
    // Its direct replies: reading one reads the replies under it too.
    for (const r of c.querySelectorAll(sel)) {
      const rp = this.coverPartOf(r);
      if (r.parentElement?.closest(sel) !== c || this.hidden.has(r) || [...r.children].some((k) => this.hidden.has(k)) || (rp && this.hidden.has(rp))) continue;
      this.about.delete(r);
      this.spoilTried.delete(r);
      this.scan(r);
    }
  }

  /** Is `post` a comment inside a comment of the site's ownThreads that is covered (and not shown): the comment, or its own part (coverParts)? */
  private underOwnThread(post: Element): boolean {
    const sel = this.opts.ownThreads;
    if (!sel || !post.matches(sel)) return false;
    const on = (e: Element) => this.hidden.has(e) && !this.revealed.has(e) && this.forGame(e);
    for (let up = post.parentElement?.closest(sel); up; up = up.parentElement?.closest(sel)) {
      // Its own part may sit deep inside it (new Reddit's words).
      const part = this.coverPartOf(up);
      // ...or a picture of its own covered beside the game's name (0.1.10, see gamePicture).
      if (on(up) || [...up.children].some(on) || (!!part && on(part)) || this.gamePicture(up)) return true;
    }
    return false;
  }

  /**
   * Are the replies of this thread judged on their own words (ownReplies), never covered with its main post? On the whole site, or for a main
   * post of `ownRepliesOf` (Reddit's posts, old and new).
   */
  private ownRepliesHere(): boolean {
    if (this.opts.ownReplies) return true;
    const sel = this.opts.ownRepliesOf;
    const m = this.mc?.el;
    return !!sel && !!m && m.matches(sel);
  }

  /** Is `post` one of the replies covered with the main post: a comment inside it where it holds its comments, else one of the run after it? */
  private underMain(post: Element): boolean {
    return this.opts.commentsInside ? this.inMain(post) : this.inRun(post);
  }

  /**
   * Before every pass: is the cover right for what the page is now? Hidden single main post: covered.
   * A main post that is not hidden, or more than one: no cover. No main post in the page: the cover
   * stays while it is still the same thread.
   */
  private syncCover(root: Node | null): void {
    this.refreshMain(root);
    const c = this.mc;
    const key = this.threadKey();
    const marked = this.coverKey !== null;
    if (!c || key === null || c.n > 1 || this.opts.hideReplies === false || this.mainShown(c.el, key)) {
      // The comments under the cover were not judged while it stood: they are now.
      if (marked) this.uncover();
      return;
    }
    if (c.el) {
      if (!this.hidden.has(c.el) && !this.holdsPictureCover(c.el)) { if (marked) this.uncover(); return; }
      this.ensureAnchor();
      // Where each reply is judged on its own (X): the block is still worked out again (replies that land late are replies), nothing is covered.
      if (this.ownRepliesHere()) { this.startReplyContext(); return; }
      if (this.coverKey !== key) { this.uncover(); this.startCover(); }
    } else if (marked && this.coverKey !== key) this.uncover();
  }

  /** Posts that arrive (or are scanned) while the main post is hidden are covered too, if they sit in the run. */
  private coverNew(root: Node): void {
    if (this.coverKey === null || !this.opts.containers) return;
    const cards = this.opts.containers;
    const el = root.nodeType === 1 ? (root as Element) : root.parentElement;
    // Comments inside the main post (not all of them are site cards): something landed in it, or it landed, so look in it again.
    if (this.opts.commentsInside) {
      const main = this.mc?.el;
      if (main && el && (main.contains(el) || el.contains(main))) this.coverInMain();
      return;
    }
    this.fixAnchor(root);
    const near = el?.closest(cards);
    if (near && !near.hasAttribute('data-gsb-under') && this.underMain(near)) this.cover(near);
    if (root.nodeType === 3) return;
    const found: Element[] = [];
    if (root.nodeType === 1 && (root as Element).matches(cards) && root !== near) found.push(root as Element);
    (root as ParentNode).querySelectorAll?.(cards).forEach((x) => found.push(x));
    for (const x of found) if (!x.hasAttribute('data-gsb-under') && this.underMain(x)) this.cover(x);
    // A reply turned up inside the block taken for the main post's own: work that out again, and cover what the run now holds.
    if (this.anchorStale) this.fixAnchor(root);
  }

  /**
   * The page was read before the replies arrived: the block taken for the main post's own held them (or a block judged to end the replies
   * was still empty). Work it out again and cover what the run now holds.
   */
  private fixAnchor(root: Node): void {
    const m = this.mc?.el;
    if (!m || this.coverKey === null) return;
    if (!this.anchorStale) {
      // A reply that arrives in a block judged to end the replies while it was empty (a heading and nothing else yet).
      const cards = this.opts.containers;
      const parent = this.anchor?.parent;
      const el = root.nodeType === 1 ? (root as Element) : root.parentElement;
      const card = cards ? el?.closest(cards) ?? (el?.querySelector(cards) ?? null) : null;
      let a: Element | null = card;
      while (a && a.parentElement !== parent) a = a.parentElement;
      if (!a || !this.ended.has(a) || this.isBoundary(a)) return;
      this.ended = new WeakSet();
      this.run = new WeakSet();
      this.out = new WeakSet();
      this.startCover();
      return;
    }
    this.startCover();
  }

  /**
   * The block taken for the main post's own must hold no other post. When it does (the page was read before the replies arrived), it is worked
   * out again, and what the too wide block had covered (a post beside the thread) is let go and judged on its own.
   */
  private ensureAnchor(): void {
    const m = this.mc?.el;
    const cell = this.anchor?.cell;
    const cards = this.opts.containers;
    if (!m || !cell || !cards) return;
    // Also when the main post was moved out of the block (a wrapper added around it).
    if (!this.anchorStale && !(cell.isConnected && this.holdsOther(cell, m, cards)) && !(m.isConnected && !cell.contains(m))) return;
    if (this.coverKey !== null) this.uncover();
    this.setAnchor(m);
    // Each reply judged on its own (X, Bluesky, Reddit): a post read as a reply while the block was too wide (a post beside the thread, read
    // before the comments arrived) is judged again on its own words (0.1.8). Only the covers reading it as a reply can give; a cover its own
    // words still call for comes back.
    if (this.ctxKey === null || !this.ownRepliesHere()) return;
    for (const h of [...this.hidden.keys()]) {
      const card = h.closest(cards);
      if (!card || card === m || m.contains(card) || card.contains(m) || this.inRun(card)) continue;
      if (!['reply', 'spoiler-word', 'near-game', 'media'].includes(h.getAttribute('data-gsb-why') ?? '')) continue;
      this.unhide(h);
      this.about.delete(card);
      this.spoilTried.delete(card);
      if (!card.isConnected) continue;
      // Read whatever the joined-text cache says (as rejudge): the card reads the same as before.
      const before = this.forceJoin;
      this.forceJoin = true;
      try {
        this.scan(card);
      } finally {
        this.forceJoin = before;
      }
    }
  }

  /** The main post was shown again: its replies are uncovered and judged on their own. */
  private uncover(): void {
    this.coverKey = null;
    const posts = [...this.doc.querySelectorAll('[data-gsb-under]')];
    posts.forEach((p) => p.removeAttribute('data-gsb-under'));
    this.changes++;
    for (const p of posts) {
      this.about.delete(p);
      this.spoilTried.delete(p);
      if (p.isConnected) this.scan(p);
    }
  }

  /** Text that belongs to `post` itself, leaving out the replies nested inside it. */
  private ownText(post: Element, sel: string): string {
    // 0.1.8: the main post of ownMain: its comments are its replies, not its words (also those that are no cards of their own).
    if (this.ownMain(post)) sel = `${sel}, ${this.opts.commentsInside}`;
    let out = '';
    const walker = this.doc.createTreeWalker(post, 4 /* SHOW_TEXT */);
    for (let n = walker.nextNode(), seen = 0; n && seen < 400 && out.length < 2000; n = walker.nextNode(), seen++) {
      const p = n.parentElement;
      if (p?.closest(sel) === post && !p.classList.contains('gsb-bar') && !this.isOff(p)) out += ` ${n.nodeValue ?? ''}`;
    }
    return out;
  }

  /** Inside a page part the user switched off. Nothing there is read, also when a whole post or link around it is. */
  private isOff(el: Element | null | undefined): boolean {
    return !!el && (this.isOffPart(el) || this.inNames(el));
  }

  /** Inside a page part the user switched off (not the names: a spoiler account's link in a person card still covers). */
  private isOffPart(el: Element): boolean {
    const sel = this.opts.offParts;
    if (!sel) return false;
    try {
      return !!el.closest(sel);
    } catch {
      return false; // a selector the browser does not know: the switch does nothing
    }
  }

  /**
   * A person's display name or handle, or anything of a person card (a bio is judged apart, see checkBio): they are never matched against
   * the list, however alike a real person's name is to a character's.
   */
  private inNames(el: Element): boolean {
    const o = this.opts;
    if (!o.names && !o.people) return false;
    try {
      return !!el.closest([o.names, o.people].filter(Boolean).join(', '));
    } catch {
      return false;
    }
  }

  /** The bio of a person card: judged on its own words, and only a high-risk signal (a story spoiler word beside a list name) covers the card. */
  private checkBio(parent: Element): void {
    if (this.pics.thumbsOnly) return; // pictures only: words are never covered
    if (SKIP_TAGS.has(parent.tagName.toUpperCase()) || (parent as HTMLElement).isContentEditable || this.skip(parent, true)) return;
    // The whole bio at once: emoji, @mentions and hashtags split it into pieces, and the name and the story word may sit in different ones.
    const bio = parent.closest(this.opts.bio!) ?? parent;
    const text = this.bioText(bio);
    // The text, not its length: a bio rewritten to a spoiler of the same length is read again.
    const key = textKey(text);
    if (this.bioTried.get(bio) === key) return;
    this.bioTried.set(bio, key);
    return this.keyed(() => this.bioTried.delete(bio), () => {
      const found = this.matcher.inspect(text);
      if (!found.spoil.size || !(found.strong.size || found.weak.size || found.context)) return;
      // The game's name beside a spoiler word has no name of its own to decide on: it is covered as a spoiler phrase, like a post.
      const decided = this.matcher.decide(found, true, true);
      if (!decided && !this.matcher.judgesPosts) return;
      this.hide(this.containerFor(parent), decided ?? { categories: [...found.spoil], custom: false }, 'spoiler-word', parent);
    });
  }

  /**
   * A display name or handle: a name by itself is never matched (a real person may share a first name with a character), but a name written as
   * a spoiler (a troll renaming an account to "<name> dies in <game>") is high risk like a bio: a story spoiler word beside a list name or the
   * game's name, or a name that hides alone beside the game's name or a spoiler word. It covers the post or card, as a spoiler account does.
   */
  private checkName(parent: Element): void {
    if (this.pics.thumbsOnly) return;
    this.releaseNameplate(parent);
    if (SKIP_TAGS.has(parent.tagName.toUpperCase()) || (parent as HTMLElement).isContentEditable || this.skip(parent, true)) return;
    if (!this.matcher.judgesPosts) return this.checkNameplate(parent); // Light: words are not judged as spoiler phrases, a strong name still is
    const row = (this.opts.names && parent.closest(this.opts.names)) || parent;
    const text = this.nameText(row);
    // The same text as last time: the spoiler-name rule has nothing new to read (a rename of the same length does), a nameplate may.
    const key = textKey(text);
    if (this.bioTried.get(row) === key) return this.checkNameplate(parent);
    this.bioTried.set(row, key);
    return this.keyed(() => this.bioTried.delete(row), () => {
      const res = this.nameSpoiler(text);
      if (res) { this.hide(this.containerFor(parent), res, 'spoiler-word', parent); return; }
      this.checkNameplate(parent);
    });
  }

  /** A bio's words as checkBio reads them: the whole bio at once, and what it carries unseen. */
  private bioText(bio: Element): string {
    return ` ${bio.textContent ?? ''} ${this.unseenText(bio, true)}`;
  }

  /** A name row's words as checkName reads them: the pieces with a space between them (a display name and handle run together otherwise, and a handle is only stripped after a space). */
  private nameText(row: Element): string {
    let text = ' ';
    const walker = this.doc.createTreeWalker(row, 4 /* SHOW_TEXT */);
    for (let n = walker.nextNode(); n && text.length < 400; n = walker.nextNode()) {
      const p = n.parentElement;
      if (p && !SKIP_TAGS.has(p.tagName.toUpperCase()) && !p.classList.contains('gsb-bar')) text += ` ${n.nodeValue ?? ''}`;
    }
    return text;
  }

  /** What a nameplate read last: its text, so any rename is read again (the row cache above, a key of the row's text, also lets the nameplate read on). */
  private nameplateRead = new WeakMap<Element, string>();

  /**
   * The one exception to "a name or handle is never matched" (owner decision): a nameplate holding a STRONG list name (it hides alone, at
   * word boundaries, glued handles split as a person reads them) gets its own small cover, the nameplate only: never the post or comment, the
   * avatar or the other taglines. A weak name, a first name or a name beside the game never counts. Inside something already covered there
   * is nothing to add.
   */
  private checkNameplate(parent: Element): void {
    const sel = this.opts.nameplates;
    if (!sel) return;
    const np = parent.closest(sel);
    // Whether text under a cover is still read (a reply under a comment covered "own content only", a row kept in a part-covered post) was
    // settled by skip() in checkName; a hide on an element already covered does nothing.
    if (!np) return;
    const text = ` ${np.textContent ?? ''}`.slice(0, 400);
    if (this.nameplateRead.get(np) === text) return;
    this.nameplateRead.set(np, text);
    return this.keyed(() => this.nameplateRead.delete(np), () => {
      const res = this.nameplateMatch(text);
      if (!res) return;
      // A small inline link inside a clickable row cannot be a blurred cover (the blur takes no clicks, so a press would land on the row under
      // it, and a strip under 24 px is tiny UI): it is covered as a collapsed line, its short label standing where the name was. The mode is
      // swapped for this one cover; remove mode stays as set. The marker (every mode) tells wordsCovered, the label sizing and the repair path.
      const swap = this.opts.hideMode === 'blur';
      if (swap) this.opts.hideMode = 'collapse';
      try {
        np.setAttribute('data-gsb-name', '');
        this.hide(np, res, 'alone', np);
      } finally {
        // Restored on every path (a throw too); the marker stays only on a nameplate that was really covered.
        if (swap) this.opts.hideMode = 'blur';
        if (!np.hasAttribute('data-gsb')) np.removeAttribute('data-gsb-name');
      }
      if (np.hasAttribute('data-gsb')) this.hidden.get(np)?.setAttribute('data-gsb-name', '');
      else this.nameplateRead.delete(np); // declined for now (a shown card, a setting): looked at again the next time
    });
  }

  /** The cover for a nameplate's text: a STRONG list name only (word boundaries, glued handles split), whatever the page context. */
  private nameplateMatch(text: string): MatchResult | null {
    // Split at capitals, digits and separators only: splitLower carves list words out of any long lowercase run ("plimboland"), which the
    // spoiler-name rule can afford (it also needs a story word or the game) but a cover on its own cannot.
    const found = this.matcher.inspect(unglue(text).toLowerCase());
    // A strong LIST name: the person's own keywords alone (custom) are not a name on this page's list.
    if (![...found.strong].some((c) => c !== 'custom')) return null;
    return this.matcher.decide(found, false, false);
  }

  /** A covered nameplate renamed to something that no longer holds a strong name gives its cover back. */
  private releaseNameplate(parent: Element): void {
    const sel = this.opts.nameplates;
    const np = sel ? parent.closest(sel) : null;
    if (!np || !np.hasAttribute('data-gsb-name') || !this.hidden.has(np)) return;
    const text = ` ${np.textContent ?? ''}`.slice(0, 400);
    if (this.nameplateRead.get(np) === text) return;
    this.nameplateRead.set(np, text);
    return this.keyed(() => this.nameplateRead.delete(np), () => {
      if (this.nameplateMatch(text)) return;
      this.unhide(np);
      np.removeAttribute('data-gsb-name');
      this.nameplateRead.delete(np);
    });
  }

  /** Is a display name or handle written as a spoiler (see checkName)? */
  private nameSpoiler(text: string): MatchResult | null {
    // A name or handle written as one word ("ZorblaxQuuxDiesInZZG9"): split at its capitals and digits, as a person would read it, then judged like the spaced name.
    const found = this.matcher.inspect(this.matcher.splitLower(unglue(text)));
    // A story word beside a name that hides alone or the game's name, or such a name beside the game. A first name or a weak name never counts alone.
    const risky = found.spoil.has('story') ? found.strong.size > 0 || !!found.game : found.strong.size > 0 && !!found.game;
    if (!risky) return null;
    // The game's name beside a spoiler word has no name of its own to decide on: it is covered as a spoiler phrase, like a post.
    return this.matcher.decide(found, true, true) ?? { categories: [...found.spoil], custom: false };
  }

  /** What a bio or name row read last: its text (textKey), so it is judged again only when it changed. */
  private bioTried = new WeakMap<Element, number>();

  /** The words of a heading, without our own labels (a covered picture inside it). */
  private headingText(h: Element | null): string {
    return h ? this.textOf(h, 600) : '';
  }

  /** `textContent`, leaving out what sits in a switched-off part. Pieces are joined with no space, as textContent does. */
  private joinedText(el: Element, cap = MAX_POST_CHARS): string {
    // Our own labels are not the page's words: "Hidden: picture next to GTA 6" must not make the block it sits in name the game.
    if (!this.opts.offParts && !this.opts.names && !this.opts.people && !el.querySelector('.gsb-bar')) return el.textContent ?? '';
    let out = '';
    const walker = this.doc.createTreeWalker(el, 4 /* SHOW_TEXT */);
    for (let n = walker.nextNode(); n && out.length <= cap; n = walker.nextNode()) {
      const p = n.parentElement;
      if (!p?.classList.contains('gsb-bar') && !this.isOff(p)) out += n.nodeValue ?? '';
    }
    return out;
  }

  /**
   * The words of `el` with a space between pieces. `textContent` runs neighbouring blocks together
   * ("...this weekGTA 6 is out"), which would glue a game mention onto the word before it.
   */
  private textOf(el: Element, cap: number): string {
    let out = '';
    const walker = this.doc.createTreeWalker(el, 4 /* SHOW_TEXT */);
    for (let n = walker.nextNode(); n && out.length < cap; n = walker.nextNode()) {
      const p = n.parentElement;
      if (!SKIP_TAGS.has(p?.tagName.toUpperCase() ?? '') && !p?.classList.contains('gsb-bar') && !this.isOff(p)) out += ` ${n.nodeValue ?? ''}`;
    }
    return out.slice(0, cap);
  }

  /** A fast chat's message is judged at Strict whatever the person's level; anything else at theirs. */
  private chatLevel(el: Element): 'strict' | undefined {
    return this.opts.chatLines && el.closest(this.opts.chatLines) ? 'strict' : undefined;
  }

  /** Discord: a chat line in a game place (its server, channel, topic or category names the game) is read as on a page about the game. */
  private gamePlace(el: Element): boolean {
    return this.chatGame && !!this.chatLevel(el);
  }

  /** The block checkJoined reads `el` in (the closest joined unit, a short post's unit, a site card's unit), and how it reads it. */
  private joinBlock(el: Element): { block: Element; inline: Element | null; card: Element | null } | null {
    // Inside a site post with no paragraph of its own (a tweet is a pile of spans), the post is the block.
    const join = el.closest(JOIN_SELECTOR);
    // A short wrapper of several posts: the post around the text (see containerFor).
    const inline = join && join.matches(POST_SELECTOR) && (join.textContent?.length ?? 0) <= MAX_POST_CHARS ? (this.unitBelow(join, el) ?? join) : join;
    const cards = this.opts.containers;
    const card = !inline && cards ? el.closest(cards) : null;
    // A block of units (Adapter.subCards): the unit around the text, not the whole block.
    const block = inline ?? (card ? this.unitOf(card, el) : null);
    return block ? { block, inline, card } : null;
  }

  /**
   * Could the scanner cover this text, anywhere on any page: a list term, the game's name, a spoiler word, a custom word (the matcher, on
   * the text and its split form, see mightMatch), or a text rule (TEXT_RULES). Changed text is held only when it cannot (content.ts).
   */
  couldCover(text: string): boolean {
    return mightMatch(text, (t) => this.matcher.inspect(t), (t) => this.matcher.splitLower(unglue(t).replace(/_/g, ' '))) || TEXT_RULES.some((r) => r.test(text)) || (!!this.article && (storyTalk(text) || TITLE_TALK.test(text) || castCredit(text)));
  }

  /**
   * A picture, video or canvas in the site post or the unit `el` is read in: such a post with few words is covered (mediaPost,
   * MEDIA_ONLY_WORDS) whatever the words say, so changed text there is never held (content.ts; review B of 589b32ea).
   */
  nearMedia(el: Element): boolean {
    const cards = this.opts.containers;
    const post = cards ? el.closest(cards) : null;
    const unit = this.joinBlock(el)?.block ?? null;
    return [post, unit].some((b) => !!b && !!b.querySelector('img, video, picture, canvas'));
  }

  /** A nameplate's words as checkNameplate reads them. */
  private nameplateText(np: Element): string {
    return ` ${np.textContent ?? ''}`.slice(0, 400);
  }

  /**
   * Every unit wider than `el`'s own text that the scanner reads it in (READ_UNITS), with its text as that reader reads it: the joined
   * block or a site card's unit (checkJoined), a search suggestion's row (checkSuggestion; review D of 34b97419: 'Qux' beside 'zorblax' in
   * another block of the row was held), a person's bio (checkBio), a name row (checkName), a nameplate (checkNameplate), a chat message's
   * embeds (judgeEmbeds), and the post around it as the post judges read it (spoilerPost, also judgePost and repliesToMention). Changed
   * text is held only when none of them can match (content.ts). No side effects.
   */
  readUnits(el: Element): { by: (typeof READ_UNITS)[number]; text: string; block: Element }[] {
    const o = this.opts;
    const out: { by: (typeof READ_UNITS)[number]; text: string; block: Element }[] = [];
    const u = this.unitRead(el);
    if (u) out.push({ by: 'checkJoined', text: u.text, block: u.block });
    // Any row of a list under a box (suggestionOf), whether or not something is typed: read whole.
    const row = el.closest('[role="listbox"] [role="option"], [role="listbox"] li, li.sbct');
    if (row) {
      const r = o.containers ? row.closest(o.containers) ?? row : row;
      out.push({ by: 'checkSuggestion', text: this.textOf(r, 500), block: r });
    }
    if (o.bio && o.people && el.closest(o.people)) {
      const bio = el.closest(o.bio);
      if (bio) out.push({ by: 'checkBio', text: this.bioText(bio), block: bio });
    }
    if (this.inNames(el)) {
      const r = (o.names && el.closest(o.names)) || el;
      out.push({ by: 'checkName', text: this.nameText(r), block: r });
    }
    const np = o.nameplates ? el.closest(o.nameplates) : null;
    if (np) out.push({ by: 'checkNameplate', text: this.nameplateText(np), block: np });
    const msg = o.embeds && o.chatLines ? el.closest(o.chatLines) : null;
    if (msg) for (const e of embedsIn(msg)) out.push({ by: 'judgeEmbeds', text: embedText(e), block: e });
    const post = this.containerFor(el);
    if (post !== el) out.push({ by: 'spoilerPost', text: `${this.textOf(post, POST_READ_CHARS)} ${this.unseenText(post)}`, block: post });
    return out;
  }

  /** The block checkJoined reads `el` in (see joinBlock) and its text as read there, or null when it reads none: changed text is judged by it (content.ts). */
  unitRead(el: Element): { block: Element; text: string } | null {
    const j = this.joinBlock(el);
    if (!j || j.block.childElementCount === 0) return null;
    return { block: j.block, text: this.blockText(j.block, j.inline, j.card) };
  }

  private blockText(block: Element, inline: Element | null, card: Element | null): string {
    const cards = this.opts.containers;
    // A post's own words only: replies nested inside it are posts in their own right.
    // A unit is no card of its own: all its words. A block of units read for words outside them: only those (each unit is read on its own).
    return inline || !block.matches(cards!) ? this.joinedText(block) : card && block === card && this.hasUnits(card) ? this.outsideUnits(card) : this.ownText(block, cards!);
  }

  /** "<b>First</b> <b>Last</b>" never matches piece by piece, so read the enclosing block as one text. */
  private checkJoined(el: Element): void {
    const j = this.joinBlock(el);
    if (!j || j.block.childElementCount === 0) return;
    const { block, inline, card } = j;
    // Every piece of text in a card leads here: read the block once per pass, unless a cover went on or came off since.
    const seen = this.joinedPass.get(block);
    if (seen && seen.pass === this.pass && seen.changes === this.changes) return;
    this.joinedPass.set(block, { pass: this.pass, changes: this.changes, gen: this.contextGen });
    return this.keyed(() => { this.joinedPass.delete(block); this.joined.delete(block); }, () => {
      const text = this.blockText(block, inline, card);
      if (text.length > MAX_POST_CHARS || (!this.forceJoin && seen?.gen === this.contextGen && this.joined.get(block) === text)) return;
      this.joined.set(block, text);
      const found = this.matcher.inspect(text);
      const ctx = this.pageAt(block) || this.gamePlace(block);
      const res = this.matcher.decide(found, ctx, ctx, this.chatLevel(block));
      if (res) this.hide(this.containerFor(block), this.settleStrict(res, block), found.strong.size ? 'alone' : found.context ? 'mention' : this.chatLevel(block) ? 'chat' : 'page', block);
      else this.headingHide(block, found, block);
    });
  }

  /**
   * A post by a spoiler account, or one that links to it: the account's page address sits in the post's links
   * (the channel line under a video, a comment's author, an @mention). The whole post is hidden, whatever it says.
   */
  private checkLinks(root: Element | Document | DocumentFragment): void {
    const links: Element[] = root.nodeType === 1 && (root as Element).matches('a[href]') ? [root as Element] : [];
    links.push(...root.querySelectorAll('a[href]'));
    for (const a of links) {
      const href = (a as HTMLAnchorElement).href;
      // As the text check does: a box being typed in and a covered thread are left alone.
      if (!href || !ACCOUNT_HOST.test(href) || this.isOffPart(a) || (a as HTMLElement).isContentEditable || a.closest('[contenteditable=""], [contenteditable="true"], .gsb-bar')) continue;
      if (this.opts.main && a.closest('[data-gsb-under]')) continue;
      const key = accountKey(href);
      const own = this.opts.ownPage && a.closest(this.opts.ownPage.owner) ? this.opts.ownPage : null;
      const listed = !!key && this.opts.accounts!.has(key);
      // Only an account link in the owner row decides; a hashtag or sound link there says nothing about the owner.
      if (own && key) this.ownPost(a, own, listed);
      else if (listed) {
        const box = this.containerFor(a);
        // "Cover pictures only, never words": just the post's pictures and videos.
        if (this.pics.thumbsOnly) for (const m of box.querySelectorAll('img, video')) this.hideMedia(m, { categories: [], custom: false }, 'account', a);
        else this.hide(box, { categories: [], custom: false }, 'account', a);
      }
    }
  }

  /**
   * A link's address changed in place (a site reusing a card for something else): only the account rule looks
   * again. A card hidden for its account is judged afresh; any other hide stays as it is, because sites such as
   * Google rewrite link addresses all the time and that says nothing about the words.
   */
  linkChanged(a: Element): void {
    if (!this.opts.accounts?.size || !a.matches('a[href]')) return;
    const card = a.parentElement?.closest('[data-gsb]');
    if (card && this.hidden.has(card) && card.getAttribute('data-gsb-why') === 'account' && !this.ownHidden.has(card) && !this.revealed.has(card)) {
      this.unhide(card);
      // Its text too: it may have changed while the card was hidden.
      this.scan(card);
      return;
    }
    // "Pictures only": the account rule hid the post's pictures, not the card; they are judged afresh the same way.
    if (this.pics.thumbsOnly) {
      for (const m of this.containerFor(a).querySelectorAll('[data-gsb-why="account"]')) if (this.hidden.has(m) && !this.revealed.has(m)) this.unhide(m);
    }
    this.checkLinks(a);
  }

  /** Page parts hidden because the page's own post is by a spoiler account. */
  private ownHidden = new Set<Element>();

  /**
   * The page's own post (a watch page): by a spoiler account, its title and description, the player and the
   * description panel are hidden and the video paused (one short only, in a feed of shorts). The site reuses these elements for the next video, so when the owner changes to someone
   * else they are shown again.
   */
  private ownPost(a: Element, own: { owner: string; parts?: string; page: string }, listed: boolean): void {
    const part = own.parts ? a.closest(own.parts) : null;
    const els = part ? [part] : [...this.doc.querySelectorAll(own.page)];
    // The owner rows name one channel in several spellings (its @handle and its channel id): the post is the
    // account's when any of them is listed, so one link not yet updated by the site decides nothing on its own.
    if (!listed) listed = [...(part ?? this.doc).querySelectorAll(own.owner)].some((o) => [...o.querySelectorAll('a[href]')].some((l) => {
      const k = accountKey((l as HTMLAnchorElement).href);
      return !!k && this.opts.accounts!.has(k);
    }));
    if (!listed) {
      // Someone else's video now: show the parts again and read their text afresh (it changed while they were hidden), and forget
      // a "show" the person gave the previous video.
      for (const el of els) this.releaseOwnPart(el);
      return;
    }
    els.forEach((el, i) => {
      this.hide(el, { categories: [], custom: false }, 'account', a);
      this.ownHidden.add(el);
      this.ownEver.add(el);
      // One video counts once in the popup, however many page parts hide it.
      if (i > 0 && this.hidden.has(el)) this.hideKeys.set(el, []);
      el.querySelectorAll('video, audio').forEach((m) => this.hush(m as HTMLMediaElement, el));
    });
  }

  /** Every page part that was ever hidden as a spoiler account's own post (YouTube reuses them for the next video). */
  private ownEver = new Set<Element>();

  /** A reused own-post part goes back to normal: not hidden for its account, any old "show" forgotten, its text read again. */
  private releaseOwnPart(el: Element): void {
    if (this.ownHidden.has(el) && this.hidden.has(el) && el.getAttribute('data-gsb-why') === 'account') this.unhide(el);
    else if (this.revealed.has(el) && this.ownEver.has(el)) {
      this.revealed.delete(el);
      el.removeAttribute('data-gsb-revealed');
    } else return;
    this.scan(el);
  }

  /**
   * The page moved to another address without reloading (YouTube going to the next video, even by the same channel): the reused
   * own-post parts are judged afresh, so a "show" given to one video never carries over to the next.
   */
  addressChanged(): void {
    this.watchMovedOn();
    for (const el of this.ownEver) {
      if (!el.isConnected) { this.ownEver.delete(el); continue; }
      if (this.revealed.has(el)) { this.revealed.delete(el); el.removeAttribute('data-gsb-revealed'); }
      else if (this.ownHidden.has(el) && this.hidden.has(el)) this.unhide(el);
      this.scan(el);
    }
    // A dialog the person showed (Facebook's photo viewer) keeps its element when the next post is swapped in: judged anew.
    for (const [d, src] of [...this.dialogSrc]) {
      if (!d.isConnected || !this.revealed.has(d)) continue;
      for (const x of [d, ...src.set]) { this.revealed.delete(x); x.removeAttribute('data-gsb-revealed'); }
      this.scan(d);
    }
    // ...and so is a viewer whose covers were made one by one: what was shown in it is covered or shown by the next photo's own words.
    for (const d of [...this.viewerList]) {
      this.viewerList.delete(d);
      if (!d.isConnected) continue;
      // Judged anew whatever was shown in it (even one cover alone: the page may give the next photo to the same picture element).
      this.viewerShown.delete(d);
      for (const x of d.querySelectorAll('[data-gsb-revealed]')) { this.revealed.delete(x); x.removeAttribute('data-gsb-revealed'); }
      this.scan(d);
    }
    // The address now names a post the person showed (a grid tile pressed, then opened): what was covered in its dialog or page before the
    // address changed (the site can put the dialog in first, read while the address was still the grid's) comes off, as inShownMain would
    // have let it be (0.1.10). Its comments are still judged on their own there.
    // Remove mode: a new address is a new visit; areas shown with their line's press may get their line again (removed-areas.ts).
    for (const [area, rec] of this.areaLines) if (rec.state === 'shownThisVisit') this.areaLines.delete(area);
    if (this.opts.hideMode === 'remove') for (const el of this.hidden.keys()) if (el.getAttribute('data-gsb') === 'remove') this.areaDirty.add(el);
    if (this.areaDirty.size) this.queueAreas();
    const k = this.opts.main ? this.threadKey() : null;
    if (k !== null && this.revealedThreads.has(k)) {
      this.refreshMain(this.doc);
      for (const [el, bar] of [...this.hidden]) if (el.isConnected && this.inShownMain(el)) this.uncoverEl(el, bar);
    }
    this.scheduleStack();
  }

  /** The watch page's video (its address and v=) when the address last changed: see watchMovedOn. */
  private watchKey = '';

  /**
   * A watch page that moved on to another video in place (YouTube's autoplay loads it into the same player, often with no navigation
   * event, and the title and channel row still show the previous video for a moment): who chose it is decided as on yt-navigate-start,
   * and a "show" given to the player of the previous video does not carry over. The player is judged afresh: on the words still there
   * now, and again when the new video's words arrive.
   */
  private watchMovedOn(): void {
    const own = this.opts.ownPage;
    const key = this.videoKey();
    const was = this.watchKey;
    this.watchKey = key;
    if (!own || !was || was === key || !key.startsWith('/watch?') || !was.startsWith('/watch?')) return;
    movedOn(this.doc);
    for (const el of [...this.doc.querySelectorAll('[data-gsb-revealed]')]) {
      if (!el.closest(own.page) || !this.revealed.has(el)) continue;
      this.revealed.delete(el);
      el.removeAttribute('data-gsb-revealed');
      this.scan(el);
    }
  }

  /** Pauses a video hidden with a spoiler account's post, and again if it starts by itself while still hidden. */
  private hushed = new WeakSet<Element>();
  private hush(media: HTMLMediaElement, holder: Element): void {
    if (!media.paused) media.pause();
    if (this.hushed.has(media)) return;
    this.hushed.add(media);
    media.addEventListener('play', () => {
      if (this.hidden.has(holder) && holder.getAttribute('data-gsb-why') === 'account' && !this.revealed.has(holder)) media.pause();
    });
  }

  /** Takes a hide off again (its label too). */
  private unhide(el: Element): void {
    this.uncoverEl(el);
    this.ownHidden.delete(el);
  }

  /** Which cover each bar belongs to: a bar whose cover left the page is a leftover. */
  private barOwner = new WeakMap<HTMLElement, Element>();
  /** Covers at one spot with the first one's (stackBars): that one bar shows and shows them all. */
  private stacked = new Map<Element, Element[]>();
  private stackPending = false;
  /** The cover and those whose bars are not shown for being at its spot, still covered: one click (or hold) is for all of them. */
  private groupOf(el: Element): Element[] {
    const group = new Set([el, ...(this.stacked.get(el) ?? []).filter((g) => this.hidden.has(g))]);
    const other = this.layerPair(el);
    if (other) group.add(other);
    // The parts of a dialog still covered (not one the person showed, whose later covers are their own).
    const mine = this.dialogOf.get(el);
    if (mine && [...this.dialogSrc].some(([d, src]) => src.set === mine && this.covered(d))) for (const g of mine) if (this.hidden.has(g)) group.add(g);
    // Every cover inside a covered dialog the cover is in (a nested dialog's parts, a comment covered on its own) is one group.
    // Known limit: one press shows EVERY cover inside the dialog while it is covered, covers deeper in a part and in nested dialogs included.
    // Known limit (a product call): in a photo viewer (see viewerOf) one press shows EVERY cover inside it: the photo, comments' pictures and comments covered for their words alike.
    // (0.1.8: never a comment's own cover inside the main post of ownMain, see ownComment: it keeps its own press, and that press shows only
    // the comment and the covers stacked under its bar, never the post or the rest of the viewer.)
    if (this.ownComment(el)) return [...group];
    for (const d of this.dialogSrc.keys()) if (d.contains(el) && d !== el && this.covered(d)) for (const g of this.hidden.keys()) if (d.contains(g) && g !== d && !this.ownComment(g)) group.add(g);
    // Any cover inside a covered viewer (a photo, a comment's picture: covers made one by one, not as the dialog's parts) too.
    const v = this.opts.hideMode === 'blur' ? this.viewerOf(el) : null;
    if (v && this.covered(v)) for (const g of this.hidden.keys()) if (v.contains(g) && g !== v && !this.ownComment(g)) group.add(g);
    return [...group];
  }

  /**
   * Adapter `videoLayers`: the other cover of a video and the decorative copy of its picture behind it. The copy is a picture that is a
   * direct child of the box holding that one video, and at least as large as the video's cover.
   */
  private layerPair(el: Element): Element | null {
    if (!this.opts.videoLayers) return null;
    const holds = (img: Element, video: Element) => {
      const a = img.getBoundingClientRect();
      const b = video.getBoundingClientRect();
      return b.width > 0 && a.width >= b.width && a.height >= b.height && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    };
    if (el.localName === 'img') {
      const videos = el.parentElement?.querySelectorAll('video');
      if (videos?.length !== 1) return null;
      for (let n: Element | null = videos[0]!; n && n !== el.parentElement; n = n.parentElement) if (this.hidden.has(n)) return holds(el, n) ? n : null;
      return null;
    }
    if (!el.querySelector('video') && el.localName !== 'video') return null;
    for (let n = el.parentElement, i = 0; n && i < LAYER_DEPTH; n = n.parentElement, i++) {
      if (n.querySelectorAll('video').length !== 1) return null;
      for (const c of n.children) if (c.localName === 'img' && this.hidden.has(c) && holds(c, el)) return c;
    }
    return null;
  }

  /** 0.1.8: a cover in a comment inside the main post of ownMain: its own unit, never shown with the post (groupOf, groupKey, samePost). */
  private ownComment(g: Element): boolean {
    const m = this.mc?.el;
    return !!m && this.ownMain(m) && this.inMainComment(g);
  }
  /**
   * Two covers in one post or card, or close together in the page (a few levels up): only those can be at one spot. `ca` and `cb`
   * are their cards (closest container, or null), found once per cover by the caller.
   */
  private sameSpotScope(a: Element, b: Element, ca: Element | null, cb: Element | null): boolean {
    // A cover in a card and one outside any card are never at one spot.
    if (this.opts.containers && (ca || cb)) return ca === cb;
    const ups = new Set<Element>();
    for (let x = a.parentElement, n = 0; x && n < 4; x = x.parentElement, n++) ups.add(x);
    for (let y = b.parentElement, n = 0; y && n < 4; y = y.parentElement, n++) if (ups.has(y)) return true;
    return false;
  }
  private scheduleStack(): void {
    if (this.stackPending || this.opts.hideMode !== 'blur') return;
    this.stackPending = true;
    const view = this.doc.defaultView;
    const run = () => { this.stackPending = false; this.stackBars(); };
    if (view?.requestAnimationFrame) view.requestAnimationFrame(run);
    else setTimeout(run, 0);
  }
  /**
   * One bar per spot: covers that overlap at one spot (a poster beside a covered video, tiles laid over each other) keep their
   * covers, but a bar lying mostly under an earlier one is not shown; the earlier bar shows the whole group. All bars are
   * measured in one go, then written.
   */
  private stackBars(): void {
    // Measured with every bar shown: a bar not shown last time is laid out where it would be. Runs only when covers change.
    for (const bar of this.hidden.values()) if (bar?.hasAttribute('data-gsb-stacked')) bar.removeAttribute('data-gsb-stacked');
    this.stacked.clear();
    // Each pair is compared: on a page with very many covers the bars stay as they are (a dialog's parts are still one group).
    const many = this.hidden.size > STACK_MAX;
    const shown: { el: Element; bar: HTMLElement; r: DOMRect; u: DOMRect; card: Element | null }[] = [];
    const cards = this.opts.containers;
    for (const [el, bar] of this.hidden) {
      if (!bar?.isConnected || bar.style.display === 'none' || (many && !this.inViewer(el))) continue;
      const r = bar.getBoundingClientRect();
      // Its card once per cover, not once per pair.
      // A cover laid over a card from a layer of its own (a hover preview) is at that card's spot.
      if (r.width && r.height) shown.push({ el, bar, r, u: el.getBoundingClientRect(), card: cards ? el.closest(cards) ?? this.overCard.get(el) ?? null : null });
    }
    // The first in the page leads its group.
    shown.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    // Over half of the smaller one: two bars on each other, or two covers on one spot (their bars then sit one under the other).
    const mostly = (p: DOMRect, q: DOMRect) => {
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
      const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      return w > 0 && h > 0 && w * h >= 0.5 * Math.min(p.width * p.height, q.width * q.height);
    };
    const leaderOf = new Map<Element, Element>();
    // The parts of one dialog are one group: the first one's bar shows, and shows them all. (Only in blur mode, where stackBars runs:
    // a collapsed dialog keeps one line per part, a click on any of them still shows the group.)
    // The lead is the first part whose bar can be clicked (the page's own buttons and panels may lie over one); else the best placed.
    // Every cover inside one viewer is one group, however it was made (as the dialog's parts, or one by one: a photo, a comment's picture):
    // the lead is the largest one whose bar can be clicked, else the best placed (the bar is put at its centre, see clearDialogBars).
    const views = new Map<Element, typeof shown>();
    this.viewerLeads.clear();
    const coveredNow = new Map<Element, boolean>();
    const isCovered = (d: Element) => coveredNow.get(d) ?? coveredNow.set(d, this.covered(d)).get(d)!;
    for (const x of shown) {
      // (The outer viewer shown, a dialog covered by its parts inside it is still a group of its own: groupKey.)
      const v = this.groupKey(x.el, isCovered);
      if (v) (views.get(v) ?? views.set(v, []).get(v)!).push(x);
    }
    // The largest by what is in the window: a tall cover mostly off screen does not lead.
    const area = (x: { el: Element }) => this.visArea(x.el);
    for (const parts of views.values()) {
      if (parts.length < 2) continue;
      // On Facebook: the largest in the window leads, and one in the window when there is one (a scrolled-off photo's bar is no bar).
      if (this.opts.viewers) parts.sort((a, b) => area(b) - area(a));
      const inWindow = this.opts.viewers ? parts.filter((x) => area(x) > 0) : [];
      let lead = parts[0]!;
      let best = -1;
      for (const x of inWindow.length ? inWindow : parts) {
        const sc = this.spotScore(x.el, x.bar);
        if (sc > best) { best = sc; lead = x; }
        if (sc >= SPOT_OK) break;
      }
      for (const x of parts) if (x !== lead) leaderOf.set(x.el, lead.el);
      this.viewerLeads.add(lead.el);
    }
    // A video and the copy of its picture behind it (layerPair): the picture's label, above the video, is the one shown.
    if (this.opts.videoLayers && !many) {
      const at = new Set(shown.map((x) => x.el));
      for (const x of shown) {
        const video = x.el.localName === 'img' ? this.layerPair(x.el) : null;
        if (video && at.has(video) && leaderOf.get(x.el) !== video) leaderOf.set(video, x.el);
      }
    }
    const root = (el: Element): Element => { let r = el; for (let n = 0; leaderOf.has(r) && n < 50; n++) r = leaderOf.get(r)!; return r; };
    for (let i = 0; i < shown.length && !many; i++) {
      const a = shown[i]!;
      for (let j = 0; j < i; j++) {
        const b = shown[j]!;
        // The cheap test first: most pairs are nowhere near each other.
        if (!mostly(a.r, b.r) && !(a.u.width && a.u.height && b.u.width && b.u.height && mostly(a.u, b.u))) continue;
        // A cover inside another (a reply covered inside a thread that keeps its replies' own covers, words over a player)
        // keeps its own bar; so do covers in different posts (a hovercard or a fixed player over a post is there for a moment).
        if (a.el.contains(b.el) || b.el.contains(a.el) || !this.sameSpotScope(a.el, b.el, a.card, b.card)) continue;
        // The later one in the page loses its bar to the group's first, whose bar shows the whole group.
        if (leaderOf.has(a.el)) continue;
        const rb = root(b.el);
        if (rb === a.el) continue;
        leaderOf.set(a.el, rb);
      }
    }
    const now = new Set<HTMLElement>();
    for (const { el, bar } of shown) {
      if (!leaderOf.has(el)) continue;
      now.add(bar);
      const lead = root(el);
      (this.stacked.get(lead) ?? this.stacked.set(lead, []).get(lead)!).push(el);
    }
    // An open suggestion list lies over the page (Google's, under its search box): a bar of the page under it would paint over its rows,
    // as a second label on a row. It is not shown until the list closes (the list's size change runs this again).
    for (const list of this.popLists) {
      if (!list.isConnected) { this.popLists.delete(list); continue; }
      const lr = list.getBoundingClientRect();
      if (!lr.width || !lr.height) continue;
      for (const { bar, r } of shown) if (!list.contains(bar) && Math.min(r.right, lr.right) > Math.max(r.left, lr.left) && Math.min(r.bottom, lr.bottom) > Math.max(r.top, lr.top)) now.add(bar);
    }
    for (const bar of now) bar.setAttribute('data-gsb-stacked', '');
    // The bars that show for a viewer's group are looked after on each refit and scroll, whenever the group was made.
    if (this.opts.viewers) for (const parts of views.values()) for (const x of parts) if (!leaderOf.has(x.el) && !this.probeBars.has(x.bar)) { this.probeBars.set(x.bar, x.el); this.watchScroll(); }
    // A bar shown again may still wait to be placed (settleBars skips stacked bars).
    if (this.undecided.size || this.barOver.size || this.probeBars.size) this.queueRefit();
  }

  /** A covered dialog: one of its parts is still covered, and the person has not shown it. What was left of one shown, or judged clean since, is no group. */
  private covered(d: Element): boolean {
    if (!d.isConnected || this.revealed.has(d) || this.viewerShown.has(d)) return false;
    const src = this.dialogSrc.get(d);
    if (src) return [...src.set].some((p) => this.hidden.has(p));
    for (const g of this.hidden.keys()) if (g !== d && d.contains(g)) return true;
    return false;
  }

  /** Viewers (dialogs) the person showed: what is covered in one later is its own group. `viewerList` is those still to be judged anew when the page moves on. */
  private viewerShown = new WeakSet<Element>();
  private viewerList = new Set<Element>();

  /**
   * The viewer a cover is in: the outermost dialog around it that is a dialog covered by its parts, or, on a site whose dialogs are photo
   * viewers (opts.viewers, Facebook), whose largest picture or video in the window is covered, at least 150 px each way and not in a
   * comment (see bigPicture). A post modal whose photo is clean, or that has no photo, is no viewer: each cover keeps its own bar.
   * Nested dialogs are one viewer with the outermost. Null for the rest.
   */
  private viewerOf(el: Element): Element | null {
    let found: Element | null = null;
    for (let n = this.up(el); n; n = this.up(n)) {
      if (this.isDialogEl(n) && (this.dialogSrc.has(n) || (this.opts.viewers && this.bigPicture(n)))) found = n;
    }
    return found;
  }
  /** What bigPicture answered, kept for one run of the script only (the page can change after it) and dropped when a cover is made or taken off. */
  private bigMemo = new Map<Element, boolean>();
  /** The biggest picture or video in the window in this dialog (the media itself, not its cover's box) is covered, at least 150 px each way, and not in a reply block. */
  private bigPicture(d: Element): boolean {
    const seen = this.bigMemo.get(d);
    if (seen !== undefined) return seen;
    if (!this.bigMemo.size) queueMicrotask(() => this.bigMemo.clear());
    let top: Element | null = null;
    let most = 0;
    for (const m of d.querySelectorAll('img, video')) {
      const a = this.visArea(m);
      if (a > most) { most = a; top = m; }
    }
    let big = false;
    if (top && !(this.opts.replies && top.closest(this.opts.replies))) {
      const r = top.getBoundingClientRect();
      const win = this.doc.defaultView;
      const w = Math.min(r.width, win ? win.innerWidth : r.width), h = Math.min(r.height, win ? win.innerHeight : r.height);
      if (w >= 150 && h >= 150) for (let n: Element | null = top; n && n !== d; n = n.parentElement) if (this.hidden.has(n)) { big = true; break; }
    }
    this.bigMemo.set(d, big);
    return big;
  }
  private dialogAt = 0;
  private dialogYes = false;
  /** Is a dialog in the page? Looked for at most twice a second. */
  private hasDialog(): boolean {
    const now = Date.now();
    if (now - this.dialogAt > 500) { this.dialogAt = now; this.dialogYes = !!this.doc.querySelector('[role="dialog"], [role="alertdialog"], dialog'); }
    return this.dialogYes;
  }
  /** A group whose bar's cover has left the window (a scrolled viewer) while another of its covers is in it: the groups are made again (scheduleStack runs once a frame at most). */
  private checkLeads(): void {
    if (!this.opts.viewers || !this.viewerLeads.size) return;
    for (const lead of this.viewerLeads) {
      const list = this.stacked.get(lead);
      if (!list || !lead.isConnected) continue;
      // The lead has left the window while another of its group is in it, or its dialog stopped being a viewer.
      if ((this.visArea(lead) === 0 && list.some((g) => this.visArea(g) > 0)) || !this.inViewer(lead)) { this.scheduleStack(); return; }
    }
  }
  /** The covers that lead a viewer's group (stackBars): only these are looked at by checkLeads, not covers stacked for lying on each other. */
  private viewerLeads = new Set<Element>();
  /** Where the bars of a cover are looked after (clearDialogBars): in a dialog covered by its parts, or in a photo viewer. */
  private inViewer(el: Element): boolean {
    if (this.dialogOf.has(el)) return true;
    // A cheap look first: no dialog around the cover (in the page itself, not a shadow tree) is no viewer.
    if (!this.opts.viewers || (el.getRootNode() === this.doc && !el.closest('[role="dialog"], [role="alertdialog"], dialog'))) return false;
    return !!this.viewerOf(el);
  }
  /** The dialog a cover is grouped in: its viewer while covered, else the outermost covered dialog of parts around it. `cov` answers covered(d). */
  private groupKey(el: Element, cov: (d: Element) => boolean = (d) => this.covered(d)): Element | null {
    // 0.1.8: a comment's cover inside the main post of ownMain is never in the post's group (a Facebook post opened as a viewer): it keeps its
    // own bar, and a press on the post's bar does not show it.
    if (this.ownComment(el)) return null;
    const v = this.viewerOf(el);
    if (v && v !== el && cov(v)) return v;
    let out: Element | null = null;
    for (const d of this.dialogSrc.keys()) if (d !== el && d.contains(el) && cov(d) && (!out || d.contains(out))) out = d;
    return out;
  }
  /** The area of an element's box that is in the window. */
  private visArea(el: Element): number {
    const win = this.doc.defaultView;
    const r = el.getBoundingClientRect();
    if (!win) return r.width * r.height;
    const w = Math.min(r.right, win.innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, win.innerHeight) - Math.max(r.top, 0);
    return w > 0 && h > 0 ? w * h : 0;
  }

  /**
   * Another extension or the page can write filter: ... !important into a covered element's own style (a video tool, a style
   * reset): that outranks our stylesheet and lifts the blur while the label stays. That one inline filter is taken off while the
   * cover is on, at once (a watcher on the style of covered elements only), and given back when the cover comes off. A writer
   * that keeps putting it back is let be after a while, never fought in a loop.
   */
  private styleWatch = typeof MutationObserver === 'undefined' ? null : new MutationObserver((muts) => {
    for (const m of muts) this.keepBlur(m.target as Element);
  });
  /** Elements this start has guarded: the count of tries is per start, so a long session never gives up for good. */
  private guarded = new WeakSet<Element>();
  private keepBlur(el: Element): void {
    const s = (el as HTMLElement).style;
    if (!s || this.opts.hideMode !== 'blur' || !this.hidden.has(el) || s.getPropertyPriority('filter') !== 'important') return;
    const t = TAKEN_FILTER.get(el) ?? { value: '', tries: 0 };
    if (!this.guarded.has(el)) { this.guarded.add(el); t.tries = 0; }
    if (++t.tries > 50) return;
    t.value = s.getPropertyValue('filter');
    TAKEN_FILTER.set(el, t);
    s.removeProperty('filter');
  }

  /**
   * A card covered for its words keeps its header and action rows in view (Adapter.keepParts): never when the match is in one of them or
   * they name anything on the list. Its other children, ones added later too, stay covered by the cover rule (COVERS).
   */
  private keepRows(el: Element, why: Why, at?: Element): void {
    this.clearKeep(el);
    if (why === 'near-game' || why === 'media') return;
    // A small box holding a text field (a reply box, a form): covered with the field, a choice and the buttons kept usable.
    if (el.matches(SMALL_BOX_SELECTOR) && el.querySelector(FIELD_SELECTOR) && !(this.opts.containers && el.matches(this.opts.containers)) && !(this.opts.panels && el.matches(this.opts.panels))) {
      const kept = [...el.children].filter((k) => k.matches(`${FIELD_SELECTOR}, button`) || !!k.querySelector(FIELD_SELECTOR));
      // A kept child with words of its own beside its field would leave them readable: then the box is covered whole.
      // (A field's own label is the form's words, read anyway since kept rows are read: see skip.)
      const wordy = (k: Element) => !k.matches(`${FIELD_SELECTOR}, button`) && [...k.querySelectorAll('*')].some((d) => !d.closest(`${FIELD_SELECTOR}, button, label, legend`) && [...d.childNodes].some((n) => n.nodeType === 3 && !!n.nodeValue?.trim()));
      if (!kept.length || kept.some(wordy) || (at && at !== el && kept.some((k) => k.contains(at)))) return;
      this.markKeep(el, kept);
      return;
    }
    const parts = this.opts.keepParts;
    if (!parts) return;
    for (const [card, sel] of Object.entries(parts)) {
      if (!el.matches(card)) continue;
      let kept: Element[];
      try {
        // Anywhere in the card (X's rows sit deep in it), never inside a post quoted in it (a link box of its own), nor one inside another.
        const quoted = (k: Element) => { for (let a = k.parentElement; a && a !== el; a = a.parentElement) if (a.matches('[role="link"]')) return true; return false; };
        kept = [...el.querySelectorAll(sel)].filter((k) => !quoted(k));
        kept = kept.filter((k) => !kept.some((o) => o !== k && o.contains(k)));
      } catch {
        return;
      }
      if (!kept.length || (at && at !== el && kept.some((k) => k.contains(at)))) return;
      // The match is often found in the card read as a whole: rows that hold any listed name or a spoiler word are not kept. The game's own
      // name (a game community's name in the header) is a marker, never a spoiler by itself.
      for (const k of kept) {
        const f = this.matcher.inspect(` ${this.textOf(k, 600)} ${this.unseenText(k, true)}`);
        if (f.strong.size || f.weak.size || f.spoil.size) return;
      }
      this.markKeep(el, kept);
      return;
    }
  }

  /** Keep `kept` in view under the cover of `el` (keepRows): the rows, and the wrappers on their way down. */
  private markKeep(el: Element, kept: Element[]): void {
    // A wrapper on the way that holds words of its own would leave them in view: then nothing is kept.
    for (const k of kept) {
      for (let a = k.parentElement; a && a !== el; a = a.parentElement) if ([...a.childNodes].some((n) => n.nodeType === 3 && !!n.nodeValue?.trim())) return;
    }
    for (const k of kept) {
      k.setAttribute('data-gsb-kept', '');
      for (let a = k.parentElement; a && a !== el; a = a.parentElement) a.setAttribute('data-gsb-via', '');
    }
    el.setAttribute('data-gsb-keep', '');
  }

  /** Take keepRows' marks off. */
  private clearKeep(el: Element): void {
    el.removeAttribute('data-gsb-keep');
    for (const k of el.querySelectorAll('[data-gsb-kept], [data-gsb-via]')) k.removeAttribute(k.hasAttribute('data-gsb-kept') ? 'data-gsb-kept' : 'data-gsb-via');
    for (const k of el.querySelectorAll('[data-gsb-via]')) k.removeAttribute('data-gsb-via');
  }

  private uncoverEl(el: Element, bar = this.hidden.get(el)): void {
    this.mapCovered.delete(el);
    // A nameplate cover taken off (absorbed by a wider cover, released, shown): the next read judges it afresh.
    if (el.hasAttribute('data-gsb-name')) {
      el.removeAttribute('data-gsb-name');
      this.nameplateRead.delete(el);
    }
    this.releaseMedia(el);
    giveBackFilter(el);
    if (bar) this.probeBars.delete(bar);
    if (this.stacked.size || bar?.hasAttribute('data-gsb-stacked')) this.scheduleStack();
    // A post of an emptied area back on the page: its line goes (removed-areas.ts).
    if (this.areaLines.size) this.queueAreas(el);
    this.unmark(el);
    el.removeAttribute('data-gsb');
    this.clearKeep(el);
    el.removeAttribute('data-gsb-why');
    el.removeAttribute('data-gsb-source');
    // Its label goes with it, so nothing would end a peek: a peek left behind would void the next cover on it.
    el.removeAttribute('data-gsb-peek');
    if (bar) { this.barOver.delete(bar); this.undecided.delete(bar); }
    bar?.remove();
    this.sizes?.unobserve(el);
    this.hidden.delete(el);
    this.bigMemo.clear();
  }

  private checkMedia(el: Element): void {
    if (this.skip(el) || isEmote(el)) return;
    const text = this.mediaText(el);
    const verdict = this.gifVerdict(el);
    const label = verdict === 'none' ? '' : libraryLabel(el);
    let res = text ? this.matcher.match(text, this.pageContext) : null;
    if (!res && label) res = this.matcher.match(label, this.pageContext);
    if (res) res = this.settleStrict(res, el);
    // Inside a known card the whole card goes, like it does for text; elsewhere, or with "pictures only", just the image.
    if (res) { const found = this.pics.thumbsOnly ? null : this.cardFor(el); const card = found && !this.cappedCard(found) ? found : null; if (card) this.hide(card, res, 'alone', el); else this.hideMedia(el, res, 'alone', el); }
    else {
      if (verdict === 'dirty') this.coverGif(el, label, text);
      this.mediaPost(el);
      this.nearGame(el, text);
      this.recheckOnLoad(el);
    }
  }

  /**
   * Discord puts a library GIF's words (the message's link, the video's label) or the video itself on the page after the first
   * look, when only a plain picture (its loading placeholder) or a wordless video was there and was covered as one. When something
   * arrives in a message, a picture cover in it is lifted if it holds a library GIF and every picture under it is now judged clean
   * (avatars and emoji, too small for these rules, aside). Not a cover for words, not one in a message covered for its words: those
   * stay. What was under the cover is then read again as usual.
   */
  private liftCleanGif(root: Element): void {
    const item = discordMessageOf(root);
    if (!item || this.wordsCovered(item)) return;
    for (const c of [item, ...item.querySelectorAll('[data-gsb]')]) {
      const why = this.whyOf.get(c);
      if (!this.hidden.has(c) || (why !== 'near-game' && why !== 'media')) continue;
      const media = c.matches('img, video') ? [c] : this.mediaIn(c);
      // One with no size yet (not loaded, no width stated) may be big: it counts too. Discord's data: placeholder is judged clean
      // through its GIF (placeholderFor), so it never holds a lift back.
      const unsized = (m: Element) => m.matches('img, video') && !m.getAttribute('width') && !((m as HTMLImageElement).naturalWidth || (m as HTMLVideoElement).videoWidth);
      // The cover can sit on the placeholder alone (near-game, read live), with the GIF beside it, outside the cover: the
      // placeholder of a library GIF counts as that GIF.
      const gif = (m: Element) => isLibraryGif(m, this.opts.gifs) || placeholderFor(m) !== null;
      const pics = media.filter((m) => gif(m) || this.bigMedia(m, NAMED_CARD_MEDIA_PX) || this.isThumb(m) || unsized(m));
      if (!pics.some(gif) || !pics.every((m) => this.mediaVerdict(m) === 'clean')) continue;
      this.uncoverEl(c);
      // All of it is read again, words too: text that came while it was covered was skipped then (as rejudge does).
      const before = this.forceJoin;
      this.forceJoin = true;
      try {
        this.scan(c);
      } finally {
        this.forceJoin = before;
      }
    }
  }

  private gifVerdicts = new WeakMap<Element, { key: string; v: 'clean' | 'dirty' | 'none' }>();

  /**
   * A reaction GIF from a library is judged by its words: 'clean' (the words say nothing about the game, so it
   * is shown), 'dirty' (they do), or 'none' (not a library GIF, no words, or the setting is "picture").
   */
  private gifVerdict(el: Element): 'clean' | 'dirty' | 'none' {
    if (this.pics.reactionGifs === 'picture') return 'none';
    // A placeholder picture beside a library GIF goes with it when the GIF is shown; otherwise it is a picture like any other.
    const gif = placeholderFor(el);
    if (gif) return this.gifVerdict(gif) === 'clean' ? 'clean' : 'none';
    const isGif = isLibraryGif(el, this.opts.gifs);
    const label = isGif ? libraryLabel(el) : '';
    const key = `${libraryUrls(el).join('|')}|${label}`;
    const seen = this.gifVerdicts.get(el);
    if (seen && seen.key === key) return seen.v;
    let v: 'clean' | 'dirty' | 'none' = 'none';
    if (isGif && label !== '') {
      const f = this.matcher.inspect(label);
      v = this.matcher.match(label, this.pageContext) || f.context || f.strong.size || f.weak.size || f.spoil.size ? 'dirty' : 'clean';
    }
    this.gifVerdicts.set(el, { key, v });
    return v;
  }

  private replyPics = new WeakMap<Element, { pass: number; key: string; v: boolean }>();

  /** What the media check asks: a library GIF is judged by its words, else a plain picture in a reply by its own. */
  private mediaVerdict(el: Element): 'clean' | 'dirty' | 'none' {
    const g = this.gifVerdict(el);
    if (g === 'clean') {
      // The card's own aria-label is not read here: a clean label decides, and a card covered for its words is caught by wordsCovered.
      // A clean label still gives way to what its reply sits under: a covered post, or a words cover it was under before.
      const cards = this.opts.containers;
      const card = cards ? el.closest(cards) : null;
      return card && this.isReply(card) && this.heldBack(el, card) ? 'none' : 'clean';
    }
    return g !== 'none' ? g : this.replyPicture(el) ? 'clean' : 'none';
  }

  /** The address a picture is known by (no query); '' when it has none, and then it is never taken for the same picture. */
  private picSrc(el: Element): string {
    // Markup only: currentSrc changes once the picture loads (a 2x address), which would read as another picture.
    const a = el.getAttribute('src') || libraryUrls(el, false, false)[0] || '';
    return a.split(/[?#]/)[0] ?? '';
  }

  /**
   * A reply picture that must stay covered whatever its own words say: its card is covered for its words (the address is
   * recorded), it was under such a cover at this same address, or the page's own post is covered for its words.
   */
  private heldBack(el: Element, card: Element): boolean {
    const src = this.picSrc(el);
    if (this.wordsCovered(card)) { this.underWords.set(el, src); return true; }
    return (src !== '' && this.underWords.get(el) === src) || this.primaryCovered(card);
  }

  /** Is this card a reply (a comment, or a post on a thread page that is not the main post)? Feeds, searches and chats: no. */
  private isReply(card: Element): boolean {
    const o = this.opts;
    if (o.replies === null) return false;
    const sel = o.replies ?? o.threads;
    if (sel && card.matches(sel)) return true;
    // On a thread page only what follows the main post, before the first boundary: not the posts above it or the suggestions after.
    // Not where the comments are named (Facebook): those are its replies, and a post after the main post's block (a suggested one) is not one.
    const main = o.main && !o.replies ? this.mc?.el : null;
    return !!main && card !== main && !main.contains(card) && this.inRun(card);
  }

  /** Media that is not a reply's own picture: video, a thumbnail, the main post's, a quoted or linked post's, one of a gallery. */
  private ownMedia(el: Element, card: Element): boolean {
    if ((el.tagName === 'VIDEO' && !this.isGifType(el)) || this.isThumb(el)) return true;
    const main = this.mc?.el;
    // Not a comment inside the main post (Instagram): that is a reply, and its picture follows the reply photo setting.
    if (main && (card === main || (main.contains(card) && !this.inMain(card)))) return true;
    const cards = this.opts.containers!;
    let quoted = el.closest('[role="link"]');
    // A wordless, label-less photo link (Facebook wraps a comment photo in one) is the picture's own link: look at the box around it.
    const pl = this.opts.picLinks;
    if (quoted && pl && quoted.matches(pl) && !(quoted.textContent ?? '').trim() && !quoted.getAttribute('aria-label')) quoted = quoted.parentElement?.closest('[role="link"]') ?? null;
    if (quoted && quoted !== card && card.contains(quoted)) return true;
    const a = el.closest('a[href]');
    // A GIF's link goes to its page in the library (giphy.com/gifs/...): that is the GIF itself, not a link card.
    if (a && card.contains(a) && !this.isGifType(el)) {
      try {
        const u = new URL(a.getAttribute('href')!, this.doc.baseURI);
        if (u.host !== (this.doc.location?.host ?? '') && !/\.(jpe?g|png|gif|webp|avif)$/i.test(u.pathname)) return true;
      } catch { /* an address that does not parse is not a link out */ }
    }
    let big = 0;
    for (const m of card.querySelectorAll('img')) if (m.closest(cards) === card && this.bigMedia(m, NAMED_CARD_MEDIA_PX) && ++big > 1) return true;
    return false;
  }

  /** GIF-type media: a library GIF, the site's own GIF picker video, or a picture whose address ends in .gif. */
  private isGifType(el: Element): boolean {
    if (isLibraryGif(el, this.opts.gifs, false)) return true;
    const gifPath = (u: string | null) => {
      try { return !!u && /\.gif$/i.test(new URL(u, this.doc.baseURI).pathname); } catch { return false; }
    };
    return [el, ...el.querySelectorAll('source')].some((x) => gifPath(x.getAttribute('src')));
  }

  /**
   * A plain picture that is all a reply says (no own words naming the game, a label that does not either, not the game's own
   * media) is treated like a clean reaction GIF: shown. Setting "cover", or any doubt, gives false (the usual rules).
   */
  private replyPicture(el: Element): boolean {
    // Avatars, icons and emoji are never covered by these rules: skip the reading for them.
    if (!this.bigMedia(el, NAMED_CARD_MEDIA_PX)) return false;
    // The cheap checks first: both kinds set to cover, then the kind of this one. GIFs judged by their label: a library GIF goes
    // by its label (none here) and the reply's words, whatever replyGifs says.
    const host = this.lightHost(el);
    const labelGif = this.pics.reactionGifs === 'label' && (isLibraryGif(el, this.opts.gifs) || (inRedditGiphy(host) && this.isGifType(el)));
    const gifsOn = this.pics.replyGifs !== 'cover' || labelGif;
    const photosOn = this.pics.replyPhotos !== 'cover';
    if (!gifsOn && !photosOn) return false;
    if (!(labelGif || (this.isGifType(el) ? gifsOn : photosOn))) return false;
    const cards = this.opts.containers;
    // Across a small player's shadow root too (Reddit plays a reply's GIF in its shreddit-player): the reply is around the player.
    // Its link, label and addresses are read there too: the player's own attributes and the link around it are outside the root.
    const card = cards ? host.closest(cards) : null;
    if (!cards || !card || !this.isReply(card)) return false;
    // The reply's own words, @names and addresses included: a listed name inside one still counts. Other pictures' alt text,
    // labels and hashtag links in the reply count too; community and permalink links do not (they would name the game on its own subreddit).
    // The card's own label and title count too (Bluesky puts the post's words in the aria-label of the post box).
    const ownRaw = `${this.ownText(card, cards)} ${this.unseenText(card, true)} ${card.getAttribute('aria-label') ?? ''} ${card.getAttribute('title') ?? ''}`;
    const link = host.closest('a');
    const label = [this.mediaText(el), host !== el ? this.mediaText(host) : '', link?.getAttribute('title')].filter(Boolean).join(' ');
    const urls = [...new Set([...libraryUrls(el, false), ...(host !== el ? libraryUrls(host, false) : [])])];
    const addr = `${this.addressWords(el, urls)}${host !== el ? ` ${this.addressWords(host, [])}` : ''}`;
    const key = `${urls.join('|')}|${label}|${addr}|${ownRaw}`;
    const seen = this.replyPics.get(el);
    if (seen && seen.pass === this.pass && seen.key === key) return seen.v;
    const names = (t: string) => { const f = this.matcher.inspect(t); return f.context || f.strong.size > 0 || f.weak.size > 0 || f.spoil.size > 0; };
    // Address words count only for the game's own names (see addressWords); alt text, titles and labels get the full rule.
    const named = (t: string) => { const f = this.matcher.inspect(t); return f.context || f.strong.size > 0; };
    // A picture that sat under a words cover and is still at the same address stays covered when the text is later replaced.
    const v = !this.heldBack(el, card)
      && !this.ownMedia(el, card)
      && !(this.pics.reactionGifs === 'picture' && isLibraryGif(el, this.opts.gifs))
      && !names(ownRaw)
      && !this.matcher.match(label, this.pageContext) && !names(label) && !named(addr);
    this.replyPics.set(el, { pass: this.pass, key, v });
    if (v) { this.replyShown.add(el); this.replyShownAny = true; }
    return v;
  }

  private underWords = new WeakMap<Element, string>();

  /**
   * Every address and word-like data value tied to a picture, read as words: query, srcset, sources, poster, the link, and data-*
   * attributes whose name says they hold words or an address. Attributes only. Underscores, dots and the like count as spaces (a
   * file named after the game). Opaque address tokens (16+ characters, 6 or more letter/digit runs: hashes, signatures, IDs) are dropped;
   * data-* values are never dropped. The caller judges these with the
   * game's own names only: everyday URL words and random IDs must not cover every picture.
   */
  private addressWords(el: Element, urls: string[]): string {
    const runs = (t: string) => (t.match(/\p{L}+/gu)?.length ?? 0) + (t.match(/\p{N}+/gu)?.length ?? 0);
    const words = (v: string, drop: boolean) => safe(v).split(/[\s/?&=#_+.:,;-]+/).filter((t) => !(drop && t.length >= 16 && runs(t) >= 6)).join(' ');
    const parts = urls.map((u) => words(u, true));
    for (const a of el.attributes) {
      if (a.value.length < 400 && /title|alt|label|caption|desc|name|src|url|href|original|poster|image|img|gif|mp4|video/i.test(a.name) && !/^data-(gsb|testid|id|index)/i.test(a.name) && /^data-/i.test(a.name)) parts.push(words(a.value, false));
    }
    return parts.join(' ');
  }

  /** On sites whose comments sit beside the page's own post (new Reddit; the adapter names the post): a post covered by its words covers their reply pictures too. */
  private primaryCovered(card: Element): boolean {
    const o = this.opts;
    if (!o.primaryPost || !o.threads || !card.matches(o.threads)) return false;
    // The lookup is kept while the post is connected, and an empty one for the current scan pass.
    if (!(this.primary && (this.primary.el ? this.primary.el.isConnected : this.primary.pass === this.pass))) this.primary = { pass: this.pass, el: this.doc.querySelector(o.primaryPost) };
    const p = this.primary.el;
    return !!p && !p.contains(card) && this.wordsCovered(p);
  }
  private primary: { pass: number; el: Element | null } | null = null;

  /**
   * The match for a picture cover. When covers carry a source: `sitePictures` if the global picture choice alone (pictures checked, and
   * `byGlobal`) would not have made it, so the site's own choice did.
   */
  private pictureRes(byGlobal: (g: Pictures) => boolean): MatchResult {
    const g = this.opts.coverSource?.globalPictures;
    const res: CoverResult = { categories: [], custom: false };
    if (g && !(g.hideImages && byGlobal(g))) res.sitePictures = true;
    return res;
  }

  /** Pictures the reply rule let through: the only ones a late word in the text can still change (see relook). */
  private replyShown = new WeakSet<Element>();
  private replyShownAny = false;

  /**
   * The game's name (or a word that points at it) has just turned up in `parent`: look again at the pictures beside it. The usual
   * near-game look is for the game's name in "post" mode. A picture the reply rule let through is looked at for any such word,
   * in any mode but off, since its own reading has just changed. With no such picture nothing more is read.
   */
  private relook(parent: Element, found: Found): void {
    if (!this.pics.hideImages) return;
    const mode = this.pics.mediaNearGame;
    const all = found.context && mode === 'post';
    const late = this.replyShownAny && !!(found.context || found.strong.size || found.weak.size || found.spoil.size);
    if (!all && !late) return;
    const box = this.cardFor(parent) ?? this.heroOf(parent) ?? parent.closest('figure, a');
    if (box) for (const m of this.mediaIn(box)) if (all || this.replyShown.has(m)) mode === 'off' ? this.mediaPost(m) : this.nearGame(m);
    // A caption that is a card of its own: the slides of its post are beside it.
    const post = all && box && this.opts.containers ? box.parentElement?.closest(this.opts.containers) : null;
    if (post && this.captionOf(post) === box) for (const m of this.mediaIn(post)) if (m.closest(this.opts.slides!)) mode === 'off' ? this.mediaPost(m) : this.nearGame(m);
  }

  /** A library GIF whose words point at the game: cover just the GIF, wherever the near-game rule applies. */
  private coverGif(el: Element, label: string, own: string): void {
    const mode = this.pics.mediaNearGame;
    if (mode === 'off' || !this.matcher.judgesPosts || this.skip(el) || el.closest('nav, header, footer')) return;
    // A reply under a covered main post (X, see replyContext) counts as on a page about the game, as in nearGame.
    const c = this.opts.containers ? this.cardFor(el) : null; // (0.1.8: a comment that is no card is its unit, see cardFor)
    const page = this.pageAt(el) || (!!c && this.replyContext(c));
    if (page || (mode === 'post' && this.namedBeside(el, `${own} ${label}`))) {
      this.hideMedia(el, this.pictureRes((g) => g.mediaNearGame !== 'off' && (page || g.mediaNearGame === 'post')), 'near-game');
    }
  }

  /** A live stream's player or the site's own artwork (the adapter's keepClear): never covered, never paused or muted. Not on recorded media (keepClearNot). */
  private keptClear(el: Element): boolean {
    const sel = this.opts.keepClear;
    if (!sel) return false;
    try {
      const root = el.closest(sel);
      if (!root || this.opts.keepClearNot?.test(`${this.doc.location?.hostname ?? ''}${this.doc.location?.pathname ?? ''}${this.doc.location?.search ?? ''}`)) return false;
      // A live stream has no end (duration Infinity); a recorded video has one. An offline channel page that replays a recorded broadcast is not live:
      // it is judged like any video. Not known yet (NaN: nothing loaded, or still loading) counts as live, and is looked at again when it is.
      // The site's own live signal (liveMarks) wins over the duration: a live channel's player can hold a finite one for a while (0.1.10 report).
      const media = el instanceof HTMLMediaElement ? el : playerIn(root);
      if (media) {
        this.watchDuration(media);
        if (this.playerNow(media, root) === 'recorded') return false;
      }
      return true;
    } catch {
      return false; // a selector the browser does not know: nothing is kept clear
    }
  }

  /** Each kept-clear player's state when last looked at (live-player.ts): a player covered as recorded that is live now is released. */
  private playerStates = new WeakMap<HTMLMediaElement, PlayerState>();
  private playerNow(media: HTMLMediaElement, root: Element): PlayerState {
    const now = playerState(isRecorded(media.duration), this.liveMarked(root));
    const was = this.playerStates.get(media);
    this.playerStates.set(media, now);
    if (was && playerStep(was, now) === 'release') this.releasePlayer(root);
    return now;
  }

  /**
   * The site says this player is live (the adapter's liveMarks: Twitch's LIVE pill, viewer count, stream timer): a mark in the player, or one in
   * this channel's own info (the stream's info under the player). Not a card's, a side bar's, another player's, nor one in a block that links
   * another channel (a rail of other channels' cards, review of cfc5e53). Unsure: not live (a cover the person can lift, never a leak).
   */
  private liveMarked(root: Element): boolean {
    const sel = this.opts.liveMarks;
    if (!sel) return false;
    if (root.querySelector(sel)) return true;
    const own = channelOf(this.doc.location?.pathname ?? '');
    if (!own) return false;
    const host = this.doc.location?.host;
    const away = ['nav, aside, header', this.opts.keepClear, this.opts.containers].filter(Boolean).join(', ');
    for (const m of this.doc.querySelectorAll(sel)) {
      if (m.closest(away)) continue;
      // The smallest block around the mark that links this channel (its name row), below the block it shares with the player; a block on the way
      // that links another channel ends the look for this mark.
      for (let b = m.parentElement; b && !b.contains(root); b = b.parentElement) {
        const links = [...b.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) => a.host === host).map((a) => channelOf(a.pathname));
        if (links.some((c) => c && c !== own)) break;
        if (links.includes(own)) return true;
      }
    }
    return false;
  }

  /** A live signal arrived (it loads late for a logged-out viewer): each kept-clear player is looked at again (playerNow releases it). */
  private liveArrived(root: Element): void {
    const sel = this.opts.liveMarks;
    if (!sel || !this.opts.keepClear || !(root.matches(sel) || root.querySelector(sel))) return;
    for (const p of this.doc.querySelectorAll(this.opts.keepClear)) { const m = playerIn(p); if (m) this.keptClear(m); }
  }

  /**
   * A player covered as recorded is live after all: its picture covers come off (never a cover for words, nor one the person showed), and the
   * sound and play this extension took from it come back.
   */
  private releasePlayer(root: Element): void {
    for (const c of [root, ...root.querySelectorAll('[data-gsb]')]) {
      const why = c.getAttribute('data-gsb-why');
      if (!this.hidden.has(c) || this.revealed.has(c) || (why !== 'near-game' && why !== 'media')) continue;
      this.uncoverEl(c);
      this.changes++;
    }
    giveBack(root.querySelectorAll<HTMLMediaElement>('video, audio'));
  }

  private durationWatched = new WeakSet<Element>();
  /** A player that turns out to be recorded (its duration becomes finite: a recorded broadcast loads, the page moves from a live channel to a video) is judged again. */
  private watchDuration(media: HTMLMediaElement): void {
    if (this.durationWatched.has(media)) return;
    this.durationWatched.add(media);
    // Tied to this scanner (a restart aborts it: a dead scanner must not cover or mute later). A finite reading is trusted only if it still holds a moment
    // later: a live stream's player can pass through a finite duration while it starts or ends, and must not be covered for good by that.
    const signal = this.playAbort.signal;
    media.addEventListener('durationchange', () => {
      // A stream with no end now (a player covered while it held a finite duration): looked at again, which releases it (playerNow). Trusted only
      // if it still holds a moment later, as a finite reading is below: a recording's source swap must not uncover it.
      const endless = () => media.isConnected && !Number.isNaN(media.duration) && !isRecorded(media.duration);
      if (endless()) window.setTimeout(() => { if (!signal.aborted && endless()) this.keptClear(media); }, 1200);
      if (!isRecorded(media.duration) || !media.isConnected) return;
      window.setTimeout(() => {
        if (signal.aborted || !isRecorded(media.duration) || !media.isConnected) return;
        this.nearGame(media);
        this.quiet();
      }, 1200);
    }, { signal });
  }

  private waitingForLoad = new WeakSet<Element>();
  /** Loaded pictures and background boxes that had no layout when they were read (recheckOnLoad, bgPictures): read again on their first size. */
  private unlaid = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
    const view = this.doc.defaultView;
    for (const e of entries) {
      if (!e.contentRect.width && !e.contentRect.height) continue;
      this.unlaid?.unobserve(e.target);
      this.unlaidSet.delete(e.target);
      // A box: still a background picture once laid out (wide enough, not the painted layer of a picture beside it).
      if (e.target.isConnected && (e.target.tagName === 'IMG' || (view && this.bgPicture(e.target, view)))) this.checkMedia(e.target);
    }
  });
  /** What unlaid watches, so the clean-up can let go of what left the page before it ever got a size (prune). */
  private unlaidSet = new Set<Element>();
  private watchUnlaid(el: Element): void {
    this.unlaid?.observe(el);
    this.unlaidSet.add(el);
  }
  /** This scan started under the hold of a restart that had covers (content.ts sets it): only then is anything below looked at. */
  holding = false;
  /** No size because that hold (data-gsb-hold) takes it away. */
  private heldAway(e: Element): boolean {
    return this.holding && !e.getClientRects().length && !!this.closestAcross(e, '[data-gsb-hold]');
  }
  /** Background boxes and pictures too small in that state, and pictures covered in it, whose painted layer could not be measured (hideMedia): looked at once the hold is lifted. */
  private underHold = new Set<Element>();
  private coveredUnderHold = new Map<Element, (box: Element) => void>();
  /** The hold is lifted: what it kept off the page has its size again, and nothing else would read it now. Before the browser draws; all sizes first, then the covers. */
  holdLifted(): void {
    if (!this.holding) return;
    this.holding = false;
    const view = this.doc.defaultView;
    this.pass++;
    const open = view ? [...this.underHold].filter((e) => e.isConnected && (e.tagName === 'IMG' || this.bgPicture(e, view))) : [];
    const boxes = [...this.coveredUnderHold].filter(([e]) => e.isConnected).map(([e, again]) => [again, this.paintBox(e)] as const);
    this.underHold.clear();
    this.coveredUnderHold.clear();
    for (const [again, box] of boxes) again(box);
    for (const e of open) {
      // One with no size yet stays watched for it.
      if (e.getClientRects().length && this.sizeOf(e).w) {
        this.unlaid?.unobserve(e);
        this.unlaidSet.delete(e);
      }
      this.checkMedia(e);
    }
  }
  private quieted = new WeakSet<Element>();

  /**
   * On a page about the game: stop video that started by itself and mute audio, once per element.
   * A page the person has already clicked on is left alone, so a video they pressed play on is never stopped.
   */
  quiet(): void {
    if (!this.pageContext || (!this.opts.pauseVideo && !this.opts.muteAudio)) return;
    const active = (this.doc.defaultView?.navigator as Navigator & { userActivation?: { hasBeenActive: boolean } } | undefined)?.userActivation?.hasBeenActive;
    this.doc.querySelectorAll('video, audio').forEach((m) => {
      if (this.quieted.has(m) || this.keptClear(m)) return;
      const media = m as HTMLMediaElement;
      this.quieted.add(m);
      if (this.opts.muteAudio) {
        tookMute(media);
        HELD_MUTED.delete(media);
      }
      if (this.opts.pauseVideo && !active) tookPause(media);
    });
  }

  /** A picture still loading has no size yet, so the size-based rules skip it: look again once it has loaded. */
  private recheckOnLoad(el: Element): void {
    if (el.tagName !== 'IMG') return;
    // Loaded or not: a picture still loading had a cover by the size the page's CSS gives it.
    if (this.heldAway(el) && !this.bigMedia(el)) this.underHold.add(el);
    // A loaded picture with no layout yet (Bluesky mounts a post page hidden and shows it a moment later): no load is coming, and showing it
    // changes nothing the page watcher sees, so it is looked at again once it has a size. Only one declined by its size now.
    if ((el as HTMLImageElement).complete) {
      if (this.unlaid && !el.getAttribute('width') && !el.getClientRects().length && !this.bigMedia(el)) this.watchUnlaid(el);
      return;
    }
    if (this.bigMedia(el) || this.waitingForLoad.has(el)) return;
    this.waitingForLoad.add(el);
    el.addEventListener(
      'load',
      () => {
        this.waitingForLoad.delete(el);
        if (el.isConnected) this.checkMedia(el);
      },
      { once: true },
    );
  }

  /**
   * The element that paints a picture. X (and others) draw the picture as a sibling's background-image under a see-through
   * <img>: a cover on that <img> shows its label but leaves the picture in plain view, so the box holding both is covered.
   * Bluesky lays a poster over its video and Facebook a picture beside its images: the same idea, a cousin, not a sibling.
   * So: the smallest box up to 6 levels up (Bluesky: 5) that holds a background picture over half of this media and stays near its size.
   */
  private paintBox(el: Element): Element {
    if (el.tagName !== 'IMG' && el.tagName !== 'VIDEO') return el;
    const view = this.doc.defaultView;
    // A video not laid out yet has no size: measure from the nearest box around it that has one.
    let r = el.getBoundingClientRect();
    for (let x = el.parentElement, up = 0; (!r.width || !r.height) && x && up < 4; x = x.parentElement, up++) r = x.getBoundingClientRect();
    const area = r.width * r.height;
    // Never above the site's player (keepClear) the media is in (0.1.10 report: a Twitch channel page's player cover took the whole channel column,
    // name row, buttons and about panels, for a picture painted behind the player).
    const cap = this.playerRootOf(el);
    let a: Element | null = el.parentElement;
    for (let up = 0; a && up < 6 && a !== this.doc.body && (!cap || cap.contains(a)); up++, a = a.parentElement) {
      const ar = a.getBoundingClientRect();
      if (area && ar.width * ar.height > 3 * area) break;
      for (const c of a.querySelectorAll('*')) {
        if (c === el || el.contains(c)) continue;
        // A site's player layer (its poster) is covered with the video by the stylesheet: the player does not become the cover, so its
        // play button stays pressable.
        if (this.playerLayer(c)) continue;
        // Set inline or by a stylesheet, on the element or on a ::before / ::after layer of it.
        const bg = view ? [view.getComputedStyle(c), view.getComputedStyle(c, '::before'), view.getComputedStyle(c, '::after')].map((st) => st.backgroundImage).join(' ') : (c as HTMLElement).style?.backgroundImage ?? '';
        if (!/url\(/.test(bg)) continue;
        const cr = c.getBoundingClientRect();
        const w = Math.min(r.right, cr.right) - Math.max(r.left, cr.left);
        const h = Math.min(r.bottom, cr.bottom) - Math.max(r.top, cr.top);
        // Over half of the media, or (no sizes yet, a page still laying out) a sibling of it.
        if ((area && w > 0 && h > 0 && w * h >= area / 2) || (!area && c.parentElement === el.parentElement)) return a;
      }
    }
    return el.tagName === 'VIDEO' ? this.playerBox(el, r) : el;
  }

  /** The outermost of the site's players (the adapter's keepClear) around a picture or video, or null. Never the media itself (Kick's #video-player). */
  private playerRootOf(el: Element): Element | null {
    const sel = this.opts.keepClear;
    if (!sel) return null;
    try {
      let top: Element | null = null;
      for (let n = el.parentElement?.closest(sel) ?? null; n; n = n.parentElement?.closest(sel) ?? null) top = n;
      return top;
    } catch {
      return null; // a selector the browser does not know
    }
  }

  /** In one of the site's player layers (PlayerLayers), inside its player. */
  private playerLayer(el: Element): boolean {
    const pl = this.opts.playerLayers;
    if (!pl) return false;
    try {
      return !!el.closest(pl.layers)?.closest(pl.player);
    } catch {
      return false;
    }
  }

  /**
   * A video's player: its controls, big play button and badges are laid over it as siblings (RES, Reddit's own player), so a
   * cover on the <video> alone leaves them clickable and they start it. The outermost wrapper up to 4 levels up that is
   * as tall as the video (within 10%) and up to 3 times as wide (a portrait video in a wide frame has side space for controls)
   * and holds no more than a few words is covered instead, with everything in it. A shorter or taller wrapper ends the climb.
   */
  private playerBox(el: Element, r: DOMRect): Element {
    let box = el;
    if (!r.width || !r.height) return box;
    const cap = this.playerRootOf(el); // never above the site's player (see paintBox)
    for (let p = el.parentElement, up = 0; p && up < 4 && p !== this.doc.body && (!cap || cap.contains(p)); p = p.parentElement, up++) {
      // Never a page-level part, page chrome, a form or a part covered for its words; and not a wrapper that holds other pictures.
      if (this.pageLevel(p) || p.matches('nav, header, footer, aside, form') || p.closest('[data-gsb-under]') || (this.opts.containers && p.matches(this.opts.containers))) break;
      const pr = p.getBoundingClientRect();
      if (Math.abs(pr.height - r.height) > 0.1 * r.height || pr.width > 3 * r.width || pr.width < 0.9 * r.width || this.captionLength(p) > 80) break;
      if ([...p.querySelectorAll('[data-gsb]')].some((c) => c !== el && !['near-game', 'media'].includes(c.getAttribute('data-gsb-why') ?? '')) || this.holdsOtherMedia(p, el, r)) break;
      box = p;
    }
    return box;
  }

  /** Does the wrapper hold a visible picture, video, frame or canvas besides this video, other than a poster over it or a control's? */
  private holdsOtherMedia(wrap: Element, video: Element, r: DOMRect): boolean {
    for (const c of wrap.querySelectorAll('img, video, iframe, canvas')) {
      const k = c.closest('button, label, [class*="controls"], [class*="controller"]');
      if (c === video || video.contains(c) || (k && wrap.contains(k))) continue;
      const cr = c.getBoundingClientRect();
      // Not shown, or a pixel or an avatar.
      if (!cr.width || !cr.height || Math.max(cr.width, cr.height) < TINY_MEDIA_PX) continue;
      const w = Math.min(r.right, cr.right) - Math.max(r.left, cr.left);
      const h = Math.min(r.bottom, cr.bottom) - Math.max(r.top, cr.top);
      if (w <= 0 || h <= 0 || w * h < (cr.width * cr.height) / 2) return true;
    }
    return false;
  }

  /**
   * The words a wrapper holds besides a player's own controls: not our labels, not style or script text, and not the text of
   * buttons, labels and control panels (time, tooltips, quality names), which is no caption or title.
   */
  private captionLength(root: Element): number {
    const skip = 'style, script, noscript, template, svg, .gsb-bar, button, label, [role="button"], [role="slider"], [class*="controller"], [class*="controls"]';
    let n = 0;
    const walk = (e: Element): void => {
      for (const c of e.childNodes) {
        if (c.nodeType === 3) n += (c.nodeValue ?? '').trim().length;
        else if (c.nodeType === 1 && !(c as Element).matches(skip)) walk(c as Element);
        if (n > 80) return;
      }
    };
    walk(root);
    return n;
  }

  /**
   * A video or audio in a covered box stays paused and muted until the box is shown: it is stopped now and again if a script
   * starts it (one listener on the page, and one in each open shadow root holding such media: new Reddit's player lives in one),
   * and its sound is turned off, then back on when the cover comes off. Media added to the box later are held too.
   */
  private playAbort = new AbortController();
  private playListening = false;
  private repauses = new WeakMap<Element, { n: number; since: number }>();
  /** Per cover: the media this extension muted under it, so exactly those are unmuted when it comes off (HELD_MUTED holds the rest). */
  private mutedIn = new Map<Element, Set<HTMLMediaElement>>();
  private listenedRoots = new WeakSet<Node>();

  /** The videos and audio in a box: in its own tree, in the open shadow roots inside it (a few levels deep) and in its own. */
  private coveredMedia(box: Element, listen = false): HTMLMediaElement[] {
    const out: HTMLMediaElement[] = [];
    let seen = 0;
    const walk = (root: Element | ShadowRoot, depth: number): void => {
      if (root instanceof ShadowRoot && listen) this.listenForPlay(root);
      for (const m of root.querySelectorAll('video, audio')) out.push(m as HTMLMediaElement);
      if (depth >= 3) return;
      for (const e of root.querySelectorAll('*')) {
        if (++seen > 2000) return;
        if (e.shadowRoot) walk(e.shadowRoot, depth + 1);
      }
    };
    if (box.matches('video, audio')) out.push(box as HTMLMediaElement);
    else walk(box, 0);
    if (box.shadowRoot) walk(box.shadowRoot, 1);
    return out;
  }

  /** The cover that holds a node, through shadow roots (a media element inside one is held by a cover around its host). */
  private coverOf(node: Element): Element | null {
    for (let n: Element | null = node; n; ) {
      const h = n.closest('[data-gsb], [data-gsb-revealed], [data-gsb-in="keep"]');
      if (h) return h;
      const root = n.getRootNode();
      n = root instanceof ShadowRoot ? root.host : null;
    }
    return null;
  }

  private onPlay = (e: Event): void => {
    const media = e.target as Element | null;
    if (!media || !media.matches?.('video, audio')) return;
    // The nearest cover or show decides: a video the person showed inside a covered comment may play.
    const h = this.coverOf(media);
    // A video this extension muted that the site has since moved out of every cover (a mini player, a pinned player): it is nobody's to hold.
    if (!h && HELD_MUTED.delete(media as HTMLMediaElement)) {
      (media as HTMLMediaElement).muted = false;
      return;
    }
    if (!h || !h.hasAttribute('data-gsb') || !this.hidden.has(h) || this.revealed.has(h) || h.hasAttribute('data-gsb-peek')) return;
    // The sound stays off whatever the player does; a player that starts itself again after every pause is left after 20 tries
    // within 10 seconds.
    this.muteHeld(media as HTMLMediaElement, h);
    const now = Date.now();
    let t = this.repauses.get(media);
    if (!t || now - t.since > 10_000) this.repauses.set(media, (t = { n: 0, since: now }));
    // A video autoplay chose stays held whatever the player does, until the person shows it. A play right after a press of the
    // person's (a try through the cover) is refused, not taken: shown, it stays paused, so their next click starts it, not stops it.
    // A play the page started by itself is taken, and given back on show.
    if (++t.n <= 20 || autoNav) {
      if (autoNav || !pressedLately()) tookPause(media as HTMLMediaElement);
      else (media as HTMLMediaElement).pause();
    }
  };

  /** A press of the person's on the big play button over a covered video: shown and played, like the label and then play. */
  private onPlayPress = (e: Event): void => {
    const pl = this.opts.playerLayers;
    const t = e.target;
    if (!e.isTrusted || !pl?.play || !(t instanceof Element) || !t.closest(pl.play)) return;
    for (const v of t.closest(pl.player)?.querySelectorAll('video') ?? []) {
      const h = this.coverOf(v);
      if (!h || !this.hidden.has(h) || this.revealed.has(h)) continue;
      this.showPress(h);
      v.play()?.catch(() => {});
    }
  };

  private listenForPlay(root: Node): void {
    if (this.listenedRoots.has(root)) return;
    this.listenedRoots.add(root);
    root.addEventListener('play', this.onPlay, { capture: true, signal: this.playAbort.signal });
  }

  /** Turn the sound off under `box` and remember it (also for a video a restarted scanner muted before: it is still ours to unmute). */
  private muteHeld(m: HTMLMediaElement, box: Element): void {
    if (!m.muted) {
      tookMute(m);
      HELD_MUTED.add(m);
    }
    if (!HELD_MUTED.has(m)) return;
    let set = this.mutedIn.get(box);
    if (!set) this.mutedIn.set(box, (set = new Set()));
    set.add(m);
  }

  /** The cover comes off: the sound this extension turned off comes back (the video stays paused: the person presses play). */
  private releaseMedia(box: Element): void {
    const set = this.mutedIn.get(box);
    if (!set) return;
    this.mutedIn.delete(box);
    for (const m of set) if (HELD_MUTED.delete(m)) m.muted = false;
  }

  /** Media muted under a cover that the site has moved out of it: the sound comes back (they need not play first). */
  private releaseStrayMedia(): void {
    for (const [box, set] of this.mutedIn) {
      for (const m of set) {
        if (this.coverOf(m) === box) continue;
        set.delete(m);
        if (!this.coverOf(m) && HELD_MUTED.delete(m)) m.muted = false;
      }
      if (!set.size) this.mutedIn.delete(box);
    }
  }

  private pausedWhileCovered(box: Element): void {
    if (!this.hidden.has(box) || this.revealed.has(box)) return;
    // Media under a cover of their own inside this one (a part the person showed, a kept reply) are not this cover's to hold.
    const root = box.getRootNode();
    if (root instanceof ShadowRoot) this.listenForPlay(root);
    for (const m of this.coveredMedia(box, true)) {
      if (this.coverOf(m) !== box) continue;
      tookPause(m);
      this.muteHeld(m, box);
      this.hidden.get(box)?.toggleAttribute('data-gsb-held', autoNav);
    }
    if (this.playListening) return;
    this.playListening = true;
    this.listenForPlay(this.doc);
    this.doc.addEventListener('click', this.onPlayPress, { capture: true, signal: this.playAbort.signal });
  }

  /**
   * Cover a picture or video where it is painted. A poster or picture layer can arrive after the media was covered (Bluesky lays
   * its poster over the video later), so look once more when the media loads and after a moment; the wider cover then takes
   * over (hide drops the cover inside it).
   */
  private hideMedia(el: Element, res: MatchResult, why: Why, at?: Element): void {
    if (this.keptClear(el)) return;
    // A picture of an article about the game follows its caption (see articleRules).
    if ((why === 'near-game' || why === 'media') && this.relaxed && this.article?.contains(el)) {
      const caption = captionText(el);
      if (hasWords(caption) && !this.articleJudge(caption)) return;
    }
    let box = this.paintBox(el);
    this.hide(box, res, why, at);
    // A post thumbnail's link opens the post's picture or its page: a press on its cover is the cover's (guardBars).
    if (this.isThumb(el)) el.closest('a[href]')?.setAttribute(THUMB_LINK_ATTR, '');
    // A player box that could not be covered (a whole page part, a shown or covered part): the video itself still is.
    if (box !== el && el.tagName === 'VIDEO' && !this.hidden.has(box) && !this.revealed.has(box)) { box = el; this.hide(el, res, why, at); }
    this.pausedWhileCovered(box);
    if (box !== el || (el.tagName !== 'IMG' && el.tagName !== 'VIDEO')) return;
    const again = (measured?: Element) => {
      if (!el.isConnected || !this.hidden.has(el) || this.revealed.has(el) || el.getAttribute('data-gsb-why') !== why) return;
      const later = measured ?? this.paintBox(el);
      if (later !== el) { this.hide(later, res, why, at); this.pausedWhileCovered(later); } else this.pausedWhileCovered(el);
    };
    if (this.heldAway(el)) this.coveredUnderHold.set(el, again);
    setTimeout(() => again(), 1500);
    el.addEventListener(el.tagName === 'VIDEO' ? 'loadeddata' : 'load', () => again(), { once: true });
  }

  /** A video, or a picture wide enough to show something. Avatars, icons and emoji fall under the size. */
  private bigMedia(el: Element, least?: number): boolean {
    if (el.tagName === 'VIDEO') return true;
    const floor = least ?? (this.opts.containers && el.closest(this.opts.containers) ? CARD_MEDIA_PX : BIG_MEDIA_PX);
    // A picture drawn as a background has no width attribute: its laid-out box counts.
    if (el.tagName !== 'IMG') { const r = this.sizeOf(el); return r.w >= floor && r.h >= floor / 2; }
    const m = el as HTMLImageElement;
    // A control's picture that is not displayed (a toggled icon) and states no width has no size: its file's natural size says nothing.
    if (!el.getAttribute('width') && !el.getClientRects().length) {
      const control = el.closest('button, label, [role="button"]');
      if (control && control.getBoundingClientRect().width < BIG_MEDIA_PX) return false;
    }
    // A picture that has not loaded and states no width has size 0 here and is left alone: guessing would
    // blur every icon on the page. It is looked at again when it finishes loading (recheckOnLoad).
    // A thin strip (a site's wordmark, a divider: Google's 285x16 logo) is the page's own chrome, not a picture of anything: icon height, whatever its width.
    const h = Number(el.getAttribute('height')) || m.naturalHeight || 0;
    // Judged by the stated or natural height, but a loaded and displayed picture that is shown tall is not a strip (a page's own height="1" markup
    // scaled up by its CSS): a broken picture that renders short has not loaded, so its rendered height is not asked.
    const shown = m.complete && m.naturalHeight > 0 && el.getClientRects().length > 0 ? m.height : 0;
    if (h > 0 && h < 24 && !(shown >= 24)) return false;
    return (m.width || Number(el.getAttribute('width')) || m.naturalWidth || 0) >= floor;
  }

  /**
   * Laid-out sizes, read once per scan pass. A label added makes the next size read lay out the whole page again, so a scan
   * reads its pictures' sizes first (readSizes), before any label, and later checks in the same pass use those.
   */
  private boxSizes = new WeakMap<Element, { pass: number; w: number; h: number }>();
  private bgSeen = new WeakMap<Element, { pass: number; found: Element[] }>();
  /** A comment or reply (not a post): its picture-only cover stays the whole card, as before (the owner's answers are about posts). */
  private replyPost(post: Element): boolean {
    const o = this.opts;
    // Reddit: the comment containers are named apart from the posts. X: on a status page every article but the main one is a reply.
    if (o.primaryPost && o.threads && post.matches(o.threads)) return true;
    // (Not where the comments are named, Facebook: those go by the rule below, and a box around the main post is no reply.)
    if (o.main && o.threadKey && !o.replies && o.threadKey.test(this.doc.location?.pathname ?? '') && !post.matches(o.main)) return true;
    // Facebook: a comment's block (it holds its replies, which a cover of its picture alone would leave in view), and a reply inside one
    // that is a post box of its own (an article with siblings).
    if (o.replies && (post.matches(o.replies) || post.parentElement?.closest(o.replies))) return true;
    return false;
  }

  /** A banner or icon, not a picture worth a cover of its own (a 100 x 18 strip): its post is covered whole, as before. */
  private iconSized(el: Element): boolean {
    const s = this.sizeOf(el);
    return s.h > 0 && s.w > 0 && (s.h < 24 || s.w < 24);
  }

  private sizeOf(el: Element): { w: number; h: number } {
    const seen = this.boxSizes.get(el);
    if (seen && seen.pass === this.pass) return seen;
    const r = el.getBoundingClientRect();
    const e = { pass: this.pass, w: r.width, h: r.height };
    this.boxSizes.set(el, e);
    return e;
  }
  private widthOf(el: Element): number {
    return this.sizeOf(el).w;
  }
  private readSizes(el: Element): void {
    if (this.opts.containers) this.bgPictures(el);
  }

  /**
   * Pictures drawn only as a background (a computed background-image url, on the element or its ::before / ::after), with no
   * <img> or <video> in them: Bluesky's video tiles and Facebook's cards. Only inside a site's posts and cards, never page
   * chrome, and never a block of text with a background (that is judged as text).
   */
  private bgPictures(root: ParentNode): Element[] {
    const cards = this.opts.containers;
    const view = this.doc.defaultView;
    if (!cards || !view) return [];
    const scopes = root.nodeType === 1 && (root as Element).closest(cards) ? [root as Element] : [...(root.querySelectorAll?.(cards) ?? [])];
    const out: Element[] = [];
    for (const scope of scopes) {
      // A post is looked through once per scan pass, though its text, its cover and the scan itself all ask.
      const seen = this.bgSeen.get(scope);
      if (seen && seen.pass === this.pass) { out.push(...seen.found); continue; }
      const found: Element[] = [];
      this.bgSeen.set(scope, { pass: this.pass, found });
      // A post with no layout yet (Bluesky mounts a post page hidden and shows it a moment later) has no width to judge its boxes by: each one
      // painted with a picture is watched for its first size and looked at then (unlaid). A post that is laid out is read as before.
      const later = !!this.unlaid && !scope.getClientRects().length;
      for (const e of [scope, ...scope.querySelectorAll('*')]) {
        const held = this.heldAway(e);
        if (later || held) {
          if (!this.bgPicture(e, view, false)) continue;
          if (held) this.underHold.add(e);
          if (later) this.watchUnlaid(e);
          continue;
        }
        if (this.bgPicture(e, view)) found.push(e);
      }
      out.push(...found);
    }
    return out;
  }

  /** A box painted only with a background picture, wide enough to show something (`sized`: its width is read; else it has none yet). */
  private bgPicture(e: Element, view: Window, sized = true): boolean {
    // Sizes are read here before any label of this scan is added (readSizes), so the page is laid out once for them.
    if ((sized && (e as HTMLElement).offsetWidth < CARD_MEDIA_PX) || e.matches('img, video') || e.querySelector('img, video')) return false;
    if ((e.textContent ?? '').trim().length > 40 || e.closest('nav, header, footer')) return false;
    const bg = [view.getComputedStyle(e), view.getComputedStyle(e, '::before'), view.getComputedStyle(e, '::after')].map((st) => st.backgroundImage).join(' ');
    return /url\(/.test(bg) && (!sized || !this.layerOfMedia(e));
  }

  /**
   * A background that is the painted layer of an <img> or <video> of about its size nearby (X's photos, Bluesky's posters):
   * that media covers it through paintBox, so it is not a picture of its own (two labels for one picture).
   */
  private layerOfMedia(e: Element): boolean {
    const r = e.getBoundingClientRect();
    const area = r.width * r.height;
    let a = e.parentElement;
    for (let up = 0; a && up < 6 && a !== this.doc.body; up++, a = a.parentElement) {
      const ar = a.getBoundingClientRect();
      if (area && ar.width * ar.height > 3 * area) break;
      for (const m of a.querySelectorAll('img, video')) {
        const mr = m.getBoundingClientRect();
        const w = Math.min(r.right, mr.right) - Math.max(r.left, mr.left);
        const h = Math.min(r.bottom, mr.bottom) - Math.max(r.top, mr.top);
        if (!mr.width || !mr.height) { if (m.parentElement === e.parentElement) return true; continue; }
        if (w > 0 && h > 0 && w * h >= (mr.width * mr.height) / 2 && mr.width * mr.height >= area / 2) return true;
      }
    }
    return false;
  }

  /**
   * What is inside a picture or video cannot be read, so one that sits next to the game's name is
   * blurred on its own. Only the media is covered: the words beside it (hype, news) stay readable.
   * `own` is the media's own description and file name, when the caller has already read them.
   */
  private nearGame(el: Element, own?: string): void {
    const mode = this.pics.mediaNearGame;
    if (mode === 'off' || !this.matcher.judgesPosts) return;
    if (this.opts.embeds && this.embedMedia(el)) return;
    // A reply under a covered main post (X, see replyContext) is on a page about the game for its pictures too, as for its words.
    const c = this.opts.containers ? this.cardFor(el) : null; // (0.1.8: a comment that is no card is its unit, see cardFor)
    const page = this.pageAt(el) || (!!c && this.replyContext(c));
    // Not a page about the game: only a picture in a card whose own words are covered (its title part, say) is still covered.
    if (mode === 'page' && !page && (!c || !this.wordsCovered(c))) return;
    // A picture inside a small component's shadow root (Reddit's faceplate-img) is judged and covered at that component.
    const at = this.lightHost(el);
    // Hidden already (alone or inside a hidden post), or shown again by the user.
    if (this.skip(at) || isEmote(el) || at.closest('nav, header, footer')) return;
    // ...and so is one kept as itself inside a shadow root whose host is (0.1.10: a preview in a covered or shown player): the cover or the show
    // around the host is its own. A second cover there was a second bar under the post's blur, left on when the post was shown.
    for (let r = at.getRootNode(); r instanceof ShadowRoot; r = r.host.getRootNode()) if (this.skip(r.host)) return;
    // A post the person showed with one press stays shown: a picture that arrives in it later is not covered again.
    if (this.opts.containers) { const shown = this.shownPost(at); if (shown && this.isShown(shown)) return; }
    // ...and a picture shown in a post, opened in the site's viewer, is that same picture (0.1.10).
    if (this.shownPicture(el, at)) return;
    if (this.officialTrailer(at)) return;
    // In a post or result card that is covered, or that names the game on a page about the game, every picture goes, whatever
    // its size (Reddit's 120 px search thumbnails, Google's result images). Avatars outside cards are not touched.
    const card0 = this.pictureCard(at);
    // In a block of units (Adapter.subCards) the picture's unit is its card: a covered card beside it does not take it.
    const card = card0 && this.unitOf(card0, at);
    // A layer laid over a card from elsewhere in the page (Twitch's hover preview, see overCards) goes with the card under it.
    if (!card && this.opts.overCards) {
      const over = this.cardUnder(at);
      if (over) return this.withCardUnder(at, over);
    }
    // A picture of a part-covered container that lies outside its cover part (a Gmail row's star or avatar) is the site's own controls: it
    // neither takes the row's cover with it nor is covered itself.
    if (card && this.outsideCoverPart(card, at)) return;
    // A row kept in view in a part-covered card (keepRows) is not under its cover: its pictures go by the usual rules (an icon stays).
    // In a card longer than a post (Adapter.cardCap) a picture counts as covered for the words when a neighbour of it is.
    const longCard = !card && c && this.cappedCard(c) ? c : null;
    const covered = (!!card && this.wordsCovered(card) && !at.closest('[data-gsb-kept]')) || (!!longCard && this.coveredBeside(at, longCard));
    // A card covered by its own words covers everything in it, a reaction GIF too. In a card that only names the game, a
    // library GIF with a clean label is shown: its label decides.
    if (!covered && this.mediaVerdict(el) === 'clean') return;
    // A round picture is an avatar (a channel's or a person's), whatever its size: not covered on its own for being near the game. Blurred
    // alone it was a grey oval with an eye button clipped inside the round box (Twitch's channel results).
    if (!covered && this.roundPicture(el)) return;
    // ...and so is a picture marked as a profile picture or community icon, however big its file (a moderator list's avatars).
    if (!covered && this.avatar(el, at)) return;
    // A category's box art is official cover art (the owner's rule): never covered for being near the game.
    if (this.isBoxArt(el)) return;
    // On a page about the game a card naming it takes its result pictures, but not avatars, emoji or badge icons (read live:
    // result pictures from 72 px, avatars 40-55 px, emoji and icons under 40 px). The size first: reading the card for the name
    // costs a whole-card read, and on a big card with many icons that ran for each one on every text piece (a scan of one Google
    // card took over a second, and content arriving later waited behind it).
    const whole = (!!card && (covered || (page && this.bigMedia(el, NAMED_CARD_MEDIA_PX) && this.namedBeside(at, own)))) || (!!longCard && covered);
    if (!(whole || this.bigMedia(el) || this.isThumb(el))) return;
    // A part of the page that is not its subject (recommended videos, other games' capsules) is judged on its own words.
    const apart = !!this.opts.apart && !!at.closest(this.opts.apart);
    if (whole || (apart ? this.namedBeside(at, own) : page || (mode === 'post' && this.namedBeside(at, own)))) {
      // Beside the game's name (0.1.10): its post or comment counts as covered for the game (gamePicture). Before the cover, which may open
      // the reply context at once (hide). Not read on a page about the game, where every reply is read as on one already.
      if (card && !covered && !this.pageAt(at) && this.namedBeside(at, own)) this.gamePics.add(card);
      // Under the global choice: the same gates as above, with its mode.
      const byGlobal = (g: Pictures) => g.mediaNearGame !== 'off' && (g.mediaNearGame !== 'page' || page || covered) && (whole || apart || page || g.mediaNearGame === 'post');
      // A picture in a unit of a block of units (Google's rows and cards): the unit is covered, not the picture alone. A search engine lays
      // its own layers over a tile's picture, which left a picture's own cover out of reach (0.1.9 saved real page).
      if (card && card0 && card !== card0 && !this.pics.thumbsOnly) return void this.hide(card, this.pictureRes(byGlobal), 'near-game', at);
      this.hideMedia(at, this.pictureRes(byGlobal), 'near-game');
    }
  }

  /** A profile picture or community icon (AVATAR_SELECTOR, AVATAR_FILE). */
  private avatar(el: Element, at: Element): boolean {
    if (el.tagName === 'VIDEO') return false;
    if (AVATAR_FILE.test(el.getAttribute('src') ?? '')) return true;
    // A big picture is never an avatar by where it sits (a post's picture in a link to its author, a wrapper named for its avatar).
    if (this.bigMedia(el)) return false;
    const box = el.closest(AVATAR_SELECTOR) ?? at.closest(AVATAR_SELECTOR);
    // Only a small box: this picture and a name beside it, never a post or a wrapper whose class happens to say "avatar".
    return !!box && box.querySelectorAll('img, video, faceplate-img').length <= 1 && (box.textContent?.trim().length ?? 0) <= 80;
  }

  /** The page counts as about the game for this element: not inside a promoted post, which is judged on its own words (AD_SELECTOR). */
  private pageAt(el: Element): boolean {
    // ...also a site card that only holds an ad (YouTube's feed cell around its ad slot).
    if (!this.pageContext || el.closest(AD_SELECTOR)) return false;
    const ad = this.opts.containers && el.matches(this.opts.containers) ? el.querySelector(AD_SELECTOR) : null;
    // Only when the ad is all the card holds: no words of its own beside it.
    return !ad || (el.textContent?.trim().length ?? 0) > (ad.textContent?.trim().length ?? 0) + 3;
  }

  /** A category's or game's box art (the adapter's boxArt): official cover art, never covered as a picture. */
  private isBoxArt(el: Element): boolean {
    try {
      return !!this.opts.boxArt && el.matches(this.opts.boxArt);
    } catch {
      return false; // a selector the browser does not know
    }
  }

  /**
   * A picture drawn round: its own corners, or those of a box around it of about its size that clips it, are at least 40 % of its side
   * (an avatar: border-radius 50 % or 9000px). A video is never one.
   */
  private roundPicture(el: Element): boolean {
    const view = this.doc.defaultView;
    if (!view || el.tagName === 'VIDEO') return false;
    const r = el.getBoundingClientRect();
    const side = Math.min(r.width, r.height);
    if (!side) return false;
    for (let a: Element | null = el, up = 0; a && up < 3 && a !== this.doc.body; a = a.parentElement, up++) {
      const ar = a.getBoundingClientRect();
      if (Math.abs(ar.width - r.width) > 0.1 * r.width || Math.abs(ar.height - r.height) > 0.1 * r.height) break;
      const st = view.getComputedStyle(a);
      const v = st.borderTopLeftRadius;
      const px = v.endsWith('%') ? (parseFloat(v) / 100) * ar.width : parseFloat(v) || 0;
      if (px >= 0.4 * side && (a === el || st.overflowX !== 'visible')) return true;
    }
    return false;
  }

  /** Covers laid over a card from a layer of their own (see withCardUnder) -> that card: one spot with the card's covers, one bar (stackBars). */
  private overCard = new WeakMap<Element, Element>();

  /**
   * The card under a picture or video that lies in a layer of its own (positioned absolute or fixed, outside every card): the smallest card
   * holding the media's middle. Null for media in the page's flow.
   */
  private cardUnder(at: Element): Element | null {
    const view = this.doc.defaultView;
    const cards = this.opts.containers;
    if (!view || !cards) return null;
    let layer = false;
    for (let a: Element | null = at; a && a !== this.doc.body && !layer; a = a.parentElement) layer = ['absolute', 'fixed'].includes(view.getComputedStyle(a).position);
    if (!layer) return null;
    const r = at.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    let best: Element | null = null;
    let area = Infinity;
    for (const c of this.doc.querySelectorAll(cards)) {
      const cr = c.getBoundingClientRect();
      if (x < cr.left || x > cr.right || y < cr.top || y > cr.bottom || !(cr.width * cr.height) || cr.width * cr.height >= area) continue;
      best = c;
      area = cr.width * cr.height;
    }
    return best;
  }

  /**
   * A hover preview laid over a card is part of that card: covered when the card is covered or names the game (its own words, as
   * namedBeside reads a card), never judged alone, and its bar goes into the card's group. Over a card the person showed it stays shown.
   */
  private withCardUnder(at: Element, over: Element): void {
    if (this.isShown(this.postOf(over))) return;
    const goes = !!over.closest('[data-gsb]') || !!over.querySelector('[data-gsb]') || this.matcher.inspect(`${this.ownText(over, this.opts.containers!)} ${this.unseenText(over)}`).context;
    if (!goes) return;
    this.hideMedia(at, this.pictureRes((g) => g.mediaNearGame !== 'off'), 'near-game');
    const cover = at.closest('[data-gsb]');
    if (cover && !cover.contains(over)) { this.overCard.set(cover, over); this.scheduleStack(); }
  }

  /**
   * The card around an element, through shadow hosts. A picture that lightHost keeps as itself inside a player's shadow root (a preview a third
   * of the player's width, above its progress bar) belongs to the post around the player: 0.1.10, one press on the post's label left its cover on.
   */
  private cardAround(el: Element): Element | null {
    const cards = this.opts.containers;
    if (!cards) return null;
    for (let n: Element | null = el; n; ) {
      const c = n.closest(cards);
      if (c) return c;
      const root = n.getRootNode();
      n = root instanceof ShadowRoot ? root.host : null;
    }
    return null;
  }

  /** closest() through shadow hosts (it does not cross a shadow root): a dialog or slide around a picture in a player's shadow root. */
  private closestAcross(el: Element, sel: string): Element | null {
    for (let n: Element | null = el; n; ) {
      const c = n.closest(sel);
      if (c) return c;
      const root = n.getRootNode();
      n = root instanceof ShadowRoot ? root.host : null;
    }
    return null;
  }

  /** A media element inside a shadow root no bigger than about three times its own size is represented by that root's host. */
  /** `el.closest(sel)`, going on out of each shadow root through its host. */
  private acrossClosest(el: Element, sel: string): Element | null {
    for (let e: Element | null = el; e; e = ((e.getRootNode() as ShadowRoot).host as Element | undefined) ?? null) {
      const c = e.closest(sel);
      if (c) return c;
    }
    return null;
  }

  private lightHost(el: Element): Element {
    const host = (el.getRootNode() as ShadowRoot).host;
    if (!host) return el;
    const r = el.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    return !r.width || !r.height || h.width * h.height <= 3 * r.width * r.height ? host : el;
  }

  private isThumb(el: Element): boolean {
    try {
      // Across an open shadow root too: the rule can name the component that holds the picture.
      const host = (el.getRootNode() as ShadowRoot).host;
      return !!this.opts.thumbs && (el.matches(this.opts.thumbs) || (!!host && host.matches(this.opts.thumbs)));
    } catch {
      return false;
    }
  }

  /** Is the game named in the media's own description, its caption, the link around it, or its post? */
  private namedBeside(el: Element, own?: string): boolean {
    const names = (t: string | null | undefined) => !!t && this.matcher.inspect(t).context;
    if (names(own ?? this.mediaText(el))) return true;
    // One more check for a picture in a self-starting player's box, never instead of the ones below (a caption or link address inside it).
    const hero = this.heroOf(el);
    if (hero && names(this.heroText(hero))) return true;
    const caption = el.closest('figure')?.querySelector('figcaption');
    if (caption && names(this.textOf(caption, POST_READ_CHARS))) return true;
    const link = el.closest('a');
    if (link && names(`${this.textOf(link, 2000)} ${link.getAttribute('title') ?? ''} ${safe(link.getAttribute('href') ?? '').replace(/[/?&=#_+.-]+/g, ' ')}`)) return true;
    // A site post is read the way the post judge reads it: its own words, not the replies nested in it.
    const cards = this.opts.containers;
    const found = cards ? this.cardFor(el) : null;
    // A card longer than a post (Adapter.cardCap) is not read as the picture's post: its words belong to the paragraphs, not to every picture in it.
    // The picture's own neighbourhood is read: the lines beside it and the article's headings (review: a heading naming the game, a hero picture).
    if (found && this.cappedCard(found)) return names(this.neighbourText(el, found));
    const block = found;
    if (!cards || !block) return false;
    // In a block of units (Adapter.subCards) only the picture's own unit.
    const card = this.unitOf(block, el);
    const text = card.matches(cards) ? this.ownText(card, cards) : this.textOf(card, POST_READ_CHARS);
    if (names(`${text} ${this.unseenText(card)}`)) return true;
    if (card !== block) return false;
    // A slide of a carousel has no words of its own: the post around it (its caption) is read too.
    const post = this.postOf(card);
    if (post === card) return false;
    const cap = this.captionOf(post);
    return names(`${this.ownText(post, cards)} ${cap ? this.ownText(cap, cards) : ''} ${this.unseenText(post)}`);
  }

  /** A post's caption when it is a card of its own (the first entry of an opened post's comment list, with no comment link), if any. */
  private captionOf(post: Element): Element | null {
    const o = this.opts;
    if (!o.slides || !o.containers) return null;
    for (const c of post.querySelectorAll(o.containers)) {
      if (c.parentElement?.closest(o.containers) !== post || c.matches(o.slides)) continue;
      return o.commentsInside && c.matches(o.commentsInside) ? null : c;
    }
    return null;
  }

  /** The post that one press on a cover in `el` shows: none in a dialog or viewer, unless `el` is in a slide of a carousel post there. */
  private shownPost(el: Element): Element | null {
    const card = this.cardAround(el);
    if (!card) return null;
    const post = this.postOf(card);
    // In a dialog the slides are not cards (the rule's list entries are those of the page's main), so a slide is found by itself.
    // (Both looked up from the shadow host: a picture in a player's shadow root, see cardAround.)
    const slide = post !== card || (!!this.opts.slides && !!this.closestAcross(el, this.opts.slides));
    return this.closestAcross(el, '[role="dialog"]') && !slide ? null : post;
  }

  /** The post a card belongs to: itself, or for a slide of a post's carousel (a card of its own, see Adapter.slides) the post around it. */
  private postOf(card: Element): Element {
    const o = this.opts;
    if (!o.slides || !o.containers || !card.matches(o.slides) || (o.commentsInside && card.matches(o.commentsInside))) return card;
    return card.parentElement?.closest(o.containers) ?? card;
  }

  /** What a picture or video says about itself: description, title and file name. */
  private mediaText(el: Element): string {
    const name = (el.getAttribute('src') ?? el.getAttribute('poster') ?? '').split(/[?#]/)[0]!.split('/').pop() ?? '';
    return [el.getAttribute('alt'), el.getAttribute('title'), el.getAttribute('aria-label'), safe(name)].filter(Boolean).join(' ');
  }

  /**
   * Watch-page players covered before their channel row and title were there: until when they are looked at again, and for which
   * video (a player reused for the next video, while YouTube swaps the page, is not decided by the last page's channel row).
   */
  private trailerWait = new Map<Element, { until: number; video: string }>();
  /**
   * Which video the page shows: its path and its v parameter. Other parameters do not count: YouTube adds and removes some while
   * loading (on a first visit it reloads with one and takes it off again).
   */
  private videoKey(): string {
    const loc = this.doc.location;
    if (!loc) return '';
    return `${loc.pathname}?v=${new URLSearchParams(loc.search).get('v') ?? ''}`;
  }
  /** A player whose page now shows an official trailer comes out from under its cover for being near the game. */
  /** A trailer waiting for its title or channel row is looked at again at once when the page changes (not only in the next clean-up). The caller's pass syncs the readers. */
  recheckNow(): void {
    if (this.trailerWait.size) this.recheckTrailers();
  }

  private recheckTrailers(): boolean {
    let changed = false;
    const now = Date.now();
    const video = this.videoKey();
    // Over a copy: an undecided one goes back on the list while this runs, and must not be visited again in this pass.
    for (const [el, w] of [...this.trailerWait]) {
      this.trailerWait.delete(el);
      if (!el.isConnected || now > w.until || w.video !== video) continue;
      if (!this.officialTrailer(el)) {
        // Still undecided (no channel row or title yet): officialTrailer put it back; it keeps its first deadline.
        if (this.trailerWait.has(el)) this.trailerWait.set(el, w);
        continue;
      }
      // The cover may sit on the box that paints the picture (hideMedia), around the player itself.
      const c = this.hidden.has(el) ? el : el.closest('[data-gsb]');
      const why = c ? this.whyOf.get(c) : undefined;
      if (c && this.hidden.has(c) && (why === 'near-game' || why === 'media')) { this.uncoverEl(c); changed = true; }
    }
    return changed;
  }

  /**
   * An up-next card whose channel row shows an official channel's whole name with a verified badge in the same row. The name alone
   * is not enough (anyone can copy a name); the badge is what a copy does not have.
   */
  private officialLockup(card: Element): boolean {
    const row = card.querySelector('.ytContentMetadataViewModelMetadataRow');
    if (!row || !row.querySelector('[aria-label="Verified"]')) return false;
    return isOfficialName(row.querySelector('.ytContentMetadataViewModelMetadataText')?.textContent ?? '');
  }

  /**
   * An official source's own trailer (Settings.allowTrailers): the main player of a watch page whose channel is official, or the
   * media of a post or result whose channel or author is, when its own title or text says trailer, teaser or reveal; any media on
   * the maker's own site. The channel is matched by its address (a handle or a channel id); only an up-next card, which has none, goes
   * by the whole name with the verified badge (officialLockup). A spoiler word or a name that hides alone in that title still keeps
   * it covered; the announced leads (weak names) do not.
   */
  private officialTrailer(el: Element): boolean {
    if (!this.opts.allowTrailers) return false;
    const host = this.doc.location?.hostname ?? '';
    if (OFFICIAL_SITES.includes(host)) return true;
    // Cheap first: most sites have no official accounts, and the text is read only once the channel is official.
    if (!hasOfficialHandles(host)) return false;
    const card = this.opts.containers ? el.closest(this.opts.containers) : null;
    const own = this.opts.ownPage;
    let link: Element | null = null;
    let title: () => string = () => '';
    if (card) {
      // The first channel or author link is the card's own; a later one may be a mention in its description.
      link = card.querySelector('a[href^="/@"], a[href^="/channel/"], a[href^="/c/"], a[href^="/user/"], a[href*="youtube.com/@"], a[href*="youtube.com/channel/"], [data-testid="User-Name"] a[href]');
      // A card whose words are covered keeps its media covered too.
      title = () => (this.wordsCovered(card) ? '' : this.textOf(card, POST_READ_CHARS));
    } else if (own?.page && el.closest(own.page)) {
      // The watch page's own player: the channel row and title of this page only (YouTube keeps earlier pages, hidden).
      const page = (own.parts ? el.closest(own.parts) : null) ?? el.closest('ytd-watch-flexy');
      link = page?.querySelector(`:is(${own.owner}) a[href]`) ?? null;
      title = () => page?.querySelector('ytd-watch-metadata h1, ytd-reel-video-renderer h2')?.textContent ?? '';
      // The player is built before its channel row and title: until both are there it stays covered, and is looked at again
      // (repair) for a while.
      if (!link || !title().trim()) {
        if (!this.trailerWait.has(el)) this.trailerWait.set(el, { until: Date.now() + TRAILER_WAIT_MS, video: this.videoKey() });
        return false;
      }
    }
    // A link names the channel by its address (a handle, or a /channel/ id of the list). YouTube's up-next cards have none: their
    // channel row holds its name and a verified badge instead.
    const href = link?.getAttribute('href') ?? '';
    const official = link ? isOfficialHandle(host, handleOf(href)) || isOfficialChannelLink(host, href) : !!card && isYouTube(host) && this.officialLockup(card);
    if (!official) return false;
    const text = title();
    if (!TRAILER_WORDS.test(text)) return false;
    const f = this.matcher.inspect(text);
    // The trailer words are spoiler words of the trailers kind themselves; any other kind (a leak, the story) still covers it.
    return ![...f.spoil].some((c) => c !== 'trailers') && !f.strong.size && !f.real?.size && !f.short?.size;
  }

  /**
   * On a page about the game, a site post that is a picture or video with next to no words is hidden:
   * what is in the media cannot be read, and it is on this page for a reason.
   */
  private mediaPost(el: Element): void {
    const cards = this.opts.containers;
    if (!this.pics.hideMediaPosts || !this.pageContext || !cards || !this.matcher.judgesPosts) return;
    const post = el.closest(cards);
    if (!post || post.hasAttribute('data-gsb') || this.isShown(this.postOf(post)) || !this.pageAt(post)) return;
    if (this.officialTrailer(el)) return;
    // Another thing than the page's subject (a recommended video, a trends card): its own words decide, not the page.
    if (this.opts.apart && el.closest(this.opts.apart)) return;
    if (!this.bigMedia(el) || this.mediaVerdict(el) === 'clean' || this.isBoxArt(el)) return;
    // Counts and times are not words: "3  16  79  1.5K  0:12" under a clip says nothing.
    const words = this.ownText(post, cards).split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w) && !/^\d/.test(w));
    if (words.length >= MEDIA_ONLY_WORDS) return;
    const none = this.pictureRes((g) => g.hideMediaPosts);
    if (this.pics.thumbsOnly) this.hideMedia(el, none, 'media');
    else if (this.opts.mediaPostPictures && !this.replyPost(post)) {
      // Only the post's pictures, so its author row stays: this one, and the post's other pictures a whole-post cover took (link
      // previews, stickers), but not avatars and not the pictures of comments in it.
      const others = this.mediaIn(post).filter((m) => m !== el && this.lightHost(m).closest(cards) === post && !m.closest('[data-gsb], [data-gsb-revealed]') && (this.bigMedia(m, NAMED_CARD_MEDIA_PX) || this.isThumb(m)));
      const all = [el, ...others];
      // A banner or icon among them (a 100 x 18 strip): not a picture worth a cover of its own, and the post is covered whole, as before.
      if (all.some((m) => this.iconSized(m))) this.hide(post, none, 'media');
      else {
        for (const m of all) this.coverPicture(m, post, none);
        if (this.opts.main && this.mc?.el === post && this.holdsPictureCover(post)) this.startCover();
      }
    } else this.hide(post, none, 'media');
  }

  /**
   * One picture of a picture-only post, covered so that a click on it goes nowhere, as under a whole-post cover. A link that holds
   * only this picture (no words, no label) is covered with it: the link itself when it is laid out as the picture's box, else the
   * nearest box around it that is (an inline link around a block picture is a thin strip), else the link anyway.
   */
  private coverPicture(m: Element, post: Element, res: MatchResult): void {
    const link = m.closest('a[href]');
    const bare = (b: Element) => this.mediaIn(b).length <= 1 && !/\p{L}/u.test(b.textContent ?? '') && !b.getAttribute('aria-label');
    if (!link || link === post || !post.contains(link) || !bare(link)) { this.hideMedia(m, res, 'media'); return; }
    const r = this.sizeOf(m);
    // About the picture's height and at least its width: a wider box is fine, as it holds nothing else (bare).
    const fits = (b: Element) => { const s = this.sizeOf(b); return s.h >= 0.9 * r.h && s.h <= 1.5 * r.h && s.w >= 0.9 * r.w; };
    let box: Element = link;
    for (let b: Element | null = link; b && b !== post; b = b.parentElement) if (fits(b) && bare(b)) { box = b; break; }
    this.hide(box, res, 'media');
    this.pausedWhileCovered(box);
  }

  private skip(el: Element, bio = false): boolean {
    if (SKIP_TAGS.has(el.tagName.toUpperCase())) return true;
    if ((el as HTMLElement).isContentEditable) return true;
    if (!bio && this.inNames(el)) return true;
    if (this.opts.offParts) {
      try {
        if (el.closest(this.opts.offParts)) return true;
      } catch {
        /* a selector the browser does not know: the switch does nothing */
      }
    }
    // The site's own header (old Reddit's subreddit banner, name and tabs): its words are never read (its pictures: keepClear). Across
    // shadow roots too (Reddit's chat window draws its thread list and composer inside them).
    if (this.opts.siteChrome && this.acrossClosest(el, this.opts.siteChrome)) return true;
    // Covered along with the main post of the thread.
    if (this.opts.main && el.closest('[data-gsb-under]')) return true;
    // Already hidden, revealed by the user, or one of our own labels.
    let h = el.closest(HIDDEN);
    // A picture cover the person showed is no cover for the words in it that arrive later: they are read (and covered) on their own, while
    // the picture itself, and a media element in it, stays shown.
    // The same over a featured player still covered (Adapter.playerCards): a name arriving over it gets its own cover, so the player's one
    // press does not show it too.
    while (h && h !== el && ((h.hasAttribute('data-gsb-revealed') && this.shownPictureCovers.has(h)) || (this.coversPlayer(h) && !!el.closest('.html5-video-player'))) && !el.matches('img, video, picture, canvas, svg') && !el.closest('img, video, picture')) {
      h = h.parentElement?.closest(HIDDEN) ?? null;
    }
    if (!h) return false;
    // A row kept in view in a part-covered card (keepRows) is read: a hit there covers the whole card (hide).
    const kept = el.closest('[data-gsb-kept]');
    if (kept && h.contains(kept) && h.hasAttribute('data-gsb-keep')) return false;
    // 0.1.8: so is a comment inside a main post covered "own content only", or shown (ownMain), whatever the reply option.
    const mains = !!this.opts.commentsInside && this.ownRepliesHere();
    if (!this.flagged && !mains) return true;
    // A thread hidden or revealed "own content only": the replies under it are still read on their own.
    const threads = this.opts.threads!;
    for (; h; h = h.parentElement?.closest(HIDDEN) ?? null) {
      const main = mains && this.ownMain(h);
      if (!this.flagged && !main) return true;
      const open = h.hasAttribute('data-gsb') ? h.hasAttribute('data-gsb-own') : h.hasAttribute('data-gsb-revealed') && (main || h.matches(threads));
      if (!open || !this.replyUnder(h, el)) return true;
    }
    return false;
  }

  /** The reply option is set to "only that comment", on a site whose rule says which comments hold replies. */
  private get flagged(): boolean {
    return this.opts.hideReplies === false && !!this.opts.threads && !!this.opts.containers;
  }
  /** The outermost reply or reply area between `el` (included) and the thread `h` (excluded), or null. */
  private replyUnder(h: Element, el: Element): Element | null {
    const keep = this.keepFor(h);
    let found: Element | null = null;
    for (let p: Element | null = el; p && p !== h; p = p.parentElement) if (p.matches(keep)) found = p;
    return found;
  }

  /**
   * What stays uncovered inside a thread hidden "own content only": the threads nested in it (its
   * replies) and its reply areas. Not every card: a link card inside the comment's own text is own content.
   */
  private get keepSel(): string {
    return this.opts.replyAreas ? `${this.opts.threads}, ${this.opts.replyAreas}` : this.opts.threads!;
  }

  /**
   * What stays uncovered inside the cover `h`: for the main post of ownMain, its comments (commentsInside; never the reply areas, Instagram's
   * is every list in the page, a carousel's too), unless it is a thread hidden under the reply option (Facebook's post: as before).
   */
  private keepFor(h: Element): string {
    return this.ownMain(h) && !(this.flagged && h.matches(this.opts.threads!)) ? this.mainKeep() : this.keepSel;
  }

  private formHoldsContent(f: Element): boolean {
    if (f.querySelector('img, video, picture, canvas, svg image, iframe, object, embed')) return true;
    for (const e of f.querySelectorAll(FIELD_SELECTOR)) {
      const own = e.matches('textarea, input, select') ? (e as HTMLInputElement).value || (e.tagName === 'TEXTAREA' ? e.textContent : '') : e.textContent;
      if (own && own.trim()) return true;
      const hint = `${e.getAttribute('placeholder') ?? ''} ${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('title') ?? ''}`;
      const f2 = this.matcher.inspect(hint);
      if (f2.strong.size || f2.weak.size || f2.spoil.size || f2.game) return true;
    }
    return false;
  }

  /** The comments of the main post, and its comment form (a box with a field in it): left out of the post's own-content cover, so the form stays usable. */
  private mainKeep(): string {
    return `${this.opts.commentsInside!}, form:has(${FIELD_SELECTOR})`;
  }

  private onPath(el: Element): boolean {
    const v = el.getAttribute('data-gsb-in');
    return v !== null && v !== 'keep';
  }

  private looseText(el: Element): boolean {
    for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && n.nodeValue!.trim()) return true;
    return false;
  }

  /** A child with no box of its own (display: contents) cannot be blurred, so the comment could not be covered piece by piece. */
  private boxless(parent: Element, k: Element, path: Element[]): boolean {
    const view = this.doc.defaultView;
    if (!view) return false;
    for (let c = parent.firstElementChild; c; c = c.nextElementSibling) {
      if (c === k || path.includes(c) || c.hasAttribute('data-gsb-in') || c.classList.contains('gsb-bar')) continue;
      if (view.getComputedStyle(c).display === 'contents') return true;
    }
    return false;
  }

  /** Uncover the reply or reply area `k` inside the hidden thread `h`. False if `h` had to stay whole. */
  private open(h: Element, k: Element): boolean {
    if (this.whole.has(h)) return false;
    // A comment form is kept only when it holds nothing of the post: no picture, no text typed or quoted in a field, no placeholder naming a listed name.
    if (k.matches('form') && this.formHoldsContent(k)) {
      this.widen(h);
      return false;
    }
    const path: Element[] = [];
    for (let p = k.parentElement; p && p !== h; p = p.parentElement) path.push(p);
    if (this.looseText(h) || path.some((p) => this.looseText(p)) || (h.getAttribute('data-gsb') === 'blur' && [h, ...path].some((p) => this.boxless(p, k, path)))) {
      this.widen(h);
      return false;
    }
    const set = this.marks.get(h) ?? new Set<Element>();
    this.marks.set(h, set);
    const mode = h.getAttribute('data-gsb')!;
    for (const p of path) if (!p.hasAttribute('data-gsb-in')) (p.setAttribute('data-gsb-in', mode), set.add(p));
    k.setAttribute('data-gsb-in', 'keep');
    set.add(k);
    h.setAttribute('data-gsb-own', '');
    this.changes++;
    return true;
  }

  /** Uncover every reply and reply area the thread holds right now. With none, it stays hidden whole for now. */
  private openAll(h: Element): void {
    const keep = this.keepFor(h);
    const all = h.querySelectorAll(keep);
    for (let i = 0; i < all.length; i++) {
      if (this.replyUnder(h, all[i]!) === all[i] && !this.open(h, all[i]!)) return;
    }
  }

  /** Back to hidden whole, for good: something in it could not be covered piece by piece. */
  private widen(h: Element): void {
    this.unmark(h);
    this.whole.add(h);
  }

  private unmark(h: Element): void {
    this.marks.get(h)?.forEach((m) => m.removeAttribute('data-gsb-in'));
    this.marks.delete(h);
    h.removeAttribute('data-gsb-own');
    this.changes++;
  }

  /**
   * Result cards the store rule let through (see storePass). A search result read half parsed (its store title link the only link so far: the
   * paint look reads what is on screen early, and a page with no backlog reads each piece as it lands) passed; a link to another site that
   * lands in it later has the card judged again (review P2 of 2ac745ef: nothing judged it again, and the name stayed shown).
   */
  private storePassed = new WeakSet<Element>();
  private storeRecheck(root: Node): void {
    const cards = this.opts.containers;
    if (!cards || !this.opts.allowStores) return;
    const el = root.nodeType === 1 ? (root as Element) : root.parentElement;
    const card = el?.closest(cards);
    if (!el || !card || card === root || !this.storePassed.has(card)) return;
    if (!el.matches('a[href]') && !el.querySelector('a[href]')) return;
    this.storePassed.delete(card);
    // Read whole again whatever the joined-text cache says (as rejudge does).
    const before = this.forceJoin;
    this.forceJoin = true;
    try {
      this.scan(card);
    } finally {
      this.forceJoin = before;
    }
  }

  /**
   * A site can reuse a hidden card for something else (YouTube does in its suggested-videos column), which
   * would leave a label on a clean card. When the content of a card hidden for a blocks-alone name inside it
   * changes, the card is judged again from scratch. Hides that depend on anything outside the card are left alone.
   * (A spoiler account's card is judged again when its link changes: linkChanged.)
   */
  private rejudge(root: Node): void {
    const cards = this.opts.containers;
    // Not on a thread page whose replies follow the main post (X; Reddit's post pages). Reddit's feeds and searches are judged again as before,
    // and so is all of Facebook (its comments are named, and its post pages kept this rule before they had a main post).
    if (!cards || (!this.opts.replies && this.opts.main && (!this.opts.threads || this.threadKey() !== null))) return;
    const cover = (root.nodeType === 1 ? (root as Element) : root.parentElement)?.closest('[data-gsb]');
    if (!cover || cover === root || !this.hidden.has(cover) || cover.getAttribute('data-gsb-why') !== 'alone' || this.dialogOf.has(cover) || cover.hasAttribute('data-gsb-name')) return;
    // The cover may sit on a part of the card (a Gmail row's subject and preview): the card is judged, the part is what comes off (B-037).
    const card = cover.matches(cards) ? cover : cover.closest(cards);
    if (!card || (card !== cover && !this.opts.coverParts)) return;
    if (this.flagged && card.matches(this.opts.threads!)) return;
    // Still a blocks-alone name with the same kind of match: keep the cover as it is. A page that rewrites a counter inside the card
    // every moment would otherwise have us take the cover off and put it on again each time.
    const found = this.matcher.inspect(this.ownText(card, cards));
    const res = found.strong.size ? this.matcher.decide(found, this.pageContext, this.pageContext) : null;
    if (res && JSON.stringify(this.hideKeys.get(cover)) === JSON.stringify(keysFor('alone', res.groups))) return;
    // Judged again on this very content lately, and covered again by it: what changed since is ours (the cover, its bar, its marks) or a
    // site's answer to them (a picture swapped on hide and show). Read again, it would come off and go back on without end (the tab froze:
    // a card named only where this read does not look, as in a picture's description).
    const sig = this.cardSig(card);
    const seen = this.rejudged.get(card);
    if (seen?.includes(sig)) return;
    const now = Date.now();
    const runs = this.rejudgeRuns.get(card);
    const inWindow = !!runs && now - runs.t < runs.win;
    // Capped (REJUDGE_MAX): it stays covered for now, and is judged once more when the window ends, so a card the site reused meanwhile
    // and then left alone is not kept covered for its old content.
    if (inWindow && runs!.n >= REJUDGE_MAX) {
      if (!runs!.later) {
        runs!.later = true;
        const gen = this.rejudgeGen;
        setTimeout(() => {
          runs!.later = false;
          if (gen !== this.rejudgeGen || !card.isConnected) return;
          const c = card.matches('[data-gsb]') ? card : card.querySelector('[data-gsb]') ?? card.closest('[data-gsb]');
          if (c?.firstChild) this.rejudge(c.firstChild);
        }, runs!.t + runs!.win - now);
      }
      return;
    }
    this.unhide(cover);
    // Read again whatever the joined-text cache says: the card reads the same as before, which is why it would be skipped, and
    // its cover has just been taken off (without this, a wordless piece added to a hidden chat line left it open).
    const before = this.forceJoin;
    this.forceJoin = true;
    try {
      this.scan(card);
    } finally {
      this.forceJoin = before;
    }
    // Covered again (the card, a part of it or a block around it): its content is remembered, with the last few. Not covered: none is.
    if (card.closest('[data-gsb]') || card.querySelector('[data-gsb]')) {
      this.rejudged.set(card, [sig, ...(seen ?? [])].slice(0, REJUDGED_KEEP));
      if (inWindow) runs!.n++;
      // A new window: twice the last one when that one filled up and has just ended.
      else this.rejudgeRuns.set(card, { t: now, n: 1, win: runs && runs.n >= REJUDGE_MAX && now - runs.t < runs.win * 2 ? Math.min(runs.win * 2, REJUDGE_WINDOW_MAX_MS) : REJUDGE_WINDOW_MS, later: false });
    } else {
      this.rejudged.delete(card);
      this.rejudgeRuns.delete(card);
    }
  }

  /** Cards judged again (rejudge) and covered again: their content then (cardSig), the latest first. */
  private rejudged = new WeakMap<Element, string[]>();
  /** Cards judged again and covered again: when the first of these in the current window was, and how many there were (REJUDGE_MAX). */
  private rejudgeRuns = new WeakMap<Element, { t: number; n: number; win: number; later: boolean }>();
  /** Counts restarts: a rejudge waiting for its window (REJUDGE_MAX) from before one does nothing. */
  private rejudgeGen = 0;

  /**
   * A card's content as the page made it: its words, and the description, title, label, addresses and background picture of each part, and
   * the text of its embeds. Nothing of ours counts: our bars and labels are left out, and a cover only adds attributes not read here.
   */
  private cardSig(card: Element): string {
    const out: string[] = [];
    const ours = (e: Element) => e.localName === 'style' || [...e.classList].some((c) => c.startsWith('gsb-'));
    const walk = this.doc.createTreeWalker(card, 5 /* elements and text */, { acceptNode: (n) => (n.nodeType === 1 && ours(n as Element) ? 2 : 1) });
    for (let n: Node | null = walk.currentNode; n; n = walk.nextNode()) {
      if (n.nodeType === 3) { out.push(n.nodeValue ?? ''); continue; }
      const e = n as Element;
      for (const a of ['alt', 'title', 'aria-label', 'src', 'poster', 'href']) { const v = e.getAttribute(a); if (v) out.push(`\u0001${a}=${v}`); }
      // The page's background pictures, from its style attribute: the other inline styles may be ours (a filter put back, a position).
      const bg = e.getAttribute('style')?.match(/background[^;]*/gi);
      if (bg) out.push(`\u0001bg=${bg.join(';')}`);
    }
    for (const emb of embedsIn(card)) out.push(`\u0001embed=${embedText(emb)}`);
    return out.join('\u0002');
  }

  /** New content inside a hidden thread: if it is, or brings, a reply, uncover that reply so it is judged alone. */
  private adopt(root: Element): void {
    const h = root.parentElement?.closest('[data-gsb]');
    // ...or a comment landing inside the main post of ownMain (0.1.8).
    if (!h || !this.hidden.has(h) || !((this.flagged && h.matches(this.opts.threads!)) || this.ownMain(h))) return;
    const k = this.replyUnder(h, root);
    if (k) this.open(h, k);
    else if (root.firstElementChild) this.openAll(h);
  }

  /** The site rule's unit around `el`: a whole panel if it is in one, else its card. */
  private cardFor(el: Element): Element | null {
    const panel = this.opts.panels ? el.closest(this.opts.panels) : null;
    // A panel that holds results (Adapter.panelSplit: two or more cards with a linked title) is no panel: each result is its own card.
    const split = !!panel && this.isSplitPanel(panel);
    const inCard = this.opts.containers ? el.closest(this.opts.containers) : null;
    // ...but words in its own part (its header, its description) belong to the panel: it is covered whole, its results too, under one label
    // (0.1.11: a name in the header covered only the header, and the panel's picture and description stayed in view; keeping its results in
    // view left two leaks, so none is kept).
    const card = (!split && panel) || (split && !(inCard && panel!.contains(inCard)) ? panel : null) || inCard || null;
    // 0.1.8: a comment inside the main post of ownMain that is no card of its own (a dialog's list entry, two comments on Instagram's live page)
    // is its own unit, the one kept out of the post's cover (keepFor), so it is judged as a reply of the post, not as the post.
    if (card && card !== el && this.ownMain(card) && this.keepFor(card) === this.mainKeep()) {
      const c = this.replyUnder(card, el);
      if (c) return c;
    }
    return card;
  }

  /** A split panel's own words: every piece of text in it outside its result cards. */
  private panelText(panel: Element, cards: string): string {
    let out = '';
    const walker = this.doc.createTreeWalker(panel, 4 /* SHOW_TEXT */);
    for (let n = walker.nextNode(), seen = 0; n && seen < 400 && out.length < 2000; n = walker.nextNode(), seen++) {
      const p = n.parentElement;
      const c = p?.closest(cards);
      if (p && !(c && panel.contains(c)) && !p.classList.contains('gsb-bar') && !this.isOff(p)) out += ` ${n.nodeValue ?? ''}`;
    }
    return out;
  }

  private splitPanel(el: Element): boolean {
    return !!this.opts.panels && el.matches(this.opts.panels) && this.isSplitPanel(el);
  }

  /**
   * The card around a picture, for the picture paths: the site's card, but not one longer than a post that the site names only by a bare tag
   * (Adapter.cardCap: a long Twitch or Kick article is an info page, not a post). Such a card is read by the general rules for its words, and its
   * pictures go by their own name, label and size, not as "the card with covered words" (0.1.11 audit item 5).
   */
  private pictureCard(el: Element): Element | null {
    const card = this.opts.containers ? el.closest(this.opts.containers) : null;
    return card && this.cappedCard(card) ? null : card;
  }

  /** The elements a picture in a card longer than a post sits beside: up to six before and six after it at each level up to the card, and the wrappers. */
  private neighbours(el: Element, card: Element): { near: Element[]; wrappers: Element[] } {
    const near: Element[] = [];
    const wrappers: Element[] = [];
    let depth = 0;
    for (let n: Element | null = el; n && n !== card && depth < 8; n = n.parentElement, depth++) {
      if (n !== el) wrappers.push(n);
      let before = n.previousElementSibling;
      let after = n.nextElementSibling;
      for (let i = 0; i < 6; i++, before = before?.previousElementSibling ?? null, after = after?.nextElementSibling ?? null) {
        if (before) near.push(before);
        if (after) near.push(after);
      }
    }
    return { near, wrappers };
  }

  /** What a picture in a card longer than a post sits beside, as words: its neighbours, the labels of its wrappers, and every heading of the card. */
  private neighbourText(el: Element, card: Element): string {
    const { near, wrappers } = this.neighbours(el, card);
    let out = '';
    for (const e of near) out += ` ${this.textOf(e, 1000)}`;
    for (const w of wrappers) out += ` ${w.getAttribute('aria-label') ?? ''}`;
    for (const h of [...card.querySelectorAll(HEADING_SELECTOR)].slice(0, 30)) out += ` ${this.textOf(h, 400)}`;
    return `${out} ${this.unseenText(el, true)}`;
  }

  /** Is a neighbour of a picture in a card longer than a post covered for its words (a covered paragraph beside it)? */
  private coveredBeside(el: Element, card: Element): boolean {
    for (const e of this.neighbours(el, card).near) {
      for (const c of [e, ...e.querySelectorAll('[data-gsb]')]) {
        const why = c.getAttribute('data-gsb-why');
        if (c.hasAttribute('data-gsb') && why && why !== 'near-game' && why !== 'media' && !c.hasAttribute('data-gsb-name')) return true;
      }
    }
    return false;
  }

  private capMemo = new WeakMap<Element, { pass: number; capped: boolean }>();
  private cappedCard(card: Element): boolean {
    const cap = this.opts.cardCap;
    if (!cap || !card.matches(cap)) return false;
    const seen = this.capMemo.get(card);
    if (seen && seen.pass === this.pass) return seen.capped;
    const capped = (card.textContent?.length ?? 0) > MAX_POST_CHARS;
    this.capMemo.set(card, { pass: this.pass, capped });
    return capped;
  }

  /** A panel that holds results (Adapter.panelSplit: two or more cards with a linked title): each result is its own card. */
  private isSplitPanel(panel: Element): boolean {
    return !!this.opts.panelSplit && !!this.opts.containers && panel.matches(this.opts.panelSplit)
      && [...panel.querySelectorAll(this.opts.splitCards ?? this.opts.subCards ?? this.opts.containers)].filter((r) => r.querySelector(RESULT_TITLE)).length >= 2;
  }

  private containerFor(el: Element): Element {
    const card = this.cardFor(el);
    // A card the site names only by a generic tag (a Twitch <article>) but as long as an article is not one post: the general rules below.
    if (card && !(this.opts.cardCap && card.matches(this.opts.cardCap) && (card.textContent?.length ?? 0) > MAX_POST_CHARS)) return this.unitOf(card, el);
    // A page's controls (a menu, a tab bar, a toolbar, a button, a label): only the piece that holds the words, never the bar around it.
    // An article inside a nav (a story list) is a post, not a control.
    const ctl = el.closest(CONTROL_SELECTOR);
    const art = ctl && el.closest('article, [role="article"]');
    if (ctl && !(art && ctl.contains(art))) {
      // The control's own entry first (a tab's list item, not the tiny link label inside it), then a link or heading.
      const inCtl = (p: Element | null) => (p && (p === ctl || ctl.contains(p)) ? p : null);
      return inCtl(el.closest(CONTROL_ENTRY)) ?? inCtl(el.closest(CONTROL_PIECE)) ?? el;
    }
    const post = el.closest(POST_SELECTOR);
    // A short article or list item wrapping several posts (units: siblings of one kind, each with words and a link or button of its own):
    // the post around the match, not the wrapper (0.1.8 audit). Its heading still counts for it (repliesToMention).
    if (post && (post.textContent?.length ?? 0) <= MAX_POST_CHARS) return this.unitBelow(post, el) ?? post;
    const c = el.closest(BLOCK_SELECTOR);
    if (c && c !== this.doc.body && c !== this.doc.documentElement && (!c.matches(BIG_BLOCK_SELECTOR) || (c.textContent?.length ?? 0) <= MAX_POST_CHARS)) return c;
    // Inside something long, cover only the small part around the match, never the whole article or list.
    const box = el.closest(SMALL_BOX_SELECTOR);
    // Length says nothing about pictures or page furniture: a short wrapper holding those may be the whole app.
    // ...and one holding a text field, a choice or tabs (a reply box, a form, a tab bar) is covered with those kept usable (keepRows).
    if (box && (box.textContent?.length ?? 0) <= MAX_POST_CHARS && (!c || c.contains(box)) && !box.matches('[role="main"]') && !box.querySelector('img, video, nav, header, footer, main')) return box;
    return el;
  }

  /**
   * In a card that is a block of several units of one kind (Adapter.subCards: Google's "People also ask" rows, a carousel's post cards, topic
   * rows), the unit around `el`: the highest block below the card that has a sibling of the same kind (UNIT_TAGS, the same non-empty class
   * list, both with some words). None in an ordinary card, which stays one unit.
   */
  private unitIn(card: Element, el: Element): Element | null {
    if (!this.opts.subCards || !card.matches(this.opts.subCards)) return null;
    return this.unitBelow(card, el, true);
  }

  /**
   * The unit around `el` by the rules before units, controls and field boxes were told apart (0.1.8): the card, a short post, a block, a
   * small box. The judges read it for the game's name (repliesToMention), so a smaller cover never splits a name from the game beside it.
   */
  private wideUnit(el: Element): Element {
    const card = this.cardFor(el);
    if (card && !(this.opts.cardCap && card.matches(this.opts.cardCap) && (card.textContent?.length ?? 0) > MAX_POST_CHARS)) return card;
    const post = el.closest(POST_SELECTOR);
    if (post && (post.textContent?.length ?? 0) <= MAX_POST_CHARS) return post;
    const c = el.closest(BLOCK_SELECTOR);
    if (c && c !== this.doc.body && c !== this.doc.documentElement && (!c.matches(BIG_BLOCK_SELECTOR) || (c.textContent?.length ?? 0) <= MAX_POST_CHARS)) return c;
    const box = el.closest(SMALL_BOX_SELECTOR);
    if (box && (box.textContent?.length ?? 0) <= MAX_POST_CHARS && (!c || c.contains(box)) && !box.querySelector('img, video, nav, header, footer, main')) return box;
    return el;
  }

  /** The highest unit (isUnit) between `el` and `wrapper`, if any. */
  private unitBelow(wrapper: Element, el: Element, strict = false): Element | null {
    let unit: Element | null = null;
    for (let a: Element | null = el; a && a !== wrapper; a = a.parentElement) if (this.isUnit(a, strict)) unit = a;
    return unit;
  }

  /**
   * 0.1.14 (audit 8): does a block of units tie `unit` to the game? Its words outside its units (its heading, picture descriptions there)
   * name the game, or another unit in it names the game beside a listed name ("Who is <name> in GAME?" above "Does <name> die?"). A
   * neighbour that names the game with no listed name ("When does GAME come out?") does not: each unit is judged on its own words.
   */
  private blockTies(block: Element, unit: Element): boolean {
    const inUnit = (el: Element) => !!this.unitBelow(block, el, true);
    if (this.matcher.inspect(`${this.outsideUnits(block)} ${this.unseenText(block, false, inUnit)}`).context) return true;
    const units: Element[] = [];
    const all = block.getElementsByTagName('*');
    for (let i = 0; i < all.length && i < 2000; i++) {
      const u = all[i]!;
      if (!units.some((x) => x.contains(u)) && this.isUnit(u, true)) units.push(u);
    }
    for (const u of units) {
      if (u === unit || u.contains(unit) || unit.contains(u)) continue;
      const f = this.matcher.inspect(`${this.textOf(u, POST_READ_CHARS)} ${this.unseenText(u)}`);
      if (f.context && (f.strong.size || f.weak.size)) return true;
    }
    return false;
  }

  /** The words of `wrapper` outside its units (its heading, its own lines). */
  private outsideUnits(wrapper: Element): string {
    let out = '';
    const walker = this.doc.createTreeWalker(wrapper, 4 /* SHOW_TEXT */);
    for (let n = walker.nextNode(), seen = 0; n && seen < 400 && out.length < POST_READ_CHARS; n = walker.nextNode(), seen++) {
      const p = n.parentElement;
      if (p && !p.classList.contains('gsb-bar') && !this.isOff(p) && !this.unitBelow(wrapper, p, true)) out += ` ${n.nodeValue ?? ''}`;
    }
    return out;
  }

  /** `strict`: a block of a search engine's results (subCards), whose results repeat links (sitelinks): a unit needs a picture or an expand control. */
  private isUnit(a: Element, strict = false): boolean {
    const cls = a.getAttribute('class')?.trim();
    const up: Element | null = a.parentElement;
    if (!cls || !up || !UNIT_TAGS.has(a.tagName) || !this.unitLike(a, strict)) return false;
    for (const sib of Array.from(up.children) as Element[]) {
      if (sib !== a && sib.tagName === a.tagName && sib.getAttribute('class')?.trim() === cls && this.unitLike(sib, strict)) return true;
    }
    return false;
  }

  /** Some words and a control of its own (a link, a picture, an expand button): a question row, a post card, a topic row, never a line of text. */
  private unitLike(a: Element, strict = false): boolean {
    if ((a.textContent?.trim().length ?? 0) < UNIT_MIN_CHARS) return false;
    if (!strict) return a.matches(UNIT_CONTROL) || !!a.querySelector(UNIT_CONTROL);
    // In a search engine's block: an expand control (a question or topic row), or a picture with a link out of the engine (a post card, a
    // video row). An image pack's tiles link back to the engine and are no units (0.1.9 saved real page: one cover per tile under an overlay).
    if (a.matches('[aria-expanded]') || a.querySelector('[aria-expanded]')) return true;
    if (!a.querySelector('img')) return false;
    const engine = searchEngine(this.doc.location?.hostname ?? '');
    return [...a.querySelectorAll('a[href]')].some((l) => {
      try {
        const h = unwrap(new URL((l as HTMLAnchorElement).href, 'https://h.invalid/')).hostname;
        return h !== 'h.invalid' && (!engine || searchEngine(h) !== engine) && !isEngineTool(new URL(`https://${h}/`));
      } catch {
        return false;
      }
    });
  }

  /** Does this block card hold units of one kind (see unitIn)? Read again only when the number of elements in it changes. */
  private hasUnits(card: Element): boolean {
    if (!this.opts.subCards || !card.matches(this.opts.subCards)) return false;
    const all = card.getElementsByTagName('*');
    const n = all.length * 100003 + (card.textContent?.length ?? 0);
    const seen = this.unitsSeen.get(card);
    if (seen && seen.n === n) return seen.has;
    let has = false;
    for (let i = 0; i < all.length && i < 2000 && !has; i++) has = this.isUnit(all[i]!, true);
    this.unitsSeen.set(card, { n, has });
    return has;
  }

  private unitsSeen = new WeakMap<Element, { n: number; has: boolean }>();

  /**
   * The unit to read and cover in a site card (see unitIn): its unit in a block of units, else the card (a match outside every unit, in the
   * block's heading or its own lines, covers the block).
   */
  private unitOf(card: Element, el: Element): Element {
    return this.unitIn(card, el) ?? card;
  }

  private pageLevel(el: Element): boolean {
    return el === this.doc.body || el === this.doc.documentElement || el.matches('main');
  }

  private styleRoot(r: ShadowRoot): void {
    let st = ROOT_STYLES.get(r);
    // Gone when the page built the root's content again (innerHTML): put back, or no cover in there draws anything.
    if (!st || st.parentNode !== r) {
      st = this.doc.createElement('style');
      st.setAttribute('data-gsb-style', '');
      r.append(st);
      ROOT_STYLES.set(r, st);
    }
    // Written only when it changes (a new blur strength): each write is a page change the watcher would read again.
    const css = cssFor(this.opts.blur, this.opts.playerLayers);
    if (st.textContent !== css) st.textContent = css;
  }

  /** Covers that came from one dialog (see dialogParts): one click or hold shows them all, and one bar is shown for them. */
  private dialogSets = new Set<Set<Element>>();
  private dialogOf = new WeakMap<Element, Set<Element>>();
  /** Each covered dialog with its parts and the verdict that covered it: content that lands later, outside every part, is covered by it. */
  private dialogSrc = new Map<Element, { set: Set<Element>; res: MatchResult; why: Why }>();

  private isDialogEl(el: Element): boolean {
    return el.matches('[role="dialog"], [role="alertdialog"], dialog');
  }

  /** A node whose content cannot be covered piece by piece: a shadow host (its shadow words) or a child with no box of its own. */
  private opaque(node: Element, kids: Element[]): boolean {
    if (node.shadowRoot) return true;
    const view = this.doc.defaultView;
    return !!view && kids.some((c) => view.getComputedStyle(c).display === 'contents');
  }

  /**
   * What to cover instead of a dialog (role=dialog, alertdialog or a dialog element): its content, so each label sits inside it.
   * A single wrapper is stepped through, down to the first level that branches, has words of its own, or holds a picture, a
   * drawing or the like: that level's children, or that level whole when it has words of its own. Null for anything else, a dialog
   * with words of its own or nothing in it, and a dialog nested deeper than the cap is covered at the level reached.
   * Known limit: in every reply mode (also "only that comment") a dialog is covered by its parts, comments inside them included,
   * so showing the post shows the comments in the same parts with it; they are not judged one by one there.
   * The same whole-dialog fallback (its label before the dialog, outside it) also happens when the dialog's own direct children
   * include a display:contents box or the dialog is a shadow host, not only with words straight in the dialog. Those words are not
   * wrapped: the page owns its text nodes.
   */
  private dialogParts(el: Element): Element[] | null {
    if (!this.isDialogEl(el)) return null;
    let node: Element = el;
    for (let i = 0; i < 12; i++) {
      if (this.looseText(node)) return node === el ? null : [node];
      const kids = [...node.children].filter((c) => !c.classList.contains('gsb-bar') && !DIALOG_SKIP.has(c.tagName.toUpperCase()));
      if (kids.length === 0 || this.opaque(node, kids)) return node === el ? null : [node];
      if (kids.length > 1 || kids[0]!.getAttribute('role') === 'article' || DIALOG_LEAF.has(kids[0]!.tagName.toUpperCase())) return kids;
      node = kids[0]!;
    }
    return node === el ? null : [node];
  }

  /**
   * Content that lands in a covered dialog after it was covered, outside every part (a panel swapped in, a composer, "more
   * comments"): the dialog is covered again, which takes it in as a part. Not once the user showed every part.
   */
  private coverLateInDialog(node: Element): void {
    if (!this.dialogSrc.size || node.closest('.gsb-bar')) return;
    for (const [d, src] of this.dialogSrc) {
      if (!d.contains(node) || node === d || !this.covered(d)) continue;
      if ([...src.set].some((p) => p.isConnected && (p.contains(node) || node.contains(p)))) continue;
      this.hide(d, src.res, src.why);
    }
  }

  /**
   * A table cell narrower than the label its cover would carry (a navbox's vertical column of links, 19 px wide) is not a unit worth a bar:
   * the first ancestor that is wide enough, the row and at most the table itself, is covered as one block with one bar (one press shows it all).
   * Never past the table. Only table cells are looked at (a width read), so the common path stays free of layout reads.
   */
  private wideEnough(el: Element, label: string): Element {
    if (el.tagName !== 'TD' && el.tagName !== 'TH') return el;
    // Inside something already covered or shown: nothing to decide (and no layout read for it).
    if (el.parentElement?.closest('[data-gsb], [data-gsb-revealed]')) return el;
    const need = this.labelWidth(label, this.opts.hideMode === 'collapse');
    const w = el.getBoundingClientRect().width;
    if (w === 0 || w >= need) return el;
    for (let n = el.parentElement; n; n = n.parentElement) {
      if (n.tagName === 'TABLE' || n.getBoundingClientRect().width >= need) {
        // Not a whole page layout (a layout table whose row is the page's content, or a long one): then the cell keeps its own cover and its eye.
        if ((n.textContent?.length ?? 0) > MAX_POST_CHARS || n.querySelector('main, nav, header, footer, [role="main"]')) return el;
        return n;
      }
    }
    return el;
  }

  /**
   * The part of a container the adapter says is the cover (an inbox row's subject and preview), when it has one; else the element itself.
   * Not when the match sits outside that part (a name in the sender): the part would leave it showing, so the whole container is covered.
   */
  private partOf(el: Element, at?: Element): Element {
    const parts = this.opts.coverParts;
    if (!parts) return el;
    for (const [container, sel] of Object.entries(parts)) {
      if (!el.matches(container)) continue;
      const part = this.ownPart(el, container, sel);
      if (!part) return el;
      if (at && !part.contains(at) && !at.contains(part)) {
        // A match found in text nobody sees (Gmail's screen-reader summary of a row repeats its sender, subject and preview) says nothing about
        // where the words are: what counts is whether a rendered copy outside the part matches (a sender), else the part is the cover.
        if (!this.holdsUnrendered(at, el) || this.renderedMatchOutside(el, part)) return el;
      }
      return part;
    }
    return el;
  }

  /** Is `el` inside `card` but outside the part the adapter says is the card's cover (see partOf)? */
  private outsideCoverPart(card: Element, el: Element): boolean {
    for (const [container, sel] of Object.entries(this.opts.coverParts ?? {})) {
      if (!card.matches(container)) continue;
      const part = this.ownPart(card, container, sel);
      return !!part && !part.contains(el) && !el.contains(part);
    }
    return false;
  }

  /**
   * The cover part `sel` of `el` (a `container`) that is its own, never the part of a reply nested in it (new Reddit: a comment with no words of
   * its own, or one whose words sit deep in its tree, would else take a reply's). Null when it has none.
   */
  private ownPart(el: Element, container: string, sel: string): Element | null {
    const first = el.querySelector(sel);
    if (!first || first.parentElement?.closest(container) === el) return first;
    for (const p of el.querySelectorAll(sel)) if (p.parentElement?.closest(container) === el) return p;
    return null;
  }

  /** The cover part of a comment of the site's ownThreads (see coverParts), or null. */
  private coverPartOf(c: Element): Element | null {
    for (const [container, sel] of Object.entries(this.opts.coverParts ?? {})) if (c.matches(container)) return this.ownPart(c, container, sel);
    return null;
  }

  /** Is `n` (or an ancestor up to `root`) not drawn (display: none)? */
  private unrendered(n: Element, root: Element): boolean {
    const win = this.doc.defaultView;
    for (let e: Element | null = n; e && e !== root.parentElement; e = e.parentElement) if (win?.getComputedStyle(e).display === 'none') return true;
    return false;
  }

  /** Is `at` itself not drawn, or does it hold text that is not drawn? */
  private holdsUnrendered(at: Element, root: Element): boolean {
    if (this.unrendered(at, root)) return true;
    const w = this.doc.createTreeWalker(at, 4);
    for (let t = w.nextNode(); t; t = w.nextNode()) if (t.nodeValue?.trim() && t.parentElement && this.unrendered(t.parentElement, at)) return true;
    return false;
  }

  /** Does drawn text of `root`, outside `part`, hold a match that would cover on its own? */
  private renderedMatchOutside(root: Element, part: Element): boolean {
    const w = this.doc.createTreeWalker(root, 4);
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      const p = t.parentElement;
      const text = t.nodeValue;
      if (!p || !text || text.trim().length < 3 || part.contains(p) || this.unrendered(p, root)) continue;
      if (this.matcher.decide(this.matcher.inspect(text), this.pageContext, this.pageContext)) return true;
    }
    return false;
  }

  /**
   * An official store or the publisher's own site (Settings.allowStores): a page of those hosts, a search result or card whose own link goes
   * to one, or a post of the publisher's own account is shown though it names the game. Only the announced leads (weak names, the game's name,
   * pictures beside it): a name that hides alone, a story spoiler word, chat and spoiler accounts keep their cover, as with the trailer allow.
   * A search result is the store's own blurb: on a results page, in a result box of the engine whose links all go to official hosts, it is
   * shown even with a name that hides alone. A story spoiler word still covers it (the snippet can be a review sentence of the store page).
   */
  private storePass(el: Element, why: Why, at?: Element): boolean {
    if (!this.opts.allowStores || !(STORE_WHY.has(why) || why === 'alone')) return false;
    const loc = this.doc.location;
    if (!loc) return false;
    const block = this.opts.containers ? el.closest(this.opts.containers) : null;
    // In a block of units (Adapter.subCards: Google's video rows) the unit is the result, not the block.
    const box = block && this.unitOf(block, el);
    const card = box ?? el;
    let link: 'search' | 'card' | null = null;
    if (!(isStorePage(loc.hostname, loc.pathname) || this.byPublisher(card, loc.hostname))) {
      link = this.linksToStore(card, loc.hostname, !!box && isResultsPage(loc.hostname, loc.pathname, loc.search));
      if (!link) return false;
    }
    const search = link === 'search';
    // A name that hides alone passes only in a search result, whatever the words read below (a picture's file name is not among them).
    if (!search && !STORE_WHY.has(why)) return false;
    const userCard = link === 'card';
    // A card written by people (a Reddit link post, an X link card): only the card's own store-provided picture passes, never the words around
    // it (the post text, the title, any name in the preview): a troll can point any post at a store page.
    if (userCard && !this.inCardPreview(at ?? el, why)) return false;
    // A story spoiler word anywhere in it keeps it covered, whatever the reason given (read from its words); so does a name that hides alone,
    // except in a search result.
    for (const t of [this.textOf(card, POST_READ_CHARS), this.unseenText(card, true), at ? at.textContent ?? '' : '']) {
      const found = this.matcher.inspect(t);
      if (found.spoil.size || (!search && found.strong.size)) return false;
    }
    // A search result: every link in it goes to an official host, so a block that holds other results is not one blurb.
    return !search || this.onlyStoreLinks(card);
  }

  /**
   * Does every link of this search result go to an official host (its title, URL line and sitelinks)? Only the engine's translation and cached
   * copy are left out: a related search or a redirect the engine's address does not name counts against it.
   */
  /**
   * The engine's "results from this site" link for an official host: its search page, exactly one site: for an official host, and no word
   * the page's own query does not have (a search for other words, or for another site too, is another result).
   */
  private sameSiteSearch(u: URL, engine: 'google' | 'bing' | 'duckduckgo'): boolean {
    if (engine === 'duckduckgo' ? !/^\/(?:html\/?)?$/.test(u.pathname) : u.pathname !== '/search') return false;
    if (u.searchParams.getAll('q').length !== 1) return false;
    const words = (q: string | null) => (q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const sites = words(u.searchParams.get('q')).filter((w) => /^site:/.test(w));
    if (sites.length !== 1) return false;
    const host = sites[0]!.slice(5).replace(/^https?:\/\//, '').split('/')[0]!;
    if (!isOfficialStoreHost(host)) return false;
    const page = new Set(words(new URLSearchParams(this.doc.location?.search ?? '').get('q')));
    return words(u.searchParams.get('q')).every((w) => w === sites[0] || page.has(w));
  }

  private onlyStoreLinks(card: Element): boolean {
    const engine = searchEngine(this.doc.location?.hostname ?? '');
    for (const a of card.querySelectorAll('a[href]')) {
      if (a.getAttribute('href')!.startsWith('#')) continue;
      let u: URL;
      try { u = unwrap(new URL((a as HTMLAnchorElement).href, 'https://h.invalid/')); } catch { return false; }
      if ((u.protocol !== 'https:' && u.protocol !== 'http:') || isEngineTool(u)) continue;
      // The engine's own "more results from this site" search (0.1.7 report: Bing, DuckDuckGo): a search for an official host, not another
      // result. Any other engine link (a redirect it cannot read, a search for other words, an image or news result) counts against the box.
      if (engine && searchEngine(u.hostname) === engine) {
        if (this.sameSiteSearch(u, engine)) continue;
        return false;
      }
      if (!isSearchStoreLink(u.href)) return false;
    }
    return true;
  }

  /**
   * Does the card's own link go to a store page of an official host? Only where a card IS a link: a search result (a result box of a results
   * page, `results`; its first link that leaves the search engine; never a side panel), a link post's content-href (Reddit), an X post's link
   * card. Not a comment, a message or any other text of people that happens to hold a link.
   */
  private linksToStore(card: Element, host: string, results: boolean): 'search' | 'card' | null {
    let scope: Element | null = null;
    let isX = false;
    if (card.localName === 'shreddit-post') {
      const direct = card.getAttribute('content-href');
      return direct && isStoreLink(direct) ? 'card' : null;
    }
    if (/(?:^|\.)x\.com$|(?:^|\.)twitter\.com$/.test(host)) { scope = card.querySelector('[data-testid="card.wrapper"]'); isX = true; }
    else if (results && !(this.opts.panels && card.closest(this.opts.panels))) scope = card;
    if (!scope) return null;
    for (const a of scope.querySelectorAll('a[href]')) {
      let u: URL;
      try { u = unwrap(new URL((a as HTMLAnchorElement).href, 'https://h.invalid/')); } catch { continue; }
      if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.hostname === host || u.hostname === 'h.invalid') continue;
      if (isX) return isStoreLink(u.href) ? 'card' : null;
      return isSearchStoreLink(u.href) ? 'search' : null;
    }
    return null;
  }

  /** Is this picture the store-provided preview of a link card (X: inside the card wrapper; Reddit: a picture of the link post, not its text)? */
  private inCardPreview(t: Element, why: Why): boolean {
    if (why !== 'media' && why !== 'near-game') return false;
    if (t.matches('shreddit-post') || t.querySelector('[slot="text-body"], [slot="title"]')) return false; // the whole post is not the preview
    if (!(t.matches('img, video, picture, canvas, svg') || t.querySelector('img, video, picture'))) return false;
    return !!t.closest('[data-testid="card.wrapper"]') || (!!t.closest('shreddit-post') && !t.closest('[slot="text-body"], [slot="title"]'));
  }

  /** Is this post by the publisher's own account (the author link of its header)? */
  private byPublisher(card: Element, host: string): boolean {
    if (!hasPublisherAccounts(host)) return false;
    // YouTube: the video's own channel row (never a link in its description), by handle or channel id.
    if (isYouTube(host)) {
      const ch = card.querySelector('ytd-channel-name a[href], #channel-name a[href], #channel-info a[href], a#avatar-link[href], ytd-video-owner-renderer a[href]');
      // Its own row: not one of a reply nested in it.
      if (ch && this.opts.containers && ch.closest(this.opts.containers) !== card) return false;
      return !!ch && isPublisherChannel(ch.getAttribute('href') ?? '');
    }
    const a = card.querySelector('[data-testid="User-Name"] a[href], header a[href], h2 a[href], h3 a[href]');
    return !!a && isPublisherHandle(host, handleOf(a.getAttribute('href') ?? ''));
  }

  /** Set by hide() when it left the element alone because the site's rule does not cover it (strongOnly): the caller did not cover anything (B-038). */
  private declined = false;

  /** `at` is where the match itself sits, when the hide comes from a match and not from judging the post. */
  /** A fast chat's row and the start of the text it held when covered or shown (see chatRowReused). */
  private chatRowText = new WeakMap<Element, { text: string; start: string; shown?: ShownRowKey }>();

  /** Any listed name, or the game, in a text (a shown chat line's added words: chatRowReused). */
  private namesAny(text: string): boolean {
    const f = this.matcher.inspect(text);
    return f.strong.size > 0 || f.weak.size > 0 || f.context;
  }

  /** Notes what a chat row holds when it is covered, or (`shown`) shown. */
  private noteChatRow(el: Element, shown = false): void {
    const row = this.opts.chatLines ? el.closest(this.opts.chatLines) : null;
    if (!row) return;
    // A later cover of another part of a row still shown keeps what its shown message was.
    const kept = !shown && (row.hasAttribute('data-gsb-revealed') || row.querySelector('[data-gsb-revealed]')) ? this.chatRowText.get(row)?.shown : undefined;
    const key = shown ? this.chatRowShownKey(row) : kept;
    // The names a shown line holds, read once now: each change to it then needs one read, not two (sameShownLine).
    if (shown && key?.whole) key.names = this.namesIn(key.text);
    this.chatRowText.set(row, { text: this.chatRowKey(row), start: this.textOf(row, CHAT_ROW_KEY).trim(), shown: key });
  }

  /**
   * The words of a chat row (their start) between its marks: not its time, reactions or "edited" (CHAT_ROW_NOISE), nor ours. `sep` ''
   * joins its pieces as the joined reader does (checkJoined), so a name split over tags ('Zorb<b>lax</b>') is one word.
   */
  private chatRowWords(roots: Element[], cap: number, skipAlso?: string, sep = ' '): string {
    const parts: string[] = [];
    let n = 0;
    const skip = (e: Element) => e.localName === 'style' || e.localName === 'script' || e.matches(CHAT_ROW_NOISE) || (!!skipAlso && e.matches(skipAlso)) || [...e.classList].some((c) => c.startsWith('gsb-'));
    for (const root of roots) {
      const walk = this.doc.createTreeWalker(root, 5 /* elements and text */, { acceptNode: (x) => (x.nodeType === 1 && skip(x as Element) ? 2 : 1) });
      for (let x = walk.nextNode(); x && n < cap; x = walk.nextNode()) {
        if (x.nodeType !== 3) continue;
        parts.push(x.nodeValue ?? '');
        n += x.nodeValue?.length ?? 0;
      }
    }
    return parts.join(sep).replace(/\s+/g, ' ').trim().slice(0, cap);
  }

  /** What tells one message in a covered chat row from the next: the start of its words. */
  private chatRowKey(row: Element): string {
    return this.chatRowWords([row], CHAT_ROW_KEY);
  }

  /**
   * What tells one message in a row the person showed from the next: all of its own words and pictures (CHAT_ROW_OWN, not the message it
   * replies to, nor its thread's summary; the whole row where it has no such parts, `whole`, then without pictures: a live chat's author
   * photo, badges and emotes load late). A picture is its address without query or fragment (a resized copy is the same picture), from
   * src, srcset, poster, a video's sources and a background picture, and its description and label (a sticker may have no address).
   */
  private chatRowShownKey(row: Element): ShownRowKey {
    let own = [...row.querySelectorAll(CHAT_ROW_OWN)].filter((e) => !e.closest(CHAT_ROW_OTHER) && !e.parentElement?.closest(CHAT_ROW_OWN));
    const whole = !own.length;
    if (whole) own = [row];
    const text = this.chatRowWords(own, Infinity, CHAT_ROW_OTHER, whole ? '' : ' ');
    const pics = new Set<string>();
    const add = (u: string) => {
      u = u.trim();
      if (!u) return;
      if (u.startsWith('data:')) { pics.add(u.split('#')[0]!); return; }
      try {
        const x = new URL(u, this.doc.baseURI);
        pics.add(x.origin + x.pathname);
      } catch {
        pics.add(u);
      }
    };
    for (const part of whole ? [] : own) {
      for (const e of [part, ...part.querySelectorAll('*')]) {
        if (e.closest(CHAT_ROW_OTHER) || [...e.classList].some((c) => c.startsWith('gsb-'))) continue;
        for (const a of ['src', 'poster']) { const v = e.getAttribute(a); if (v) add(v); }
        for (const a of ['alt', 'aria-label']) { const v = e.matches('img, video, canvas, [role="img"]') && e.getAttribute(a); if (v) pics.add(`${a}:${v}`); }
        const set = e.getAttribute('srcset');
        if (set) for (const c of set.split(',')) add(c.trim().split(' ')[0] ?? '');
        const style = e.getAttribute('style');
        if (style?.includes('url(')) for (const m of style.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)) add(m[2] ?? '');
      }
    }
    // A row with no parts of its own: its pictures' descriptions and labels (an emote's name), checked for names when one is added.
    const labels = whole ? [...row.querySelectorAll('img, [role="img"]')].filter((e) => ![...e.classList].some((c) => c.startsWith('gsb-')))
      .flatMap((e) => ['alt', 'aria-label', 'title'].map((a) => e.getAttribute(a)?.trim() ?? '')).filter(Boolean) : undefined;
    return { whole, text: whole ? text : String(textKey(text)), pics: [...pics].sort().join('\u0001'), labels };
  }

  /**
   * What names a text holds, to tell whether more words brought a new one (a name split between the old words and the added, a second
   * strong name of the same kind, a short name grown into a longer one).
   */
  private namesIn(text: string): string {
    const f = this.matcher.inspect(text);
    const sorted = (x?: Set<string>) => [...(x ?? [])].sort().join(',');
    return [sorted(f.strong), sorted(f.weak), sorted(f.strongGroups), sorted(f.weakGroups), f.weakTerms, f.mentions, f.context].join('|');
  }

  /** A shown row with no parts of its own still holds the shown message: the same words or more without a new name, and no new named picture. */
  private sameShownLine(w: ShownRowKey, now: ShownRowKey): boolean {
    if (now.text !== w.text) {
      if (!now.text || !w.text || !now.text.startsWith(w.text) || this.namesAny(now.text.slice(w.text.length))) return false;
      if (this.namesIn(now.text) !== (w.names ?? this.namesIn(w.text))) return false;
    }
    const old = new Set(w.labels ?? []);
    return !(now.labels ?? []).some((l) => !old.has(l) && this.namesAny(l));
  }

  /**
   * A virtual chat (Kick, YouTube) can reuse a row for a new message. When a covered or shown row now holds another text, the person's
   * "show" and the cover both go and the row is judged again, so a shown row never shows the next message and a harmless one is not left covered.
   */
  private chatRowReused(root: Node): void {
    const lines = this.opts.chatLines;
    const el = root.nodeType === 1 ? (root as Element) : root.parentElement;
    const row = lines ? el?.closest(lines) : null;
    const was = row ? this.chatRowText.get(row) : undefined;
    if (!row || was === undefined) return;
    // A row the person showed holds the same message only while its own words and pictures are exactly the same (chatRowShownKey): a name
    // added to it, or a new picture, is not shown by the old press. A covered row: the same message with something added or still filling
    // in is not a new one (an empty row is: anything in it is new), nor a covered one whose time, reactions or marks changed. A picture swapped under
    // a cover is judged again by rejudge, whose guards stop a site answering each cover with another picture.
    const revealed = row.hasAttribute('data-gsb-revealed') || !!row.querySelector('[data-gsb-revealed]');
    // A row still shown (also one shown before a restart): the start of all its words but names, with its time, reactions, marks and the
    // message it replies to, is as last noted too.
    const start = revealed ? this.textOf(row, CHAT_ROW_KEY).trim() : was.start;
    const sameStart = start.startsWith(was.start) || was.start.startsWith(start);
    if (was.shown !== undefined && revealed) {
      // A row with no parts of its own (a live chat's line) keeps the old rule for its words: something added (a reaction count) is not a
      // new message, but an empty one is.
      const now = this.chatRowShownKey(row);
      const w = was.shown!;
      // ...unless what was added holds a listed name, completes one, or is a picture named by one (sameShownLine).
      if (now.pics === w.pics && (now.whole ? this.sameShownLine(w, now) : now.text === w.text) && sameStart) return;
    } else {
      const now = this.chatRowKey(row);
      if (sameStart && (now === was.text || (now && was.text && (now.startsWith(was.text) || was.text.startsWith(now))))) return;
    }
    this.chatRowText.delete(row);
    for (const c of [row, ...row.querySelectorAll('[data-gsb], [data-gsb-revealed]')]) {
      if (this.revealed.has(c)) { this.revealed.delete(c); c.removeAttribute('data-gsb-revealed'); }
      if (this.hidden.has(c)) this.unhide(c);
    }
    const before = this.forceJoin;
    this.forceJoin = true;
    try {
      this.scan(row);
    } finally {
      this.forceJoin = before;
    }
  }

  /** Covers half made by a hide() that threw, and what made them (see hide): made again whole by the next read in or around them. */
  private unfinished = new Map<Element, { res: MatchResult; why: Why; at?: Element }>();

  private finishCovers(root: Node): void {
    for (const [el, c] of this.unfinished) {
      if (!el.isConnected) this.unfinished.delete(el);
      else if (el.contains(root) || root.contains(el)) {
        this.unfinished.delete(el);
        // Taken off and put on again in one go: nothing is drawn between.
        this.uncoverEl(el);
        this.hide(el, c.res, c.why, c.at);
      }
    }
  }

  private hide(el: Element, res: MatchResult, why: Why = 'alone', at?: Element): void {
    this.noteChatRow(at ?? el);
    if (this.storePass(el, why, at)) {
      const passed = this.opts.containers ? el.closest(this.opts.containers) : null;
      if (passed) this.storePassed.add(passed);
      this.declined = true; // nothing was covered: the caller must not say it was (B-038)
      return;
    }
    if (this.article?.contains(el)) this.askNotes();
    if (this.article && this.articleRules(el, why)) return;
    el = this.partOf(el, at);
    // A channel-list entry is navigation: only a strong listed name by itself covers it, not a weak name, a spoiler word or the chat around it.
    if (this.opts.strongOnly && why !== 'alone' && el.matches(this.opts.strongOnly)) {
      this.declined = true;
      return;
    }
    el = this.wideEnough(el, this.opts.showReason === false ? 'Hidden' : reasonLabel(why, res, el));
    // The match sits in the replies' own area ("more replies" text): that area cannot stay uncovered.
    // 0.1.8: the main post of ownMain is covered "own content only" too, its comments left out (see keepFor).
    const ownMain = this.ownMain(el);
    const inReplies = !!at && (this.flagged || ownMain) && at !== el && !!this.replyUnder(el, at);
    // ...and a match inside one of its comments (one that is not a card of its own) covers that comment, not the main post with them all,
    // also once the post is shown. (Not a thread hidden under the reply option, Facebook's post: its replies keep their rule, see keepFor.)
    if (ownMain && inReplies && !(this.flagged && el.matches(this.opts.threads!))) return this.hide(this.replyUnder(el, at!)!, res, why, at);
    if (this.revealed.has(el)) {
      // A dialog the person showed stays shown, except where new content lands outside every part they showed (the next post swapped
      // in) and that content is a match itself: only that part is covered, by the parts path below.
      const src = this.dialogSrc.get(el);
      if (!src || !at || !el.contains(at) || [...src.set].some((p) => p.isConnected && (p.contains(at) || at.contains(p)))) return;
      // ...and only when the new content matches by itself, not through the words of what they showed (a card is read as a whole).
      const own = at.matches('img, video') ? this.mediaText(at) : at.textContent ?? '';
      if (!own || !this.matcher.match(own, this.pageContext)) return;
    }
    // A dialog is covered by its content, not as a whole: the label sits right before what it covers, and before the dialog
    // that is outside it, where a click is a click on the page behind (Facebook's photo viewer closes on it).
    const parts = this.hidden.has(el) ? null : this.dialogParts(el);
    if (parts) {
      // A dialog inside a dialog's part joins the outer group; one seen before keeps its group.
      const outer = [...this.dialogSrc.keys()].find((d) => d !== el && d.contains(el) && this.covered(d));
      const set = this.dialogSrc.get(el)?.set ?? this.dialogOf.get(el) ?? (outer && this.dialogSrc.get(outer)?.set) ?? new Set<Element>();
      this.dialogSets.add(set);
      // Dialogs already covered inside this one (their parts were covered first) join its group.
      for (const [d2, src2] of this.dialogSrc) {
        if (d2 === el || !el.contains(d2) || src2.set === set || !this.covered(d2)) continue;
        for (const g of src2.set) { set.add(g); this.dialogOf.set(g, set); }
        this.dialogSets.delete(src2.set);
        this.dialogSrc.set(d2, { ...src2, set });
      }
      this.dialogSrc.set(el, { set, res, why });
      this.viewerShown.delete(el);
      for (const g of set) if (!g.isConnected) set.delete(g);
      for (const p of parts) {
        set.add(p);
        this.dialogOf.set(p, set);
        this.hide(p, res, why, at && p.contains(at) ? at : undefined);
      }
      return;
    }
    const r = el.getRootNode();
    if (r !== this.doc && (r as ShadowRoot).host) this.styleRoot(r as ShadowRoot);
    // Never the whole page: that would blank it for one match.
    if (this.pageLevel(el) && !this.cardFor(el)) return;
    if (this.opts.main) {
      if (el.closest('[data-gsb-under]')) return;
      // A main post the user showed stays shown, even when the site builds the element again (Facebook: only that post, see shownMain).
      const k = el.matches(this.opts.main) ? this.threadKey() : null;
      if (k !== null && this.mainShown(el, k)) return;
      // ...and so do its own words and pictures (shown on a feed, then opened: see markShownId).
      if (this.inShownMain(el)) return;
    }
    if (this.hidden.has(el)) {
      if (inReplies && el.hasAttribute('data-gsb-own')) this.widen(el);
      // A hit in a row kept in view (keepRows): the whole card is covered now.
      const kept = at && el.hasAttribute('data-gsb-keep') ? at.closest('[data-gsb-kept]') : null;
      if (kept && el.contains(kept)) {
        this.clearKeep(el);
        this.changes++;
      }
      return;
    }
    // Before the cover is set: a collapsed picture has no width after.
    const picW = this.pictureWidth(el);
    const own =((this.flagged && el.matches(this.opts.threads!)) || ownMain) && !inReplies && !this.whole.has(el);
    // Anything inside this element that was hidden on its own earlier is now covered by this one:
    // drop those so a card never carries labels within labels. Hidden replies under a comment
    // that keeps its replies uncovered stay as they are.
    // The exception: a cover for a picture or video keeps a cover for words inside it (a title laid over the player).
    const mediaCover = why === 'near-game' || why === 'media';
    for (const [inner, innerBar] of this.hidden) {
      if (inner !== el && el.contains(inner) && !(own && this.replyUnder(el, inner)) && !(mediaCover && !['near-game', 'media'].includes(inner.getAttribute('data-gsb-why') ?? ''))) this.uncoverEl(inner, innerBar);
    }
    // A new cover starts unpeeked (a peek can be left over from an earlier run of the extension).
    let bar: HTMLElement | null = null;
    try {
      el.removeAttribute('data-gsb-peek');
      el.setAttribute('data-gsb', this.opts.hideMode);
      this.keepRows(el, why, at);
      this.changes++;
      // Pictures in a comment covered for its words stay covered at the same address if its text is later replaced (reply pictures).
      if (why !== 'near-game' && why !== 'media' && this.opts.threads && el.matches(this.opts.threads)) {
        for (const m of el.querySelectorAll('img, video')) if (m.closest(this.opts.containers!) === el) this.underWords.set(m, this.picSrc(m));
      }
      // Which rule hid it. A rule name only, never the matched words.
      el.setAttribute('data-gsb-why', why);
      this.whyOf.set(el, why);
      if (why === 'account' || (res.custom && !res.categories.length)) this.notGame.add(el);
      else this.notGame.delete(el);
      // The setting that made it, when the person changed one (a code only).
      const source = this.opts.coverSource ? pickSource(why, res, this.opts.coverSource, why === 'account' ? this.accountOf(at) : null) : null;
      if (source) {
        el.setAttribute('data-gsb-source', source);
        this.sourceOf.set(el, source);
      } else {
        el.removeAttribute('data-gsb-source');
        this.sourceOf.delete(el);
      }
      if (DEBUG_WHY && this.opts.debugWhy) el.setAttribute('data-gsb-debug', [...(res.hits ?? [])].join(' | '));
      this.hideKeys.set(el, keysFor(why, res.groups));
      if (this.opts.hideMode !== 'remove') {
        const btn = this.doc.createElement('button');
        btn.type = 'button';
        bar = btn;
        bar.className = 'gsb-bar';
        // The collapsed line is small: the item is gone, only a trace is left.
        if (this.opts.hideMode === 'collapse') bar.setAttribute('data-gsb-line', '');
        const base = this.opts.showReason === false ? 'Hidden' : reasonLabel(why, res, el);
        // " · Strict": the setting that made the cover, after the reason (not with "say why" off). The tip says it in a sentence.
        const tag = source && this.opts.showReason !== false ? SOURCE_TAG[source] : '';
        if (tag) this.barTag.set(bar, tag);
        const name = this.tagged(bar, base);
        this.wireReveal(el, bar, name);
        // A bar in a table's flow takes room from the next cells, and one in a dialog (a photo viewer) lies near the dialog's own controls:
        // there the drawn label stays as long as before, and the tag is only in the aria-label and the tip.
        if (tag && (el.matches('td, th, tr') || !!el.closest('[role="dialog"], [role="alertdialog"], dialog') || this.inViewer(el))) {
          bar.textContent = (bar.textContent ?? name).replace(` · ${tag}`, '');
          this.ariaTagOnly.add(bar);
        }
        this.addChangeTip(bar, el, why, source && this.opts.showReason !== false ? `${base}. ${SOURCE_SENTENCE[source]}` : name, source);
        // A label wider than the picture it covers would hang over the page (and over the next picture in a grid): there it is an
        // eye button, its words for screen readers. Anything else covered in blur is measured again once laid out (sizes).
        // (What is drawn, with the hold-to-peek hint when there is one: the width test measures that.)
        this.barName.set(bar, bar.textContent ?? name);
        this.barBase.set(bar, base);
        if (picW > 0) this.narrowBar(bar, el, picW, this.sizeOf(el).h);
        // Plain-language rule, no names. Debug adds the matched terms, which are the spoilers themselves.
        bar.title = DEBUG_WHY && this.opts.debugWhy ? [WHY_TEXT[why], ...(res.hits ?? [])].join('\n') : WHY_TEXT[why];
        // The page put a new node where a covered one was (Search Fixer, some feeds): the old one's bar is still in front of it
        // until the next clean-up. It goes now, so the new cover has one bar; the clean-up still forgets the old cover.
        const prev = el.previousElementSibling;
        if (prev instanceof HTMLElement && prev.classList.contains('gsb-bar')) {
          const owner = this.barOwner.get(prev);
          if (!owner || !owner.isConnected) prev.remove();
        }
        this.barOwner.set(bar, el);
        this.placeBar(el, bar);
      }
      this.hidden.set(el, bar);
      this.noteRoots(el);
      // Remove mode: a whole area emptied gets its one line (removed-areas.ts), looked at once this run of covers is done.
      if (this.opts.hideMode === 'remove') this.queueAreas(el);
      this.bigMemo.clear();
      // A cover made now may be the first in a dialog just opened: look for a dialog again.
      this.dialogAt = 0;
      // A collapsed item has no size by design, so its line is never tucked away by the size watcher.
      if (bar && this.opts.hideMode === 'blur') {
        this.sizes?.observe(el);
        this.scheduleStack();
        this.styleWatch?.observe(el, { attributes: true, attributeFilter: ['style'] });
        this.keepBlur(el);
      }
      if (own) this.openAll(el);
      else if (this.flagged) this.whole.add(el);
      if (why !== 'near-game' && why !== 'media') this.rereadReplies(el);
      // A comment's own picture covered beside the game's name (0.1.10, see gamePicture): the replies under it read before are its replies too.
      else if (why === 'near-game' && this.opts.ownThreads) {
        const c = el.closest(this.opts.ownThreads);
        if (c && this.gamePicture(c)) this.rereadReplies(c);
      }
      if (this.opts.main && this.mc?.el === el) this.startCover();
      // A picture of the main post covered on its own, where that counts as the post covered (see holdsPictureCover): its replies go now,
      // not at the next pass (there may be none).
      else if (this.opts.main && this.coverKey === null && (why === 'near-game' || why === 'media') && this.mc?.el?.contains(el) && this.holdsPictureCover(this.mc.el)) this.startCover();
      // Words beside a self-starting player (Adapter.playerCards) are covered: the player is covered too, as the picture of a covered thumbnail
      // card is, whatever the picture settings. The words' own cover stays where the word rules put it.
      if (why !== 'near-game' && why !== 'media') {
        const player = this.heroPlayer(el);
        // A picture cover in every other way (hideMedia): the same box as the picture rules give the video, what plays in it paused and muted.
        if (player) {
          this.hideMedia(player, res, why, at);
          // A picture cover for the person's press as any other (a name arriving in it later: see skip).
          const box = this.coverOf(player);
          if (box) this.playerCovers.add(box);
        }
      }
      // Part of a post or result card is covered (its title, say): every picture in that card goes too, whatever its size.
      if (this.pics.hideImages && this.opts.containers && why !== 'near-game' && why !== 'media') {
        const card = this.pictureCard(el);
        if (card && card !== el) this.mediaIn(card).forEach((m) => this.nearGame(m));
        // A card longer than a post is not swept whole: the pictures beside the covered part are looked at again (a picture judged before this cover
        // came, or text that arrives later: review 3).
        else if (!card && this.opts.containers) {
          const raw = el.closest(this.opts.containers);
          if (raw && raw !== el && this.cappedCard(raw)) for (const e of this.neighbours(el, raw).near) (e.matches('img, video') ? [e] : this.mediaIn(e)).forEach((m) => this.nearGame(m));
        }
      }
    } catch (err) {
      // A cover half made (a throw after its attribute: in its label, its bar, or the steps after): it stays covered (a flash is worse than a
      // missing bar), is tracked, and is made again whole on the next read in or around it (review Q2 of 5d209622: left blurred with no bar
      // and untracked, the read again skipped it, and the person could not show it).
      if (!this.hidden.has(el)) this.hidden.set(el, bar?.isConnected ? bar : null);
      this.unfinished.set(el, { res, why, at });
      throw err;
    }
  }

  /** Bars that lie over their unit (see settleBars), not in the page's flow, and bars to be looked at once their unit has a size. Bar -> its unit. */
  private barOver = new Map<HTMLElement, Element>();
  private undecided = new Map<HTMLElement, Element>();
  private refitQueued = false;
  private refitOn = false;
  private onScroll = () => { if (this.barOver.size || this.probeBars.size) this.queueRefit(); };

  /**
   * The bar goes before its unit, in flow. Whether it should lie over the unit instead is decided later, with the page laid out (settleBars).
   * (A bar lost under a sibling stacking context of the page, a link layer say, is not handled: a top-layer or anchor-positioned bar is a
   * possible later step.)
   */
  private placeBar(el: Element, bar: HTMLElement): void {
    const row = this.inRow(el);
    if (row ? el.firstElementChild !== bar : bar.nextElementSibling !== el) row ? el.prepend(bar) : el.before(bar);
    // A comment's own words covered as its part (coverParts: new Reddit's slot "comment") are placed by a named slot of the comment's shadow
    // tree: its bar takes the same slot, else it lands in no slot and is never drawn (0.1.8). Only there: a title, thumbnail or picture cover
    // keeps a bar with no slot, as before.
    if (!row) {
      const slot = el.getAttribute('slot');
      const up = slot && this.opts.ownThreads ? el.parentElement?.closest(this.opts.ownThreads) : null;
      if (up && this.coverPartOf(up) === el) bar.setAttribute('slot', slot!);
      else bar.removeAttribute('slot');
    }
    this.barOver.delete(bar);
    for (const p of ['position', 'left', 'top']) bar.style.removeProperty(p);
    // In a chat row the label is the row's first line and only the rest of the row is covered: it moves with the row (Kick's virtual
    // list places each row by a transform, where a label set before the row stayed at the top of the list) and is never under the next one.
    if (row) {
      el.setAttribute('data-gsb-own', '');
      this.undecided.delete(bar);
      return;
    }
    // A slotted unit's layout parents are in the shadow tree: its bar stays in flow.
    if (this.opts.hideMode === 'collapse' || (el as HTMLElement).assignedSlot) return;
    this.undecided.set(bar, el);
    this.spotKey.delete(bar);
    // A dialog part's bar is looked at on each refit: the page's own controls may lie over it (clearDialogBars).
    if (this.inViewer(el)) {
      this.probeBars.set(bar, el);
      this.watchScroll();
      // Put back in the same pass where it was moved to, not at the corner for a frame.
      if (this.nudge.has(bar) && bar.isConnected) {
        for (const p of ['left', 'top']) bar.style.setProperty(p, '0px');
        bar.style.setProperty('position', 'absolute');
        this.barOver.set(bar, el);
        this.fitBars([[el, bar]]);
      }
    } else this.nudge.delete(bar);
    this.queueRefit();
  }

  /**
   * A fast chat's message row whose words sit in one wrapper (Kick, Twitch, Discord): it holds its own label (placeBar), and the wrapper is
   * covered. Not with loose text or several parts (YouTube's avatar, words and menu would each be covered on their own): there the label
   * stays before the row, in the list's flow.
   */
  private inRow(el: Element): boolean {
    if (!this.opts.chatLines || this.opts.hideMode === 'collapse' || !el.matches(this.opts.chatLines) || this.looseText(el)) return false;
    let parts = 0;
    for (const c of el.children) if (!c.classList.contains('gsb-bar')) parts++;
    return parts === 1;
  }

  /** Where placeBar puts the label: first in a chat row, else just before its unit. */
  private barPlaced(el: Element, bar: HTMLElement): boolean {
    return this.inRow(el) ? el.firstElementChild === bar : bar.nextElementSibling === el;
  }

  /** Bars of a dialog's parts, with their units; what was last seen of each (its place and the viewport); where each was moved to. */
  private probeBars = new Map<HTMLElement, Element>();
  private probeAt = 0;
  private spotKey = new WeakMap<HTMLElement, string>();
  private nudge = new WeakMap<HTMLElement, { x: number; y: number }>();

  /** How many of five points of a box lie on a node that `ok` accepts (the centre first; 0 when the centre is not one). */
  private probe(bar: HTMLElement, l: number, t: number, w: number, h: number, ok: (n: Element) => boolean): number {
    // From the root the bar is in (a shadow tree answers with its own nodes, the document only with the host).
    const rn = bar.getRootNode() as Document | ShadowRoot;
    const root = typeof rn.elementFromPoint === 'function' ? rn : this.doc;
    let hits = 0;
    let centre = false;
    [[0.5, 0.5], [0.06, 0.2], [0.94, 0.2], [0.06, 0.8], [0.94, 0.8]].forEach(([fx, fy], i) => {
      const n = root.elementFromPoint(l + w * fx!, t + h * fy!);
      if (n && ok(n)) { hits++; if (i === 0) centre = true; }
    });
    return centre ? hits : 0;
  }

  /** Places in its unit where a bar could be clicked, best first (a few inward from the corner): offsets from the unit's top left, and the points hit. */
  private spots(el: Element, bar: HTMLElement, all = false): { x: number; y: number; score: number }[] {
    const win = this.doc.defaultView;
    if (!win) return [];
    const u = el.getBoundingClientRect();
    const L = Math.max(u.left, 0), T = Math.max(u.top, 0), R = Math.min(u.right, win.innerWidth), B = Math.min(u.bottom, win.innerHeight);
    if (R - L < 8 || B - T < 8) return [];
    const b = bar.getBoundingClientRect();
    const w = b.width || 180, h = b.height || 24;
    // Whole pixels: the bar's own width differs by a hair between looks, and a moved bar must not be written again for that.
    const cx = Math.round((R - L - w) / 2), cy = Math.round((B - T - h) / 2);
    // A cover takes no pointer events, so a clear spot over it answers with what lies under it: the unit, or one of its ancestors.
    // (Only a guess: a bar moved there is looked at again with the bar itself, see clearDialogBars.)
    const ok = (n: Element) => bar.contains(n) || el.contains(n) || n.contains(el);
    const found: { x: number; y: number; score: number }[] = [];
    // A viewer's chrome sits at the edges, so the centre of a large unit is the first place tried; a small one keeps its corner.
    const tries = [[0, 0], [0, 64], [96, 0], [96, 64], [0, cy], [cx, 0], [cx, cy], [96, 112]] as [number, number][];
    if (this.opts.viewers && this.roomy(el)) tries.unshift(tries.splice(6, 1)[0]!);
    for (const [dx, dy] of tries) {
      const x = Math.max(0, Math.min(dx, R - L - w)), y = Math.max(0, Math.min(dy, B - T - h));
      const score = this.probe(bar, L + x, T + y, w, h, ok);
      if (score > 0) found.push({ x: L + x - u.left, y: T + y - u.top, score });
      if (score >= SPOT_OK && !all) break;
    }
    return found.sort((p, q) => q.score - p.score);
  }

  /** Is the unit large enough for its bar to lie at its centre (not a small one, whose bar keeps the corner)? */
  private roomy(el: Element): boolean {
    const u = el.getBoundingClientRect();
    return u.width >= 64 && u.height >= 64;
  }

  /** How well a bar can be clicked where it is, else where it could be (see spots; only for bars clearDialogBars moves). */
  private spotScore(el: Element, bar: HTMLElement): number {
    const b = bar.getBoundingClientRect();
    const now = b.width && b.height ? this.probe(bar, b.left, b.top, b.width, b.height, (n) => bar.contains(n)) : 0;
    return now >= SPOT_OK || !this.probeBars.has(bar) || this.blocked.has(bar) ? now : Math.max(now, this.spots(el, bar)[0]?.score ?? 0);
  }

  /** The bars of dialog parts that could not be put where all of them can be clicked (the group's lead is looked for again once). */
  private blocked = new WeakSet<HTMLElement>();

  /** Where a bar is clicked for real: points hit on the bar itself (0 when not all), and, once moved, the bar lies inside its part. */
  private barScore(el: Element, bar: HTMLElement): number {
    const b = bar.getBoundingClientRect();
    if (!b.width || !b.height) return 0;
    const hits = this.probe(bar, b.left, b.top, b.width, b.height, (n) => bar.contains(n));
    if (!this.nudge.has(bar)) return hits;
    const u = el.getBoundingClientRect();
    return b.left >= u.left - 2 && b.top >= u.top - 2 && b.right <= u.right + 2 && b.bottom <= u.bottom + 2 ? hits : 0;
  }

  /** The bar's place, its part's, and the viewport: what a look at the bar depends on. Null for a bar with no box. */
  private spotKeyOf(el: Element, bar: HTMLElement): string | null {
    const win = this.doc.defaultView;
    const b = bar.getBoundingClientRect();
    if (!win || !b.width || !b.height) return null;
    const u = el.getBoundingClientRect();
    return [b.left, b.top, b.width, u.left, u.top, u.width, u.height, win.innerWidth, win.innerHeight].map(Math.round).join();
  }

  /**
   * A dialog part's bar that the page's own controls cover (a viewer's close button, arrows, a comment box lie over its content) moves
   * inward within its part, to the first place where it can be clicked, checked with the bar itself once it is there. Only when the bar's
   * place, its part's or the viewport changed (the key is taken again after a move, so a bar with no good place is not looked at again
   * until something changes). A part with no such place hands the group's bar to another part (stackBars), once.
   */
  private clearDialogBars(pairs: [Element, HTMLElement][]): void {
    // No dialog covered by parts, and no dialog open on a site with photo viewers: nothing to look at (no cost for the other pages).
    if (!this.dialogSrc.size && !(this.opts.viewers && this.hasDialog())) return;
    this.checkLeads();
    // A viewer with very many covers: only those in the window, and a few at a time, from where the last pass stopped.
    const n = pairs.length;
    const from = n ? this.probeAt % n : 0;
    this.probeAt = 0;
    let looked = 0;
    for (let i = 0; i < n; i++) {
      const [el, bar] = pairs[(i + from) % n]!;
      if (!this.inViewer(el)) { this.probeBars.delete(bar); continue; }
      if (!bar.isConnected || !el.isConnected) { this.probeBars.delete(bar); continue; }
      // A part of a viewer keeps its bar near the top left, never the short form at the bottom (a cover made before its dialog was one).
      if (bar.hasAttribute('data-gsb-short')) this.narrowBar(bar, el, 0, 0);
      if (bar.hasAttribute('data-gsb-stacked')) continue;
      // Looked at on every refit and scroll, and the 1 s tick.
      if (!this.probeBars.has(bar)) { this.probeBars.set(bar, el); this.watchScroll(); }
      if (this.visArea(el) === 0) continue;
      const key = this.spotKeyOf(el, bar);
      if (key === null || this.spotKey.get(bar) === key) continue;
      if (looked++ >= 30) { this.probeAt = from + i; break; }
      // A bar of a large unit is put at the centre once (nudge); it stays there while it can be clicked.
      if (this.barScore(el, bar) >= SPOT_OK && (this.nudge.has(bar) || !this.opts.viewers || !this.roomy(el))) {
        this.spotKey.set(bar, key);
        this.blocked.delete(bar);
        continue;
      }
      this.moveBar(el, bar);
      this.spotKey.set(bar, this.spotKeyOf(el, bar) ?? key);
    }
  }

  private moveBar(el: Element, bar: HTMLElement): void {
    // Out of flow first: the part moves up by the bar's height, so the places are looked for in the layout the bar will have.
    if (!this.barOver.has(bar)) {
      this.nudge.delete(bar);
      for (const p of ['left', 'top']) bar.style.setProperty(p, '0px');
      bar.style.setProperty('position', 'absolute');
      this.barOver.set(bar, el);
      this.fitBars([[el, bar]]);
    }
    let best: { x: number; y: number } | null = null;
    let bestScore = -1;
    for (const c of this.spots(el, bar, true).slice(0, 4)) {
      this.nudge.set(bar, { x: c.x, y: c.y });
      this.fitBars([[el, bar]]);
      const sc = this.barScore(el, bar);
      if (sc > bestScore) { best = c; bestScore = sc; }
      if (sc >= SPOT_OK) { this.blocked.delete(bar); return; }
    }
    // No spot at all: back to the part's corner, not the old place (the part may have changed).
    if (best) this.nudge.set(bar, { x: best.x, y: best.y });
    else this.nudge.delete(bar);
    this.fitBars([[el, bar]]);
    if (!this.blocked.has(bar)) { this.blocked.add(bar); this.scheduleStack(); }
  }

  /**
   * Bars in flow that would be an item of a flex row or a grid, or sit outside the box that clips their unit (a ratio box with the
   * picture laid out of flow inside), lie over the unit's top left instead, outside the page's layout. Anywhere else they stay in flow.
   * Then bars lying over their units are put back on them. All styles and sizes are read first, then the bars written.
   */
  private settleBars(pairs: [Element, HTMLElement][]): void {
    const win = this.doc.defaultView;
    if (!win) return;
    const overs: [HTMLElement, Element][] = [];
    const blocks = new Map<Element, Element | null>();
    for (const [el, bar] of pairs) {
      if (!this.undecided.has(bar)) continue;
      if (!bar.isConnected) { this.undecided.delete(bar); continue; }
      if (bar.hasAttribute('data-gsb-stacked')) continue;
      const host = el.parentElement;
      if (!host || el.getClientRects().length === 0 || bar.getClientRects().length === 0) continue;
      this.undecided.delete(bar);
      const hs = win.getComputedStyle(host);
      const e = el as HTMLElement;
      const clips = /hidden|clip/.test(hs.overflowX + hs.overflowY) || /paint|strict|content/.test(hs.contain);
      // In a flex row or grid: an item of it. Not when the unit is shorter than the bar (a line of text): the bar would hang onto the next line.
      let over = (/grid/.test(hs.display) || (/flex/.test(hs.display) && !/column/.test(hs.flexDirection))) && e.offsetHeight >= bar.offsetHeight && !this.clippedBelowBlock(host, this.blockFor(host, blocks));
      if (!over && clips && bar.offsetParent === host && this.blockFor(host, blocks) === host) {
        // Past the box's edge while its unit starts inside (offsets, so a strip moved by script does not count).
        over = e.offsetHeight >= bar.offsetHeight && ((bar.offsetTop + bar.offsetHeight > host.clientHeight + 1 && e.offsetTop < host.clientHeight) || (bar.offsetLeft + bar.offsetWidth > host.clientWidth + 1 && e.offsetLeft < host.clientWidth));
      }
      // A floated unit (a wiki figure on the right) or a table cell is not where its bar falls in the flow: the bar would sit at the
      // other side of the line, or in a cell of its own. It lies over the unit's top left instead, like a flex item's.
      if (!over && bar.hasAttribute('data-gsb-short') && e.offsetHeight >= SHORT_MIN_H && !this.clippedBelowBlock(host, this.blockFor(host, blocks))) over = true;
      // A row of a suggestion list under a search box: its bar lies over the row's start, inside it. In the list's flow it pushed every row
      // down and hung over the next one.
      if (!over && el.closest('[role="listbox"]') && e.offsetHeight >= bar.offsetHeight) over = true;
      if (!over && !/flex|grid/.test(hs.display)) {
        const us = win.getComputedStyle(e);
        // (A block-level table with auto margins, a wiki's centred figure, sits in the middle of its line: the bar falls at the left.)
        if (us.float !== 'none' || /^(table|table-(cell|row|row-group|header-group|footer-group|caption))$/.test(us.display)) {
          // Not where something clips the bar's containing block's content (a table in a scrolling wrapper): there it stays in flow, clipped with its cell.
          if (e.offsetHeight >= bar.offsetHeight) over = !this.clippedBelowBlock(host, this.blockFor(host, blocks));
          // No size yet (a lazy picture): decided again when it has one.
          else if (e.offsetHeight === 0) this.undecided.set(bar, el);
        }
      }
      // A unit set in from its line (a centred or indented post, Instagram's post box in its wrapper): the bar would fall at the line's start
      // (the left, or the right on a right-to-left page), outside the unit. It lies over the unit instead. Decided once per placeBar (the
      // bar is undecided until then), not again on every refit.
      // Not in a host with a shadow root: its children are laid out by its shadow tree (slots), not where their light-tree line starts.
      if (!over && !host.shadowRoot && e.offsetHeight >= bar.offsetHeight) {
        const br = bar.getBoundingClientRect();
        const ur = el.getBoundingClientRect();
        const inset = hs.direction === 'rtl' ? br.right - ur.right : ur.left - br.left;
        if (inset > 24 && !this.clippedBelowBlock(host, this.blockFor(host, blocks))) over = true;
      }
      if (!over && bar.hasAttribute('data-gsb-short')) {
        if (e.offsetHeight === 0) this.undecided.set(bar, el); // not laid out yet: looked at again with a size
        else this.narrowBar(bar, el, 0, 0); // cannot lie over it (clipped, too low): the eye, never a bar above the cover
      }
      // A viewer's full-screen picture (viewerSpot): the bar lies over its middle, not above its box at the screen's edge, where the
      // viewer's own buttons are (0.1.10).
      if (!over && e.offsetHeight >= bar.offsetHeight && this.viewerSpot(el, bar)) over = true;
      if (over) overs.push([bar, el]);
    }
    for (const [bar, el] of overs) {
      bar.style.setProperty('position', 'absolute');
      bar.style.setProperty('left', '0px');
      bar.style.setProperty('top', '0px');
      this.barOver.set(bar, el);
    }
    this.fitBars(pairs);
    this.clearDialogBars(pairs);
    if (overs.length) {
      this.watchScroll();
      this.scheduleStack();
    }
  }

  /** Does this element make a box its own containing block for absolutely positioned boxes (not only a positioned one)? */
  private makesBlock(s: CSSStyleDeclaration): boolean {
    const none = (v: string | undefined) => !v || v === 'none';
    return s.position !== 'static' || !none(s.transform) || !none(s.translate) || !none(s.rotate) || !none(s.scale) || !none(s.filter) || !none(s.backdropFilter) || !none(s.perspective) || !none(s.offsetPath) || s.transformStyle === 'preserve-3d' || s.contentVisibility === 'auto' || (s.containerType ?? 'normal') !== 'normal' || /paint|layout|strict|content/.test(s.contain) || /translate|scale|rotate|transform|filter|perspective/.test(s.willChange);
  }

  /** The parent element, through a shadow root to its host. */
  private up(n: Element): Element | null {
    return n.parentElement ?? ((n.getRootNode() as ShadowRoot).host ?? null);
  }

  /** The element an absolutely positioned child of this one would be placed against; null is the page. */
  private containingBlock(from: Element): Element | null {
    const win = this.doc.defaultView;
    for (let n: Element | null = from; n && n !== this.doc.documentElement; n = this.up(n)) {
      if (n === this.doc.body) return null;
      const s = win?.getComputedStyle(n);
      if (s && this.makesBlock(s)) return n;
    }
    return null;
  }

  private blockFor(n: Element, memo: Map<Element, Element | null>): Element | null {
    if (!memo.has(n)) memo.set(n, this.containingBlock(n));
    return memo.get(n)!;
  }

  /** Between this host and the element a bar lying over its unit would be placed against, does something clip (the bar would paint outside it)? */
  private clippedBelowBlock(host: Element, cb: Element | null): boolean {
    const win = this.doc.defaultView;
    for (let n: Element | null = host; n && n !== cb && n !== this.doc.body; n = this.up(n)) {
      const s = win?.getComputedStyle(n);
      if (s && (s.overflowX !== 'visible' || s.overflowY !== 'visible' || /paint|strict|content/.test(s.contain) || s.clipPath !== 'none')) return true;
    }
    return false;
  }

  /** One passive listener for every scroller: bars that lie over their units are put back on them as the page or a strip moves. */
  private watchScroll(): void {
    if (this.refitOn) return;
    this.refitOn = true;
    this.sizes?.observe(this.doc.documentElement);
    if (this.doc.body) this.sizes?.observe(this.doc.body);
    this.doc.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
  }

  /**
   * A picture in a viewer (a dialog, or a fixed layer over the page) drawn to fit a box of its own, centred (object-fit: contain or
   * scale-down: Bluesky's full-screen picture, whose box is the whole screen), or a picture cover about the size of the screen there (a
   * picture painted as a background that fits a full-screen box): where its bar goes in that box, the middle (0.1.10). The box's corner is
   * the screen's, where the viewer's own buttons are, and they often lie over the picture itself too. Null for anything else.
   */
  private viewerSpot(el: Element, bar: HTMLElement): { x: number; y: number } | null {
    const view = this.doc.defaultView;
    if (!view) return null;
    const e = el as HTMLElement;
    const st = el.localName === 'img' ? view.getComputedStyle(el) : null;
    const fitted = !!st && (st.objectFit === 'contain' || st.objectFit === 'scale-down') && st.objectPosition === '50% 50%';
    if (!fitted) {
      const why = el.getAttribute('data-gsb-why');
      if ((why !== 'near-game' && why !== 'media') || e.clientWidth < 0.8 * view.innerWidth || e.clientHeight < 0.8 * view.innerHeight) return null;
    }
    let layer = !!el.closest('[role="dialog"], [aria-modal="true"], dialog');
    for (let a = el.parentElement; a && a !== this.doc.body && !layer; a = a.parentElement) layer = view.getComputedStyle(a).position === 'fixed';
    if (!layer) return null;
    // The painted picture is centred in the box, so its middle is the box's.
    return { x: Math.max(0, Math.round((e.clientWidth - bar.offsetWidth) / 2)), y: Math.max(0, Math.round((e.clientHeight - bar.offsetHeight) / 2)) };
  }

  /** Bars lying over their units are put back on them. A bar that is hidden (no box) is left. */
  private fitBars(pairs: [Element, HTMLElement][]): void {
    const win = this.doc.defaultView;
    const moves: [HTMLElement, number, number][] = [];
    const blocks = new Map<Element, Element | null>();
    for (const [el, bar] of pairs) {
      if (!this.barOver.has(bar)) continue;
      if (!bar.isConnected) { this.barOver.delete(bar); continue; }
      if (bar.hasAttribute('data-gsb-stacked')) continue;
      const e = el as HTMLElement;
      const op = bar.offsetParent;
      // The offsets are those against the bar's containing block only where that is its offset parent (not a table cell, the body, or
      // a transformed track, which hold the bar but are not the offset parent).
      if (op && e.offsetParent === op && this.blockFor(bar.parentElement!, blocks) === op) {
        // The unit's own offsets (exact under a scale or zoom, and in a scroller); the bar's top margin is taken off.
        const mt = parseFloat(win?.getComputedStyle(bar).marginTop ?? '0') || 0;
        const nd = this.nudge.get(bar);
        // A viewer's full-screen picture: its bar in its middle (viewerSpot, 0.1.10).
        const vs = nd ? null : this.viewerSpot(el, bar);
        const low = bar.hasAttribute('data-gsb-short') && !nd && !vs ? Math.max(0, e.offsetHeight - bar.offsetHeight - 2) : 0;
        moves.push([bar, e.offsetLeft + (nd?.x ?? vs?.x ?? 0), e.offsetTop - mt + (nd?.y ?? vs?.y ?? 0) + low]);
        continue;
      }
      const u = el.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      if ((u.width === 0 && u.height === 0) || (b.width === 0 && b.height === 0)) continue;
      const nd = this.nudge.get(bar);
      const vs = nd ? null : this.viewerSpot(el, bar);
      const low = bar.hasAttribute('data-gsb-short') && !nd && !vs ? Math.max(0, u.height - b.height - 2) : 0;
      moves.push([bar, (parseFloat(bar.style.left) || 0) + (u.left + (nd?.x ?? vs?.x ?? 0) - b.left), (parseFloat(bar.style.top) || 0) + (u.top + (nd?.y ?? vs?.y ?? 0) + low - b.top)]);
    }
    for (const [bar, x, y] of moves) {
      if (parseFloat(bar.style.left) !== x) bar.style.setProperty('left', `${x}px`);
      if (parseFloat(bar.style.top) !== y) bar.style.setProperty('top', `${y}px`);
    }
  }

  private queueRefit(): void {
    const win = this.doc.defaultView;
    if (this.refitQueued || !win) return;
    this.refitQueued = true;
    win.requestAnimationFrame(() => {
      this.refitQueued = false;
      this.settleBars([...new Map([...this.undecided, ...this.barOver, ...this.probeBars])].map(([bar, el]) => [el, bar] as [Element, HTMLElement]));
    });
  }

  /** The width of a picture or video, or of a box holding only one (its painted layer, a thumbnail host); 0 for anything else. */
  private pictureWidth(el: Element): number {
    // What it is first (no layout), the size last.
    const media = el.matches('img, video') || ((el.textContent ?? '').trim().length <= 40 && (!!el.querySelector('img, video') || !!el.shadowRoot || this.isThumb(el) || /url\(/.test(this.doc.defaultView?.getComputedStyle(el).backgroundImage ?? '')));
    if (!media) return 0;
    // A width the page states is read without laying the page out; only a picture with none is measured.
    return Number(el.getAttribute('width')) || this.widthOf(el);
  }

  private labelCtx: CanvasRenderingContext2D | null | undefined;
  /** How wide a label is drawn (text and side padding), measured in a canvas, which lays nothing out on the page. */
  private labelWidth(text: string, line: boolean): number {
    const [font, pad] = BAR_FONT[line ? 'line' : 'full'];
    if (this.labelCtx === undefined) {
      try { this.labelCtx = this.doc.createElement('canvas').getContext('2d'); } catch { this.labelCtx = null; }
    }
    const ctx = this.labelCtx;
    if (!ctx) return text.length * 6.5 + pad;
    ctx.font = font;
    return ctx.measureText(text).width + pad;
  }

  /**
   * The card itself, or something in it, is covered for its words (not a picture covered by the picture rules). A reply nested
   * inside it (Reddit, YouTube) is a card of its own: its cover says nothing about this card.
   */
  /** A picture cover on a self-starting player: the picture rules', or the one it takes from the words beside it. Not a cover for its own words. */
  private coversPlayer(h: Element): boolean {
    if (!this.heroOf(h) || !h.querySelector('video') || !h.hasAttribute('data-gsb')) return false;
    const why = h.getAttribute('data-gsb-why');
    return why === 'near-game' || why === 'media' || this.playerCovers.has(h);
  }

  /** The self-starting player's box around `el` (Adapter.playerCards). */
  private heroOf(el: Element): Element | null {
    return this.opts.playerCards ? el.closest(this.opts.playerCards) : null;
  }

  /** The video of a self-starting player, when words just covered beside it (`covered`) leave it in view. Words laid over the player itself
   *  keep their own cover and bring none to the video: a cover around both would show both with one press. */
  private heroPlayer(covered: Element): Element | null {
    const video = this.heroOf(covered)?.querySelector('video');
    if (!video || covered.contains(video) || video.closest('[data-gsb]') || covered.closest('.html5-video-player')) return null;
    return video;
  }

  /** The words beside the player in its box (its title and description), read far past a post's length: the player's own layers are left out. */
  private heroText(hero: Element): string {
    let out = '';
    for (const c of hero.children) if (!c.matches('video') && !c.querySelector('video')) out += ` ${this.textOf(c, 20_000)} ${this.unseenText(c)}`;
    return out;
  }

  private wordsCovered(card: Element): boolean {
    for (const c of [card, ...card.querySelectorAll('[data-gsb]')]) {
      // A nameplate covered for its own strong name (checkNameplate) says nothing about the card's words or its pictures.
      if (c.hasAttribute('data-gsb-name')) continue;
      const why = c.getAttribute('data-gsb-why');
      if (why && why !== 'near-game' && why !== 'media' && (c === card || c.closest(this.opts.containers!) === card)) return true;
    }
    return false;
  }

  /** The pictures and videos in a box: its own, those inside open shadow roots in it, and pictures drawn only as a background. */
  private mediaIn(box: Element): Element[] {
    const inShadows = [...box.querySelectorAll('*')].flatMap((e) => (e.shadowRoot ? [...e.shadowRoot.querySelectorAll('img, video')] : []));
    return [...box.querySelectorAll('img, video'), ...inShadows, ...this.bgPictures(box), ...this.thumbBoxes(box)];
  }

  /**
   * Elements a site rule names as a post's picture that are not <img> or <video> themselves: a component that draws its picture
   * in a closed shadow root (Reddit's faceplate-img). They are covered as a whole.
   */
  private thumbBoxes(root: ParentNode): Element[] {
    const sel = this.opts.thumbs;
    if (!sel) return [];
    try {
      const all = [...(root.nodeType === 1 && (root as Element).matches(sel) ? [root as Element] : []), ...(root.querySelectorAll?.(sel) ?? [])];
      return all.filter((e) => !e.matches('img, video'));
    } catch {
      return [];
    }
  }

  /** Gives a label its reveal behaviour: one click, a second click to confirm, or shown while held down. */
  private wireReveal(el: Element, bar: HTMLElement, text: string): void {
    const mode = this.opts.revealMode ?? 'click';
    const hold = mode === 'hold' && this.opts.hideMode === 'blur';
    // The label is a button and reads the reason; what a click does is in its accessible name (and the eye button's pill).
    const full = `${text} (${hold ? 'hold to peek' : 'click to show'})`;
    // In hold mode the hint stays in the visible text: a click does nothing there, and nobody would know to hold.
    bar.textContent = hold ? full : text;
    bar.setAttribute('aria-label', full);
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    // What the bar does for each event (guardBars hands it the events before the page sees them).
    const acts: Record<string, (e: Event) => void> = {};
    const on = (type: string, fn: (e: Event) => void) => { acts[type] = fn; bar.addEventListener(type, fn); };
    BAR_ACTS.set(bar, acts);
    guardBars(this.doc);
    if (hold) {
      // The covers whose bars sit under this one are peeked with it (stackBars).
      // The group peeked is the one ended, even if the groups change while it is held.
      let peeked: Element[] = [];
      const show = (e: Event) => { stop(e); if (!el.hasAttribute('data-gsb-peek')) { peeked = this.withPost(el); for (const g of peeked) g.setAttribute('data-gsb-peek', ''); syncReaders(this.doc); } };
      const hide = () => {
        if (!peeked.length) return;
        const group = peeked;
        peeked = [];
        for (const g of group) g.removeAttribute('data-gsb-peek');
        syncReaders(this.doc);
        for (const g of group) this.pausedWhileCovered(g);
      };
      on('pointerdown', show);
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) on(ev, hide);
      on('click', stop);
      // Keyboard: the key has to be held, so Enter or Space shows it until the key is released.
      on('keydown', (e) => { if (isActKey(e)) show(e); });
      on('keyup', hide);
      return;
    }
    let armed = false;
    on('click', (e) => {
      stop(e);
      if (mode === 'twice' && !armed) {
        armed = true;
        bar.textContent = 'Click again to show';
        bar.setAttribute('aria-label', 'Click again to show');
        setTimeout(() => {
          armed = false;
          // What the bar is now (it may have gone short while waiting): its short reason or its full label, the tag where it was drawn.
          const base = this.barBase.get(bar) ?? text;
          const isShort = bar.hasAttribute('data-gsb-short');
          bar.textContent = isShort ? this.barShort.get(bar) ?? shortReason(base) : this.barName.get(bar) ?? text;
          bar.setAttribute('aria-label', `${this.tagged(bar, isShort ? shortReason(base) : base)} (click to show)`);
        }, 4000);
        return;
      }
      this.showPress(el);
    });
  }

  /** The person showed `el` (its label, or the player's play button). */
  private showPress(el: Element): void {
    // A nameplate's own label shows that nameplate only: not the words, pictures or other covers of its post or comment.
    if (el.hasAttribute('data-gsb-name')) {
      this.reveal(el);
      syncReaders(this.doc);
      return;
    }
    // The covers whose bars sit under this one are shown with it (stackBars), and so is every other cover in the same post: one press shows the post.
    // (0.1.10: not for a comment's own cover inside the main post of ownMain: the post found for it is the main post, which stays covered.)
    const post = this.ownComment(el) ? null : this.shownPost(el);
    const shown = this.withPost(el);
    for (const g of shown) this.reveal(g);
    // A post the person showed stays shown: a picture that arrives in it later (a gallery slide, a late image) is not covered again.
    if (post) { this.markShown(post); this.markShownId(post); }
    // ...and so does each picture the press showed where the site's viewer opens it (0.1.10): kept by its own id (see shownPicture).
    this.markShownPictures(shown, post);
    syncReaders(this.doc);
  }

  /**
   * The pictures the person just showed (those under the covers lifted by the press, `covers`), by their own id (pictureKey), on the shown
   * list with the posts' ids. Not a picture still under a cover after the press (a comment's own, which the press leaves), not one in a card
   * nested in the post (a comment, a reply: a post of its own), and never an avatar (small, round, or named as a profile picture).
   */
  private markShownPictures(covers: Element[], post: Element | null): void {
    const cards = this.opts.containers;
    for (const g of covers) {
      for (const m of g.localName === 'img' ? [g] : g.querySelectorAll('img')) {
        if (m.closest('[data-gsb], [data-gsb-under]')) continue;
        const card = post && cards ? this.cardAround(m) : null;
        if (card && this.postOf(card) !== post) continue;
        const w = Number(m.getAttribute('width')) || (m as HTMLElement).offsetWidth;
        const named = `${m.getAttribute('alt') ?? ''} ${m.closest('a')?.getAttribute('aria-label') ?? ''}`;
        if (w < 100 || /avatar|profile/i.test(named) || m.closest('[data-testid*="avatar" i]') || this.avatar(m, m) || this.roundPicture(m)) continue;
        const k = pictureKey(m.getAttribute('src')) ?? pictureKey((m as HTMLImageElement).currentSrc);
        if (k !== null) this.revealedThreads.add(k);
      }
    }
  }

  /**
   * A picture the person showed in a post, opened in the site's viewer (Bluesky's lightbox, X's photo viewer): the same picture by its own id
   * (pictureKey), outside every post or in a dialog. Never a picture in another post (a quote of it there goes by that post's own rules), and
   * never by its author: only the exact picture.
   */
  private shownPicture(el: Element, at: Element): boolean {
    if (el.localName !== 'img' || this.revealedThreads.size === 0) return false;
    // (Card and dialog looked up through shadow hosts: a picture kept as itself in a player's shadow root.)
    if (this.opts.containers && this.cardAround(at) && !this.closestAcross(at, '[role="dialog"], [aria-modal="true"], dialog')) return false;
    const k = pictureKey(el.getAttribute('src')) ?? pictureKey((el as HTMLImageElement).currentSrc);
    return k !== null && this.revealedThreads.has(k);
  }

  /**
   * The page's own title while the tab shows our label instead (content.ts swaps a title that gives something away): the page
   * judge reads it, so a page whose title was its only sign of the game stays about the game. Only while the tab still shows that
   * label: a page that moved on (a single-page site) and set its own title is judged by that one.
   */
  private realTitle: { title: string; label: string } | null = null;
  setRealTitle(title: string | null, label: string | null): void {
    this.realTitle = title !== null && label !== null ? { title, label } : null;
  }

  /** How a piece of text outside the page body (the tab title) would be judged here, with this page's context. */
  judgeText(text: string): MatchResult | null {
    return this.matcher.match(text, this.pageContext);
  }

  /**
   * The covers of the same post as this one (not those of a comment or reply inside it, which are posts of their own). A press shows the
   * whole post: a post with two covered pictures, or a covered title and a covered picture, opens with one press.
   */
  /** Cards the person showed, each with what it held then (its first link): a site that reuses the element for other content (YouTube's tiles) has it judged again. */
  private shownPosts = new WeakMap<Element, string>();
  private postSig(p: Element): string {
    // A thread-page card (Instagram's live post block): also the thread, as the next post by the same author (its first link the author's)
    // comes in the same element.
    const href = p.querySelector('a[href]')?.getAttribute('href') ?? '';
    return this.opts.threadCards && p.matches(this.opts.threadCards) ? `${href} ${this.threadKey() ?? ''}` : href;
  }
  private markShown(p: Element): void {
    this.shownPosts.set(p, this.postSig(p));
  }
  private isShown(p: Element): boolean {
    const sig = this.shownPosts.get(p);
    if (sig === undefined) return false;
    if (sig === this.postSig(p)) return true;
    this.shownPosts.delete(p);
    return false;
  }

  private samePost(el: Element): Element[] {
    const cards = this.opts.containers;
    // Parts of a dialog or viewer are shown one by one (a viewer's next photo is judged on its own), but a carousel's slides are the post's.
    const post = this.shownPost(el);
    if (!post) return [];
    // In a dialog only the other slides go with it (a comment there need not be a card of its own).
    const dialog = !!this.closestAcross(el, '[role="dialog"]');
    // (Through shadow hosts: a picture kept as itself in a player's shadow root is the post's too, see cardAround.)
    const of = (h: Element) => { const l = this.lightHost(h); const c = this.cardAround(l); return c && (!dialog || this.closestAcross(l, this.opts.slides!)) ? this.postOf(c) : null; };
    const out: Element[] = [];
    // (0.1.8: not a comment's own cover inside the main post of ownMain, see ownComment; and a press on one shows that comment only: the
    // post found for a comment that is no card is the main post.)
    if (this.ownComment(el)) return out;
    for (const h of this.hidden.keys()) if (h !== el && h.isConnected && of(h) === post && !this.revealed.has(h) && !this.ownComment(h)) out.push(h);
    return out;
  }

  /** The cover, the covers whose bars sit under its bar, and the other covers of its post. */
  private withPost(el: Element): Element[] {
    return [...new Set([...this.groupOf(el), ...this.samePost(el)])];
  }

  /** Picture covers (near the game, media) the person showed. The picture stays shown; words that arrive inside are judged on their own. */
  private shownPictureCovers = new WeakSet<Element>();
  /** The covers put on a self-starting player (Adapter.playerCards) because of the words beside it: picture covers for the person's press. */
  private playerCovers = new WeakSet<Element>();

  reveal(el: Element): void {
    // The dialogs that are covered now (one judged clean, or shown, is not marked shown for a cover of its own inside it).
    const was = [...this.dialogSrc.keys()].filter((d) => d !== el && d.contains(el) && this.covered(d));
    const view = this.viewerOf(el);
    const viewCovered = !!view && this.covered(view);
    // A picture cover (near the game, or a media cover) the person shows: new words arriving in it are still read (see skip).
    const why = el.getAttribute('data-gsb-why');
    if (why === 'near-game' || why === 'media' || this.playerCovers.has(el)) this.shownPictureCovers.add(el);
    else this.shownPictureCovers.delete(el);
    this.uncoverEl(el);
    this.noteChatRow(el, true);
    el.setAttribute('data-gsb-revealed', '');
    this.revealed.add(el);
    // Shown: its media get back the sound and play this extension took (a page about the game mutes them all, not only under
    // covers), so a shown video is heard. One under a cover of its own inside stays held.
    giveBack(this.coveredMedia(el).filter((m) => !underCover(m)));
    // Showing a part of a dialog shows the dialog: what lands in it later is not covered again.
    const group = this.dialogOf.get(el);
    for (const [d, src] of this.dialogSrc) if (src.set === group || was.includes(d)) this.revealed.add(d);
    // The same for a viewer whose covers were made one by one.
    if (view && viewCovered && !this.dialogSrc.has(view)) { this.viewerShown.add(view); this.viewerList.add(view); }
    // A thread that had to stay hidden whole kept its replies unread. Shown, they are judged one by one.
    if (this.flagged && el.matches(this.opts.threads!)) {
      el.querySelectorAll(this.opts.threads!).forEach((r) => { if (this.replyUnder(el, r) === r) this.scan(r); });
    }
    // 0.1.8: the same for the comments inside the main post of ownMain (they were unread if it had to be covered whole).
    else if (this.ownMain(el)) el.querySelectorAll(this.opts.commentsInside!).forEach((r) => { if (this.replyUnder(el, r) === r && !this.hidden.has(r)) this.scan(r); });
    // ...or a cover inside it while its replies are its replies (ownReplies: a picture of it, see holdsPictureCover), once none of its covers
    // that hold them is left (another picture still covered keeps them, as for a comment: underOwnThread): that ends them (F2).
    const ctxShown = this.ctxKey !== null && this.ctxKey === this.threadKey() && !!this.mc?.el && !this.hidden.has(this.mc.el) && !this.holdsPictureCover(this.mc.el);
    if (this.opts.main && this.mc?.el && (this.mc.el === el || ((this.coverKey !== null || ctxShown) && this.mc.el.contains(el)))) {
      const k = this.threadKey();
      // Facebook: only a press on the post's own cover marks it shown; a press on its picture shows the comments, and a later cover of the
      // post itself (its words, once "See more" opens them) still counts.
      if (k !== null && !this.opts.replies) this.revealedThreads.add(k);
      else if (k !== null && this.mc.el === el) this.shownMain = { el, key: k, dialog: !!el.closest('[role="dialog"]') };
      this.uncover();
    }
    if (this.hoverCard) this.markHover();
  }

  /**
   * Media already playing under a cover made by this scan (a post covered for its words) is stopped and quieted too. A fresh load
   * gets this from the play event that comes after the cover; a video given back its play when hiding was off sends none.
   */
  holdPlaying(): void {
    this.listenForPlay(this.doc); // that play event: heard even when no cover held a playing video yet
    for (const el of [...this.hidden.keys()]) if (this.coveredMedia(el).some((m) => !m.paused)) this.pausedWhileCovered(el);
  }

  revealAll(): void {
    // Showing a thread or a main post judges what it hid, which can hide more. Go again until nothing is left.
    for (let round = 0; this.hidden.size && round < 10; round++) {
      for (const el of [...this.hidden.keys()]) this.reveal(el);
    }
    syncReaders(this.doc);
  }

  /** Undo everything (used before rescanning with new settings). */
  /** Remove mode: the line standing in for each area it emptied, and its state (removed-areas.ts). Nothing of it outlives the page. */
  private areaLines = new Map<Element, { line: HTMLElement; state: AreaState; units: Element[] }>();
  /** Posts removed or shown again since the last look: only their areas, and the lines already there, are looked at (0.1.10 review: a look
   * per cover over every removed post stalled a feed loading 400 posts). */
  private areaDirty = new Set<Element>();
  private areaTimer: ReturnType<typeof setTimeout> | null = null;
  private areaFirst = 0;
  private queueAreas(el?: Element): void {
    if (el) this.areaDirty.add(el);
    // One look once the covers settle (a feed covers in many tasks as it loads), and at the latest a second after the first call.
    const now = Date.now();
    if (this.areaTimer === null) this.areaFirst = now;
    else if (now - this.areaFirst < 1000) clearTimeout(this.areaTimer);
    else return;
    this.areaTimer = setTimeout(() => { this.areaTimer = null; this.syncAreas(); }, 150);
  }
  /** One line per area whose posts are all removed, in the flow just before it; gone when a post of it shows again. */
  private syncAreas(): void {
    const units = this.opts.containers;
    const dirty = [...this.areaDirty];
    this.areaDirty.clear();
    if (this.opts.hideMode !== 'remove' || !units) return;
    const removed = (u: Element) => u.getAttribute('data-gsb') === 'remove' && !this.revealed.has(u);
    const stop = (e: Element) => e === this.doc.body || e === this.doc.documentElement;
    const find = new AreaFinder(units, removed, stop);
    const now = new Map<Element, Element[]>();
    const look = (el: Element) => {
      if (!el.isConnected || !removed(el)) return;
      for (const a of now.keys()) if (a.contains(el)) return;
      if (!el.matches(units)) return;
      const a = find.area(el);
      if (a) now.set(a.area, a.units);
    };
    for (const el of dirty) look(el);
    // Each line already there: looked at again through one of its posts still removed (its area may have grown, or a post come back).
    for (const rec of this.areaLines.values()) if (rec.state === 'removed') { const one = rec.units.find((u) => u.isConnected && removed(u)); if (one) look(one); }
    for (const [area, rec] of this.areaLines) if (rec.state === 'removed' && !now.has(area)) { rec.line.remove(); this.areaLines.delete(area); }
    for (const [area, list] of now) {
      const rec = this.areaLines.get(area);
      if (rec?.state === 'shownThisVisit') continue;
      const line = rec?.line ?? this.areaLine(area);
      line.textContent = TEXT.removedHere(list.length);
      if (line.nextElementSibling !== area) area.before(line);
      this.areaLines.set(area, { line, state: 'removed', units: list });
    }
  }
  private areaLine(area: Element): HTMLElement {
    const b = this.doc.createElement('button');
    b.type = 'button';
    b.className = 'gsb-bar gsb-area';
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rec = this.areaLines.get(area);
      const next = rec ? areaStep(rec.state, 'press') : null;
      if (!rec || !next) return;
      rec.state = next;
      rec.line.remove();
      // Shown for this visit only: the press is not kept anywhere, so a reload removes them again.
      for (const u of rec.units) if (u.isConnected && this.hidden.has(u)) this.reveal(u);
      syncReaders(this.doc);
    });
    return b;
  }

  clear(): void {
    window.clearTimeout(this.heavyTimer);
    this.heavyTimer = 0;
    // The bars of open top-layer elements go with this scan (the closing syncReaders takes them off), and so do the looks asked for to
    // make them again (the next scan asks for its own).
    if (topMaker === this) topMaker = null;
    for (const r of TOP_REMADE.values()) {
      window.clearTimeout(r.timer);
      r.timer = undefined;
    }
    for (const t of this.doc.querySelectorAll('.gsb-tip')) t.remove();
    for (const { line } of this.areaLines.values()) line.remove();
    this.areaLines.clear();
    this.stacked.clear();
    this.probeBars.clear();
    this.unfinished.clear();
    this.dialogSets.clear();
    this.dialogSrc.clear();
    this.viewerList.clear();
    if (!this.opts.keepRevealed) { this.viewerShown = new WeakSet(); this.shownPosts = new WeakMap(); }
    // The play listeners of this run end with it (a restart would otherwise stack another set on each video).
    this.playAbort.abort();
    this.playAbort = new AbortController();
    this.hoverOn = false;
    this.hoverCard = null;
    this.doc.documentElement.removeAttribute(HOVER_ATTR);
    this.durationWatched = new WeakSet();
    this.playListening = false;
    this.listenedRoots = new WeakSet();
    this.repauses = new WeakMap();
    this.styleWatch?.disconnect();
    for (const [el, bar] of this.hidden) {
      this.releaseMedia(el);
      // Held through a restart (content.ts holdCovers): the filter stays off; the hold's release gives it back if nothing covers it again.
      if (!el.hasAttribute('data-gsb-hold')) giveBackFilter(el);
      el.removeAttribute('data-gsb');
      this.clearKeep(el);
      el.removeAttribute('data-gsb-why');
      el.removeAttribute('data-gsb-source');
      bar?.remove();
    }
    this.hidden.clear();
    this.marks.clear();
    this.strip();
    this.mc = null;
    this.anchor = null;
    if (!this.opts.shownThreads) this.revealedThreads.clear();
    this.shownMain = null;
    this.sizes?.disconnect();
    this.unlaid?.disconnect();
    this.unlaidSet.clear();
    this.underHold.clear();
    this.coveredUnderHold.clear();
    if (this.refitOn) this.doc.removeEventListener('scroll', this.onScroll, { capture: true });
    this.refitOn = false;
    this.barOver.clear();
    this.undecided.clear();
    this.undefinedHosts.clear();
    // Marks inside shadow roots too: the root's own copy of the cover style would keep them covered.
    for (const r of [this.doc, ...shadowRoots()]) {
      r.querySelectorAll('[data-gsb-in], [data-gsb-own]').forEach((e) => (e.removeAttribute('data-gsb-in'), e.removeAttribute('data-gsb-own')));
      r.querySelectorAll('[data-gsb-peek]').forEach((e) => e.removeAttribute('data-gsb-peek'));
      // Items the user already showed stay shown across a restart when the caller keeps that set.
      if (!this.opts.keepRevealed) r.querySelectorAll('[data-gsb-revealed]').forEach((e) => e.removeAttribute('data-gsb-revealed'));
    }
    if (!this.opts.keepRevealed) this.revealed = new WeakSet();
    this.rejudged = new WeakMap();
    this.rejudgeRuns = new WeakMap();
    this.rejudgeGen++;
    syncReaders(this.doc);
  }

  /**
   * Drop bookkeeping for elements removed from the page, and keep every label right in front of its item.
   * Sites move and replace cards after they are hidden (YouTube does), which would leave a label behind.
   */
  prune(): void {
    this.releaseStrayMedia();
    // Custom elements in covers waiting for a root (lateRoots) that left the page.
    for (const h of LATE_HOSTS) if (!h.isConnected) LATE_HOSTS.delete(h);
    // Pictures watched for their first size that left the page without one.
    for (const el of this.unlaidSet) if (!el.isConnected) { this.unlaid?.unobserve(el); this.unlaidSet.delete(el); }
    const mine = new Set<Element>();
    for (const [el, bar] of this.hidden) {
      if (!el.isConnected) {
        // Sites put the same node back later (virtual lists): it must come back clean to be judged again.
        this.uncoverEl(el, bar);
        // ...and what was read in it goes too (joined text, the game-plus-spoiler-word check, the post verdict), or the same text
        // put back would be skipped as already read.
        for (const b of [el, ...el.querySelectorAll('*')]) {
          this.joined.delete(b);
          this.joinedPass.delete(b);
          this.spoilTried.delete(b);
          this.spoilPass.delete(b);
          this.about.delete(b);
        }
        continue;
      }
      if (!bar) continue;
      mine.add(bar);
      if (!this.barPlaced(el, bar)) this.placeBar(el, bar);
    }
    // Covered dialogs gone from the page, and their parts.
    for (const [d, src] of this.dialogSrc) {
      for (const m of src.set) if (!m.isConnected) src.set.delete(m);
      if (!d.isConnected) this.dialogSrc.delete(d);
    }
    for (const set of this.dialogSets) if (!set.size) this.dialogSets.delete(set);
    for (const b of this.doc.querySelectorAll('.gsb-bar')) if (!mine.has(b) && !b.classList.contains('gsb-area') && !b.classList.contains('gsb-top')) b.remove();
    // A unit can move without a size change (something loads above it): bars lying over their units look again, and so do the
    // dialog bars (the page's own controls may have come up over one without a scroll or a resize).
    for (const [b, e] of this.probeBars) if (!b.isConnected || !e.isConnected) this.probeBars.delete(b);
    for (const d of this.viewerList) if (!d.isConnected) this.viewerList.delete(d);
    if (this.probeBars.size) this.spotKey = new WeakMap();
    this.checkLeads();
    // A covered dialog whose shown bar could not be put anywhere clear: the controls over another part may have moved, so the lead is chosen again.
    for (const [b, e] of this.probeBars) {
      if (this.blocked.has(b) && !b.hasAttribute('data-gsb-stacked') && this.groupKey(e)) { this.scheduleStack(); break; }
    }
    if (this.barOver.size || this.probeBars.size) this.queueRefit();
    if (this.opts.main) this.syncCover(this.doc);
  }

  /**
   * The page or another extension took our stylesheet out or emptied it, or stripped the cover mark from something we hide
   * (cleanup scripts, head rewrites): put them back. Only what is missing is written, so a page left alone sees no change. Called
   * about once a second (content.ts), never in a loop with the page.
   */
  repair(): void {
    const css = cssFor(this.opts.blur, this.opts.playerLayers);
    let st = this.doc.getElementById(STYLE_ID);
    if (!st) {
      st = this.doc.createElement('style');
      st.id = STYLE_ID;
      (this.doc.head ?? this.doc.documentElement).append(st);
    }
    if (st.textContent !== css) st.textContent = css;
    let fixed = this.trailerWait.size ? this.recheckTrailers() : false;
    for (const el of this.hidden.keys()) {
      if (!el.isConnected || this.revealed.has(el) || el.hasAttribute('data-gsb')) continue;
      el.setAttribute('data-gsb', el.hasAttribute('data-gsb-name') && this.opts.hideMode === 'blur' ? 'collapse' : this.opts.hideMode);
      // Its reason too, so a cover put on because of the page still comes off when the page stops being about the game.
      const why = this.whyOf.get(el);
      if (why && !el.hasAttribute('data-gsb-why')) el.setAttribute('data-gsb-why', why);
      const source = this.sourceOf.get(el);
      if (source && !el.hasAttribute('data-gsb-source')) el.setAttribute('data-gsb-source', source);
      this.changes++;
      fixed = true;
    }
    // Screen readers are told again what is hidden.
    if (fixed) syncReaders(this.doc);
  }
  /** Why each item was hidden, kept apart from the page so a stripped mark can be put back with its reason (repair). */
  private whyOf = new WeakMap<Element, Why>();
  /** The source of each cover that has one (data-gsb-source), to put back like whyOf. */
  private sourceOf = new WeakMap<Element, Source>();
}

/**
 * A chat emote is a small picture whose description is just the emote's name ("KEKW", "W").
 * That name is not something anyone wrote, so it must never count as a word.
 */
function isEmote(el: Element): boolean {
  return el.hasAttribute('data-emote-name') || el.hasAttribute('data-emote-id') || !!el.closest('[class*="emote" i]');
}

function safe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** A community, user, wiki or one-part account link's path as words ("/r/Some_Sub/" -> "r Some Sub"); '' for any other link. */
function linkPath(href: string): string {
  // Cheap first: only an address whose path has one part, or two under r/, u/, user/ or wiki/, is parsed.
  if (!/^(?:[a-z][a-z0-9+.-]*:\/\/[^/?#]*)?\/(?:(?:r|u|user|wiki)\/)?[^/?#]+\/?(?:[?#]|$)/i.test(href)) return '';
  let path: string;
  try {
    path = new URL(href, 'https://link.invalid/').pathname;
  } catch {
    return '';
  }
  if (!/^\/(?:(?:r|u|user|wiki)\/[^/]+\/?|[^/]+\/?)$/i.test(path)) return '';
  return safe(path).replace(/[/_+-]+/g, ' ').trim();
}

/**
 * A picture's own id in its address, the same at every size the site serves it (a feed's thumbnail, the viewer's full size): Bluesky's blob
 * (cdn.bsky.app/img/<size>/plain/<account>/<blob>), X's media id (pbs.twimg.com/media/<id>), Instagram's file name on its picture hosts.
 * Null for any other address: only these are matched (see shownPicture), never an author or a post. The key has a space, which no
 * threadKey has (they come from an address path), so both live in one set.
 */
export function pictureKey(src: string | null | undefined): string | null {
  if (!src) return null;
  const m = /^https:\/\/cdn\.bsky\.app\/img\/[\w-]+\/plain\/([^/?#]+\/[^/?#@]+)/.exec(src)
    ?? /^https:\/\/pbs\.twimg\.com\/media\/([\w-]+)/.exec(src)
    ?? /^https:\/\/[\w.-]+\.(?:cdninstagram\.com|fbcdn\.net)\/[^?#]*\/(\d+_\d+_\d+_n\.\w+)(?:[?#]|$)/.exec(src);
  return m ? `pic ${m[1]}` : null;
}
