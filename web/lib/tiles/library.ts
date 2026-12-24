import catalogue from "./catalogue.json";
import { checkSong, type Song } from "./song.ts";

export type Entry = {
  id: string; title: string; composer: string; category: string; file: string; seconds: number;
  /** Tiles a second at each level. */
  pace: number[];
  /** The opening of the tune as heights from 0 to 9: the song's picture. */
  shape: string;
  credit: string; licence: string; licenceUrl: string | null; source: string;
};
export const SONGS = catalogue as Entry[];
/** A lively tune everyone knows makes the best first song. */
export const FIRST = SONGS.find((s) => s.id === "joyful-joyful-we-adore-thee") ?? SONGS[0];
export const CATEGORIES = [...new Set(SONGS.map((s) => s.category))];

/** The composer without dates, for lists. */
export const by = (s: Entry) => s.composer.replace(/ \([^)]*\d[^)]*\)/g, "");

const plain = (s: string) => s.normalize("NFD").replace(/[^\p{L}\p{N} ]/gu, "").toLowerCase();
const words = new Map(SONGS.map((s) => [s.id, plain(`${s.title} ${s.composer} ${s.category}`)]));
export function find(query: string, category: string | null, loved: string[]) {
  const phrase = plain(query).trim();
  const wanted = phrase.split(" ").filter(Boolean);
  // Titles that start with what was typed come first, then titles that contain it.
  const rank = (s: Entry) => (!phrase ? 0 : plain(s.title).startsWith(phrase) ? 0 : plain(s.title).includes(phrase) ? 1 : 2);
  return SONGS.filter(
    (s) => (!category || (category === "Loved" ? loved.includes(s.id) : s.category === category)) && wanted.every((w) => words.get(s.id)!.includes(w)),
  ).sort((a, z) => rank(a) - rank(z));
}

const loaded = new Map<string, Promise<Song>>();
export function loadSong(entry: Entry) {
  let p = loaded.get(entry.id);
  if (!p) {
    p = fetch(`/songs/${entry.file}`).then(async (r) => {
      if (!r.ok) throw new Error(`${entry.id}: ${r.status}`);
      return checkSong(await r.json());
    });
    p.catch(() => loaded.delete(entry.id)); // ask again next time
    loaded.set(entry.id, p);
  }
  return p;
}
/** The first few songs are kept with the app, so there is always something to play offline. */
export const keepSome = () => Promise.allSettled([FIRST, ...SONGS.slice(0, 2)].map(loadSong));
