/**
 * One sentence of a prose block, wrapped in an element of ours so it can be covered alone and the rest of the paragraph stays readable
 * (an article about the game, see story-article.ts). Only text nodes are ever split; a sentence that starts or ends inside one of the
 * page's own elements is not wrapped (the caller covers the whole block).
 */

export const SENTENCE_ATTR = 'data-gsb-sentence';
/** The prose blocks of an article that are covered sentence by sentence. A list item or a table cell is an item: covered whole. */
export const PROSE = 'p, blockquote, dd, figcaption';

export interface Sentence { start: number; end: number; text: string }

/** Our own labels and buttons inside a block are not its text. */
const OURS = '.gsb-bar, .gsb-tip, .gsb-change';
/** Footnote marks ("[3]"): left out of the sentence boundaries (a mark right after a full stop would be cut in two). */
const FOOTNOTE = 'sup.reference, sup.noprint';
/** A segment that ends like this was cut at an abbreviation or an initial: the next one belongs to it. */
const CUT_SHORT = /(?:^|[\s(])(?:\p{Lu}|Mr|Mrs|Ms|Dr|St|Sr|Jr|Lt|Sgt|Mt|vs|etc|No|Vol|Inc|Co|Corp|Ltd|e\.g|i\.e|U\.S|U\.K)\.\s*$/u;

function textNodes(block: Element): Text[] {
  const out: Text[] = [];
  const walker = block.ownerDocument.createTreeWalker(block, 4 /* SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest(OURS)) out.push(n as Text);
  return out;
}

const lengthOf = (n: Node): number => (n.nodeType === 3 ? n.nodeValue!.length : textNodes(n as Element).reduce((a, t) => a + t.data.length, 0));

/** The sentences of a block, as offsets into its text. */
export function sentences(block: Element): Sentence[] {
  let text = '';
  let marks = '';
  for (const t of textNodes(block)) {
    text += t.data;
    marks += t.parentElement?.closest(FOOTNOTE) ? ' '.repeat(t.data.length) : t.data;
  }
  const out: Sentence[] = [];
  let from = 0;
  let held = '';
  const push = (to: number) => {
    const lead = marks.slice(from, to).length - marks.slice(from, to).trimStart().length;
    const end = from + marks.slice(from, to).trimEnd().length;
    if (end > from + lead) out.push({ start: from + lead, end, text: text.slice(from + lead, end) });
    from = to;
  };
  const Segmenter = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment(s: string): Iterable<{ segment: string; index: number }> } }).Segmenter;
  if (!Segmenter) return marks.trim() ? [{ start: 0, end: text.length, text }] : [];
  for (const s of new Segmenter(undefined, { granularity: 'sentence' }).segment(marks)) {
    held += s.segment;
    if (CUT_SHORT.test(held)) continue;
    push(s.index + s.segment.length);
    held = '';
  }
  if (from < marks.length) push(marks.length);
  return out;
}

/** Our wrappers already around this stretch of the block's text, or part of it. */
export function wrappersIn(block: Element, s: Sentence): Element[] {
  const out: Element[] = [];
  let at = 0;
  for (const t of textNodes(block)) {
    const end = at + t.data.length;
    if (end > s.start && at < s.end) {
      const w = t.parentElement?.closest(`[${SENTENCE_ATTR}]`);
      if (w && block.contains(w) && !out.includes(w)) out.push(w);
    }
    at = end;
  }
  return out;
}

/**
 * Wraps the sentence's stretch of `block` in a span of ours: the direct children of the block that lie inside it, with the text nodes at
 * its two ends split. null (nothing changed) when an end falls inside one of the page's elements.
 */
export function wrapSentence(block: Element, s: Sentence): Element | null {
  const inside: { node: Node; from: number; to: number }[] = [];
  let at = 0;
  for (const child of [...block.childNodes]) {
    if (child.nodeType === 1 && (child as Element).matches(OURS)) continue;
    const len = child.nodeType === 1 || child.nodeType === 3 ? lengthOf(child) : 0;
    const from = at;
    at += len;
    if (!len || at <= s.start || from >= s.end) continue;
    if (child.nodeType === 1 && (from < s.start || at > s.end)) return null;
    inside.push({ node: child, from, to: at });
  }
  const first = inside[0];
  const last = inside[inside.length - 1];
  if (!first || !last) return null;
  // The end first: splitting at the start would move the end's offsets.
  if (last.to > s.end) (last.node as Text).splitText(s.end - last.from);
  let start = first.node;
  if (first.from < s.start) start = (first.node as Text).splitText(s.start - first.from);
  const end = last === first ? start : last.node;
  const wrap = block.ownerDocument.createElement('span');
  wrap.setAttribute(SENTENCE_ATTR, '');
  block.insertBefore(wrap, start);
  for (let n: Node | null = start; n; ) {
    const next: Node | null = n.nextSibling;
    // A label of ours between two of the page's nodes stays where it is.
    if (!(n.nodeType === 1 && (n as Element).matches(OURS))) wrap.append(n);
    if (n === end) break;
    n = next;
  }
  return wrap;
}
