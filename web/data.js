// Sample archive. All passages are from public-domain works (Project Gutenberg).
import { hash } from './store-util.js';

const DAY = 864e5;
const ago = (d, h = 0) => new Date(Date.now() - d * DAY - h * 36e5).toISOString();
const G = (id) => `https://www.gutenberg.org/ebooks/${id}`;

export function seed() {
  const books = [
    { id: 'b-pp', title: 'Pride and Prejudice', author: 'Jane Austen', color: '#713B45', gid: 1342,
      description: 'Elizabeth Bennet, Mr Darcy, and the long road from first impressions to second thoughts.',
      note: 'Re-read every autumn. Notice how much of the plot is conversation.' },
    { id: 'b-pe', title: 'Persuasion', author: 'Jane Austen', color: '#5E6B5A', gid: 105,
      description: 'A second chance, eight years late.', note: 'The quietest and the most devastating.' },
    { id: 'b-je', title: 'Jane Eyre', author: 'Charlotte Brontë', color: '#3F4A5C', gid: 1260,
      description: 'An orphan, a governess, a house with a locked room.', note: '' },
    { id: 'b-wh', title: 'Wuthering Heights', author: 'Emily Brontë', color: '#5B4B45', gid: 768,
      description: 'Two houses, two families, one long storm.', note: '' },
    { id: 'b-dg', title: 'The Picture of Dorian Gray', author: 'Oscar Wilde', color: '#4F3B52', gid: 174,
      description: 'Beauty, bargains and a portrait in the attic.', note: 'Lord Henry gets all the best lines on purpose.' },
    { id: 'b-md', title: 'Moby-Dick', author: 'Herman Melville', color: '#2F4B54', gid: 2701,
      description: 'A whaling voyage that keeps turning into a cathedral.', note: '' },
    { id: 'b-gg', title: 'The Great Gatsby', author: 'F. Scott Fitzgerald', color: '#8A6E2F', gid: 64317,
      description: 'Green light, West Egg, and a summer that could not be repeated.', note: '' },
    { id: 'b-mm', title: 'Middlemarch', author: 'George Eliot', color: '#7C5A44', gid: 145,
      description: 'A study of provincial life that turns out to be a study of everyone.', note: '' },
    { id: 'b-ge', title: 'Great Expectations', author: 'Charles Dickens', color: '#4A4F43', gid: 1400,
      description: 'Pip, Estella, and the cost of becoming someone.', note: '' },
    { id: 'b-md2', title: 'Mrs Dalloway', author: 'Virginia Woolf', color: '#9B5A62', gid: 63107,
      description: 'One June day in London, held up to the light.', note: '' },
    { id: 'b-fr', title: 'Frankenstein', author: 'Mary Shelley', color: '#39464A', gid: 84,
      description: 'The modern Prometheus, told in letters inside letters.', note: '' },
  ];

  const collections = [
    { id: 'c-wreck', name: 'Lines that wrecked me', description: 'Read once, felt for a week.', coverUrl: '', createdAt: ago(60) },
    { id: 'c-yearn', name: 'Yearning', description: 'Wanting, mostly unspoken.', coverUrl: '', createdAt: ago(58) },
    { id: 'c-dial', name: 'Beautiful dialogue', description: 'People saying exactly what they mean, or exactly what they don’t.', coverUrl: '', createdAt: ago(40) },
    { id: 'c-vill', name: 'Villains', description: 'Charming, mostly.', coverUrl: '', createdAt: ago(30) },
    { id: 'c-write', name: 'Someday I will write this well', description: 'Sentences to study.', coverUrl: '', createdAt: ago(20) },
  ];

  const P = (n, bookId, gid, text, o) => ({
    id: `p-${n}`, text, bookId, chapter: o.ch || '', page: o.pg || '',
    sourceUrl: G(gid), sourceTitle: `${books.find((b) => b.id === bookId).title} | Project Gutenberg`,
    note: o.note || '', tags: o.tags || [], collectionIds: o.cols || [],
    capturedAt: ago(o.d, o.h || 0), createdAt: ago(o.d, o.h || 0), updatedAt: ago(o.d, o.h || 0),
    hash: hash(text), syncState: 'synced',
  });

  const passages = [
    P(1, 'b-pp', 1342, 'In vain have I struggled. It will not do. My feelings will not be repressed. You must allow me to tell you how ardently I admire and love you.',
      { ch: '34', d: 1, tags: ['yearning', 'dialogue', 'love'], cols: ['c-yearn', 'c-dial'], note: 'The worst proposal ever delivered, and somehow still the most romantic opening.' }),
    P(2, 'b-pe', 105, 'You pierce my soul. I am half agony, half hope.',
      { ch: '23', d: 3, tags: ['yearning', 'love', 'grief'], cols: ['c-wreck', 'c-yearn'], note: 'The letter. It is always the letter.' }),
    P(3, 'b-je', 1260, 'I am no bird; and no net ensnares me: I am a free human being with an independent will.',
      { ch: '23', d: 5, tags: ['defiance', 'dialogue'], cols: ['c-dial'] }),
    P(4, 'b-gg', 64317, 'So we beat on, boats against the current, borne back ceaselessly into the past.',
      { ch: '9', d: 8, tags: ['grief', 'beautiful prose'], cols: ['c-wreck', 'c-write'], note: 'Read it aloud once. The rhythm does the rowing.' }),
    P(5, 'b-mm', 145, 'If we had a keen vision and feeling of all ordinary human life, it would be like hearing the grass grow and the squirrel’s heart beat, and we should die of that roar which lies on the other side of silence.',
      { ch: '20', d: 11, tags: ['beautiful prose', 'solitude'], cols: ['c-wreck', 'c-write'], note: 'Why we are built to not notice most things.' }),
    P(6, 'b-wh', 768, 'Whatever our souls are made of, his and mine are the same.',
      { ch: '9', d: 14, tags: ['love', 'yearning'], cols: ['c-yearn'] }),
    P(7, 'b-dg', 174, 'The only way to get rid of a temptation is to yield to it.',
      { ch: '2', d: 17, tags: ['villain', 'wit'], cols: ['c-vill'], note: 'Said so lightly that you almost miss what it costs.' }),
    P(8, 'b-md', 2701, 'It is not down on any map; true places never are.',
      { ch: '12', d: 19, tags: ['beautiful prose', 'solitude'], cols: ['c-write'] }),
    P(9, 'b-ge', 1400, 'I loved her against reason, against promise, against peace, against hope, against happiness, against all discouragement that could be.',
      { ch: '29', d: 23, tags: ['yearning', 'love'], cols: ['c-wreck', 'c-yearn', 'c-write'], note: 'The repetition is the whole feeling.' }),
    P(10, 'b-pp', 1342, 'I could easily forgive his pride, if he had not mortified mine.',
      { ch: '5', d: 26, tags: ['dialogue', 'wit'], cols: ['c-dial'] }),
    P(11, 'b-dg', 174, 'There is only one thing in the world worse than being talked about, and that is not being talked about.',
      { ch: '1', d: 29, tags: ['wit', 'villain'], cols: ['c-vill', 'c-dial'] }),
    P(12, 'b-md2', 63107, 'She felt very young; at the same time unspeakably aged.',
      { d: 33, tags: ['beautiful prose'], cols: ['c-write'], note: 'Two opposite things in one breath, and it is simply true.' }),
    P(13, 'b-md', 2701, 'Call me Ishmael.',
      { ch: '1', d: 37, tags: ['opening lines'], cols: ['c-write'], note: 'Three words, and you already trust the narrator.' }),
    P(14, 'b-gg', 64317, 'I hope she’ll be a fool—that’s the best thing a girl can be in this world, a beautiful little fool.',
      { ch: '1', d: 41, tags: ['dialogue', 'wit'], cols: ['c-dial'] }),
    P(15, 'b-fr', 84, 'Beware; for I am fearless, and therefore powerful.',
      { d: 46, tags: ['villain', 'defiance'], cols: ['c-vill'] }),
  ];

  return { passages, books, collections };
}
