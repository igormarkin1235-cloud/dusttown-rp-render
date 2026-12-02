import assert from 'node:assert/strict';
import test from 'node:test';

import { extractMemeQuery, searchDerpibooru, searchImgflip } from './memeSearch';

const json = (body: any, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('pulls the search words out of the reply', () => {
  assert.deepEqual(extractMemeQuery('Ну ты и выдал [MEME: littlepip facehoof]'), { cleanText: 'Ну ты и выдал', query: 'littlepip facehoof' });
  assert.deepEqual(extractMemeQuery('Без мема'), { cleanText: 'Без мема' });
});

test('Derpibooru: only safe jpeg/png results, asks with "safe, meme" first', async () => {
  const urls: string[] = [];
  const results = await searchDerpibooru('littlepip facehoof', async url => {
    urls.push(url);
    return json({ images: [
      { id: 1, mime_type: 'image/png', tags: ['safe', 'littlepip'], representations: { medium: 'https://x/1.png' } },
      { id: 2, mime_type: 'image/gif', tags: ['safe'], representations: { medium: 'https://x/2.gif' } },
      { id: 3, mime_type: 'image/jpeg', tags: ['suggestive'], representations: { medium: 'https://x/3.jpg' } }
    ] });
  });
  assert.equal(decodeURIComponent(urls[0]).includes('q=safe, meme, littlepip facehoof'), true);
  assert.deepEqual(results.map(r => r.url), ['https://x/1.png']);
});

test('Imgflip templates are matched by name', async () => {
  const results = await searchImgflip('this is fine dog', async () => json({ success: true, data: { memes: [
    { name: 'Drake Hotline Bling', url: 'https://i.imgflip.com/a.jpg' },
    { name: 'This Is Fine', url: 'https://i.imgflip.com/b.jpg' }
  ] } }));
  assert.equal(results[0].title, 'This Is Fine');
});

test('local collection: matches the reaction words against captions and descriptions', async () => {
  const { findLocalMeme } = await import('./memeSearch');
  const catalog = [
    { id: 'a', filePath: '/m/a.jpg', name: 'Круто!', description: 'Показывает два больших пальца: яркое одобрение' },
    { id: 'b', filePath: '/m/b.jpg', name: 'Чё я прочитал', description: 'Ошарашенное лицо: реакция на странное сообщение' }
  ];
  assert.equal(findLocalMeme('одобрение круто', catalog)?.filePath, '/m/a.jpg');
  assert.equal(findLocalMeme('шок странное сообщение', catalog)?.filePath, '/m/b.jpg');
  assert.equal(findLocalMeme('квантовая физика', catalog), null);
});

test('the real collection is searchable', async () => {
  const { findLocalMeme } = await import('./memeSearch');
  assert.ok(findLocalMeme('одобрение')?.filePath);
});
