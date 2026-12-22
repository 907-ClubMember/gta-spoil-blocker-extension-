/**
 * Encyclopedia articles about the game's world whose title does not name the game: they are read as articles about the game too
 * (story-article.ts). Kept as SHA-256 hashes of the normalised title (lowercase, underscores as spaces, no bracketed suffix), because no
 * name from the game is written into this code. To add one: the SHA-256 of its normalised title, as hex.
 */
export const WORLD_TITLES = new Set([
  '18012523a61a9192dab595b2d25aebd77593e70d2edfc550eadfa71e94e45680',
  '80b5dc699e71770f45779c1d648bbe5175cfec0f540c8f68b25f9e20c4548b30',
  'a48c5b9f0a193506dcd5f5c76355b809cd1b76cf157ba6859029e73f7f3334f9',
  'b6d5ee9d665b412e64c30561db421e475917b14c0e4f4e92006a0a315bd61100',
  'bad36c1e116f417a7d08bc4de74d2eba601568f2de3244392da1dc4ff5ab6ada',
]);

/** Only on the English Wikipedia: the same words are other subjects elsewhere. */
const HOSTS = /^en(\.m)?\.wikipedia\.org$/;

export function worldTitle(title: string, host: string): boolean {
  return HOSTS.test(host) && title.length <= 80 && WORLD_TITLES.has(sha256(title.replace(/_/g, ' ').trim().toLowerCase()));
}

// SHA-256 (FIPS 180-4), done here because the page is read at once and the browser's own (crypto.subtle) answers later.
const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const rot = (x: number, n: number) => (x >>> n) | (x << (32 - n));

export function sha256(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const words = new Uint32Array((((bytes.length + 8) >> 6) + 1) * 16);
  bytes.forEach((b, i) => { words[i >> 2]! |= b << (24 - (i % 4) * 8); });
  words[bytes.length >> 2]! |= 0x80 << (24 - (bytes.length % 4) * 8);
  words[words.length - 1] = bytes.length * 8;
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array<number>(64);
  for (let at = 0; at < words.length; at += 16) {
    let [a, b, c, d, e, f, g, h] = H as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = words[at + i]!;
      else {
        const x = w[i - 15]!, y = w[i - 2]!;
        w[i] = (w[i - 16]! + (rot(x, 7) ^ rot(x, 18) ^ (x >>> 3)) + w[i - 7]! + (rot(y, 17) ^ rot(y, 19) ^ (y >>> 10))) | 0;
      }
      const t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => { H[i] = (H[i]! + v) | 0; });
  }
  return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}
