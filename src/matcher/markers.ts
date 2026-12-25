/** Ways people write a game's name, made from its full title. Pure: types only. */
import type { Term } from '../types';

const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'];
const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/**
 * "Zorb Test Game IX" or "Zorb Test Game 9" gives the full title and the initials, each with the
 * number as roman numeral, digits and (1 to 10) word. Never the bare initials or bare title: too broad.
 * A title with no trailing number gives just the lower-cased title.
 */
export function markerForms(title: string): string[] {
  const clean = title.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!clean) return [];
  const parts = clean.split(' ');
  const last = parts[parts.length - 1]!;
  let n = 0;
  if (/^\d{1,4}$/.test(last)) n = Number(last);
  else if (ROMAN.indexOf(last) > 0 && /^[IVX]+$/.test(title.trim().split(/\s+/).pop()!)) n = ROMAN.indexOf(last);
  if (parts.length < 2 || n < 1) return [clean];

  const base = parts.slice(0, -1).join(' ');
  const forms = [String(n)];
  if (n <= 20) forms.push(ROMAN[n]!);
  if (n <= 10) forms.push(WORDS[n]!);
  const out = new Set<string>();
  for (const f of forms) out.add(`${base} ${f}`);

  const words = parts.slice(0, -1).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
  const initials = words.map((w) => [...w][0]).join('');
  if (words.length >= 2) {
    for (const f of forms) {
      out.add(`${initials} ${f}`);
      if (f !== WORDS[n]) out.add(`${initials}${f}`);
    }
  }
  return [...out];
}

/** Titles of the series' other games that carry no number, as they could reach the list as a name of this one. */
const OTHER_TITLES = new Set([
  'the ballad of gay tony', 'the lost and damned', 'episodes from liberty city', 'liberty city stories', 'vice city stories', 'chinatown wars',
]);

/** Another numbered game of the series ("GTA IV", "Grand Theft Auto 5"): any number but this game's. */
function otherGame(name: string): boolean {
  const n = name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (OTHER_TITLES.has(n)) return true;
  const m = /^(?:gta|grand theft auto) ?(\d+|[ivx]+|[a-z]+)$/.exec(n);
  if (!m) return false;
  const at = /^\d+$/.test(m[1]!) ? Number(m[1]) : Math.max(ROMAN.indexOf(m[1]!), WORDS.indexOf(m[1]!));
  return at > 0 && at !== 6;
}

/**
 * The list with the game's own names put right. Another game's title listed as a name of this one is left out: a post or page about
 * that game would count as about this one. Each name left gives its other usual spellings (markerForms: "six" beside "6" and "VI"),
 * so a post that writes the number as a word is about the game too.
 */
export function gameMarkers(terms: readonly Term[]): Term[] {
  const isName = (t: Term) => t.s === 'context' && t.c === 'story';
  const kept = terms.filter((t) => !(isName(t) && otherGame(t.t)));
  const have = new Set(kept.filter(isName).map((t) => t.t.toLowerCase()));
  const out = [...kept];
  for (const t of kept) {
    if (!isName(t)) continue;
    for (const form of markerForms(t.t)) {
      if (have.has(form)) continue;
      have.add(form);
      out.push({ ...t, t: form });
    }
  }
  return out;
}
