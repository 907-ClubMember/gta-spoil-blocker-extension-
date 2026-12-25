// Every name here is invented except the game's own titles: a test never holds a listed name.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shapeTerms } from '../src/levels';
import { Matcher } from '../src/matcher';
import { gameMarkers } from '../src/matcher/markers';
import { DEFAULT_SETTINGS } from '../src/settings';
import { CATEGORIES, type Term } from '../src/types';

const name = (t: string): Term => ({ t, c: 'story', s: 'context', k: 'setting' });
const TERMS: Term[] = [
  ...['Grand Theft Auto 6', 'Grand Theft Auto VI', 'GTA 6', 'GTA VI', 'GTA6', 'Grand Theft Auto IV', 'The Ballad of Gay Tony'].map(name),
  { t: 'Zorblax', c: 'characters', s: 'weak', k: 'cast' },
];
const matcher = new Matcher({
  terms: shapeTerms(TERMS, DEFAULT_SETTINGS),
  strictness: 'medium',
  categories: new Set(CATEGORIES.filter((c) => DEFAULT_SETTINGS.categories[c])),
  allowWords: [],
  customWords: [],
  allowTrailers: true,
});

test('the number written as a word names the game', () => {
  for (const t of ['GTA Six', 'gta six', 'Grand Theft Auto Six']) {
    assert.equal(matcher.namesGame(t), true, t);
    assert.ok(matcher.match(`${t}: Zorblax is great`), t);
  }
});

test("another game's title is no name of this one", () => {
  for (const t of ['Grand Theft Auto IV', 'GTA IV', 'GTA 5', 'The Ballad of Gay Tony']) {
    assert.equal(matcher.namesGame(t), false, t);
    assert.equal(matcher.match(`${t}: Zorblax is great`), null, t);
  }
  const left = gameMarkers(TERMS).map((t) => t.t);
  assert.ok(!left.includes('Grand Theft Auto IV') && left.includes('GTA VI') && left.includes('Zorblax'));
});

test('an unknown marker on the list is kept', () => {
  assert.ok(gameMarkers([name('Zorb Test Game IX')]).some((t) => t.t === 'Zorb Test Game IX'));
});

test('lower-case hashtags are split only at a word that matters', () => {
  for (const t of ['#gtaviending', '#gtavispoilers', '#gtavileaks', '#zorblaxgtavi']) assert.equal(matcher.namesGame(t), true, t);
  for (const t of ['gtavista', '#gtavibes', 'gtavi2k']) assert.equal(matcher.namesGame(t), false, t);
  assert.ok(matcher.inspect('#gtaviending').spoil.has('story'));
});

test('more ways to say how the story ends', () => {
  for (const t of ['GTA 6 epilogue', 'GTA 6 post-credits scene', 'GTA 6: how it ends']) assert.ok(matcher.inspect(t).spoil.has('story'), t);
  for (const t of ['GTA 6 price announced', 'no GTA 6 spoilers please']) assert.equal(matcher.inspect(t).spoil.size, 0, t);
});
