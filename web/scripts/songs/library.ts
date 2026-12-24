/**
 * What goes in the library. Notes always come from the source files; this list
 * only chooses them. Numbers are Open Hymnal hymn numbers and Mutopia piece ids.
 */
export type Category = "Hymns" | "Carols" | "Classical" | "Ragtime & marches" | "Folk & songs";
export type Pick = { from: "hymnal" | "mutopia"; id: number; category: Category; title?: string; composer?: string; tone?: string; bpm?: number };

const hymnal = (category: Category, ids: number[]): Pick[] => ids.map((id) => ({ from: "hymnal", id, category }));
const pieces = (category: Category, list: Record<number, string>): Pick[] =>
  Object.entries(list).map(([id, title]) => ({ from: "mutopia", id: Number(id), category, title, bpm: SPEED[Number(id)] }));

/** Quarter notes a minute, for scores that print no metronome mark. */
const SPEED: Record<number, number> = {
  108: 126, 5: 72, 37: 72, 39: 72, 1778: 72, 1682: 126, 1647: 66, 1741: 88, 1040: 72, 1215: 104,   1496: 84, 1054: 34, 1540: 84, 1541: 84, 1542: 84, 1543: 84, 345: 84, 352: 80, 441: 112, 1017: 88, 439: 88, 432: 92, 434: 76, 1963: 88,
};

export const LIBRARY: Pick[] = [
  ...hymnal("Hymns", [
    219, 222, 225, 148, 285, 218, 296, 151, 307, 256, 228, 100, 107,  215, 192, 186, 187, 188, 189, 191, 195, 197, 203,
    206, 208, 221, 223, 224, 237, 238, 239, 240, 242, 243, 246, 247, 252, 254, 257, 258, 261, 262, 266,
    267, 268, 269, 270, 277, 279, 280, 287, 289, 292, 294, 295, 302, 303, 304, 305,  308, 309, 310, 312, 313, 319, 321,
    324, 330, 331, 332, 335, 344, 346, 359, 363, 367, 31, 36, 44, 48,     52, 110, 111, 112, 113, 115, 117, 119, 122, 123, 125, 127, 130, 133, 136, 139,
    144, 145, 147, 174, 179,
  ]),
  ...hymnal("Carols", [
    78, 68, 73, 58, 56, 63, 64, 65, 66, 67, 70, 74, 76, 77, 79, 80, 84, 47, 40,   ]),
  { from: "hymnal", id: 62, category: "Carols", title: "Good King Wenceslas", composer: "Traditional, Piae Cantiones, 1582" },
  ...pieces("Carols", { 640: "O Holy Night (Minuit, chrétiens)" }),
  ...pieces("Classical", {
    931: "Für Elise", 108: "Rondo alla Turca", 1778: "Clair de Lune", 1888: "In the Hall of the Mountain King", 37: "Gymnopédie No. 1",
    5: "Prelude in C", 75: "Minuet in G", 1693: "Fantaisie-Impromptu", 483: "Minute Waltz", 497: "Symphony No. 5", 295: "Pathétique Sonata, Adagio",
    296: "Pathétique Sonata, Rondo", 299: "Pathétique Sonata, First Movement", 504: "Träumerei", 354: "Of Foreign Lands and People",
    1777: "First Arabesque", 39: "Gymnopédie No. 3", 246: "Åse’s Death", 781: "Wedding Day at Troldhaugen",
    2014: "March of the Dwarfs", 1628: "The Mountaineer’s Song", 511: "Waltz in B minor", 468: "Prelude in E minor", 470: "Prelude in A",
    472: "Prelude in C minor", 471: "Raindrop Prelude", 743: "Revolutionary Étude", 926: "Black Key Étude", 489: "Aeolian Harp Étude",
    1682: "Mazurka in G-sharp minor", 232: "Sonatina in C, Allegro", 234: "Sonatina in C, Rondo",
    1647: "Consolation No. 3", 1023: "Moment Musical No. 3", 1545: "Marche Militaire", 1551: "Impromptu in E-flat", 1552: "Impromptu in A-flat",
    1193: "Impromptu in G-flat", 535: "Intermezzo in A", 794: "Waltz in A-flat", 614: "Sonata in A, Theme",
    2034: "Fantasy in D minor", 1379: "Sonata in C, First Movement", 776: "Sonata in G, Allegro", 777: "Sonata in G, Menuetto",
    913: "Sonata in G, Rondo", 904: "Minuet in E-flat", 1509: "Tempest Sonata, First Movement",
    550: "Prelude in C minor (Bach)", 1496: "Prelude in D", 76: "Minuet in G minor", 77: "Minuet in G (No. 2)",     62: "Invention No. 10", 61: "Invention No. 8", 59: "Invention No. 13", 1614: "March in E-flat",     98: "Sonatina in B-flat", 487: "Tambourin", 407: "Les Sauvages", 1806: "March of the Wooden Soldiers",
    1171: "January", 1741: "Venetian Boat Song", 592: "Folk Song Without Words", 1215: "Brindisi",     1054: "Ave Maria", 502: "The Trout", 1555: "Wild Rose", 1001: "An die Musik", 1040: "Cradle Song",
    1892: "Night on Bald Mountain", 1864: "Royal Fireworks", 896: "Neapolitan Dance",   }),
  ...pieces("Ragtime & marches", {
    263: "The Entertainer", 23: "Maple Leaf Rag", 352: "The Easy Winners", 1540: "Elite Syncopations", 335: "Peacherine Rag", 1899: "Pineapple Rag",
    275: "Search-Light Rag", 482: "Solace", 1541: "Something Doing", 467: "Sugar Cane", 465: "Sunflower Slow Drag", 1542: "The Strenuous Life",
    1543: "Wall Street Rag", 463: "Bethena", 345: "Original Rags", 441: "Magnetic Rag",     626: "The Stars and Stripes Forever", 625: "The Liberty Bell", 600: "El Capitan", 609: "Hands Across the Sea", 634: "King Cotton",
    623: "The Gladiator", 624: "The Invincible Eagle", 610: "Thunder and Lightning",
  }),
  ...pieces("Folk & songs", {
    435: "Home, Sweet Home", 434: "The Last Rose of Summer", 432: "Sally in Our Alley", 438: "The Loreley",
    1017: "Hen Wlad Fy Nhadau", 370: "Slumber My Darling", 433: "Alice, Where Art Thou?", 814: "John Barleycorn",     789: "Sing Ivy", 889: "The Water of Tyne", 510: "Soldier’s Joy",
    2179: "O Mistress Mine", 439: "When the Swallows Homeward Fly", 1985: "Echigo Jishi", 1971: "Sakura Miyotote",
    1963: "O-Edo Nihonbashi", 1988: "Ukiyo Bushi", 1968: "Kappore",     815: "Swedish Folk Dance No. 1", 820: "Swedish Folk Dance No. 2", 823: "Swedish Folk Dance No. 3", 826: "Swedish Folk Dance No. 4",
      }),
];
