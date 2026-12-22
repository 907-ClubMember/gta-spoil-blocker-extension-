// This extension's own release notes on GitHub are never covered: their text is checked by the publish checks before it goes up,
// and someone reading what changed should see it. Built in, not a setting. Only the releases list of this repo and everything
// below it (a release's page, its parts); its issues, pulls, discussions and every other page, other repos and other hosts are read as usual. GitHub paths are not
// case-sensitive; the query and hash do not matter. The port is not looked at (only GitHub serves github.com; tests serve it locally).
const OWN_RELEASES = /^\/907-clubmember\/gta-spoil-blocker-extension-\/releases(\/.*)?$/;

export function ownReleasesPage(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return u.protocol === 'https:' && u.hostname === 'github.com' && !u.username && !u.password && OWN_RELEASES.test(u.pathname.toLowerCase());
}
