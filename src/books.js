// All 66 books. `abbr` is the short name shown on the tile.
// `chapters` is how many chapters the book has.
// A book only opens if its files are in public/books/<id>/ (checked when Vite builds).
// File names look like: public/books/genesis/Genesis 01/Genesis 01.md
// (Psalms uses 3 digits and the word "Psalm": "Psalm 001").

const b = (abbr, name, chapters) => ({
  abbr,
  name,
  chapters,
  id: name.toLowerCase().replace(/\s+/g, '-'),
});

export const SECTIONS = [
  {
    title: 'Hebrew-Aramaic Scriptures',
    books: [
      b('Ge', 'Genesis', 50), b('Ex', 'Exodus', 40), b('Le', 'Leviticus', 27),
      b('Nu', 'Numbers', 36), b('De', 'Deuteronomy', 34), b('Jos', 'Joshua', 24),
      b('Jg', 'Judges', 21), b('Ru', 'Ruth', 4), b('1Sa', '1 Samuel', 31),
      b('2Sa', '2 Samuel', 24), b('1Ki', '1 Kings', 22), b('2Ki', '2 Kings', 25),
      b('1Ch', '1 Chronicles', 29), b('2Ch', '2 Chronicles', 36), b('Ezr', 'Ezra', 10),
      b('Ne', 'Nehemiah', 13), b('Es', 'Esther', 10), b('Job', 'Job', 42),
      b('Ps', 'Psalms', 150), b('Pr', 'Proverbs', 31), b('Ec', 'Ecclesiastes', 12),
      b('Ca', 'Song of Solomon', 8), b('Isa', 'Isaiah', 66), b('Jer', 'Jeremiah', 52),
      b('La', 'Lamentations', 5), b('Eze', 'Ezekiel', 48), b('Da', 'Daniel', 12),
      b('Ho', 'Hosea', 14), b('Joe', 'Joel', 3), b('Am', 'Amos', 9),
      b('Ob', 'Obadiah', 1), b('Jon', 'Jonah', 4), b('Mic', 'Micah', 7),
      b('Na', 'Nahum', 3), b('Hab', 'Habakkuk', 3), b('Zep', 'Zephaniah', 3),
      b('Hag', 'Haggai', 2), b('Zec', 'Zechariah', 14), b('Mal', 'Malachi', 4),
    ],
  },
  {
    title: 'Christian Greek Scriptures',
    books: [
      b('Mt', 'Matthew', 28), b('Mr', 'Mark', 16), b('Lu', 'Luke', 24),
      b('Joh', 'John', 21), b('Ac', 'Acts', 28), b('Ro', 'Romans', 16),
      b('1Co', '1 Corinthians', 16), b('2Co', '2 Corinthians', 13), b('Ga', 'Galatians', 6),
      b('Eph', 'Ephesians', 6), b('Php', 'Philippians', 4), b('Col', 'Colossians', 4),
      b('1Th', '1 Thessalonians', 5), b('2Th', '2 Thessalonians', 3), b('1Ti', '1 Timothy', 6),
      b('2Ti', '2 Timothy', 4), b('Tit', 'Titus', 3), b('Phm', 'Philemon', 1),
      b('Heb', 'Hebrews', 13), b('Jas', 'James', 5), b('1Pe', '1 Peter', 5),
      b('2Pe', '2 Peter', 3), b('1Jo', '1 John', 5), b('2Jo', '2 John', 1),
      b('3Jo', '3 John', 1), b('Jude', 'Jude', 1), b('Re', 'Revelation', 22),
    ],
  },
];

export const BOOKS = SECTIONS.flatMap((s) => s.books);
// Psalms files are named "Psalm 001" (one psalm each), not "Psalms 001".
BOOKS.find((bk) => bk.id === 'psalms').file = 'Psalm';

// Kinds of books. Each kind gets its own pastel color on the tiles (see styles.css).
// `from` is the first book of the kind; it runs until the next kind starts.
export const GROUPS = [
  { id: 'law', name: 'Pentateuch', from: 'genesis' },
  { id: 'history', name: 'Historical Books', from: 'joshua' },
  { id: 'poetry', name: 'Poetic Books', from: 'job' },
  { id: 'prophets', name: 'Prophetic Books', from: 'isaiah' },
  { id: 'gospels', name: '4 Gospels', from: 'matthew' },
  { id: 'acts', name: 'Acts of Apostles', from: 'acts' },
  { id: 'letters', name: 'Letters', from: 'romans' },
  { id: 'revelation', name: 'Revelation', from: 'revelation' },
];
let g = -1;
for (const bk of BOOKS) {
  if (GROUPS[g + 1]?.from === bk.id) g++;
  bk.group = GROUPS[g].id;
}

export const findBook = (id) => BOOKS.find((bk) => bk.id === id);

// All chapters of a book in one file (made by vite.config.js from the .md files).
export const bookPath = (book) => `${import.meta.env.BASE_URL}books/${book.id}.json`;

export function chapterPath(book, n) {
  const digits = book.chapters > 99 ? 3 : 2;
  const label = `${book.file ?? book.name} ${String(n).padStart(digits, '0')}`;
  return `${import.meta.env.BASE_URL}books/${book.id}/${label}/${label}.md`;
}
