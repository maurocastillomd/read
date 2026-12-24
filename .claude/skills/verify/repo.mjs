// What /verify runs in this repo. The runner is verify.mjs.
export default {
  setup: [{ missing: 'node_modules', listedIn: ['package.json', 'package-lock.json'], run: 'npm ci' }],
  checks: [
    { name: 'tests', run: 'npm test' },
    { name: 'types', run: 'npx tsc --noEmit --incremental false' },
    // Lint already reports errors in this repo. Only a higher number counts against a change.
    { name: 'lint errors', run: 'npm run lint', count: /\((\d+) errors?/ },
    { name: 'build', run: 'npm run build', build: true },
  ],
  app: {
    run: 'npm run dev -- --host 127.0.0.1 --port {port}',
    env: { WRANGLER_SEND_METRICS: 'false' },
    ready: '/favicon.svg',
    seconds: 60,
    settle: 1200,
    pages: ['/read', '/read#overview', '/read#notes', '/read#bookmarks'],
    // Sign in as the local test reader, and refuse every save, so nothing is written to a local library and no AI call is made.
    prepare: async ({ page, context, url }) => {
      await context.request.get(url + '/signin?return_to=/read');
      await page.route('**/api/**', r => r.request().method() === 'GET' ? r.continue() : r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"offline"}' }));
      // This edition ships with no books, so give the test browser a reader's name and one made-up book.
      await page.goto(url + '/favicon.svg');
      await page.evaluate(() => new Promise((done, failed) => {
        localStorage.setItem('margin-cloud-state-v1', JSON.stringify({ last: { 'read.profile': { name: 'Test' } } }));
        const text = 'A made-up paragraph used only for testing, long enough to wrap on a phone. '.repeat(30);
        const book = { id: 'verify-sample', title: 'A Made-Up Book With a Rather Long Title for Testing', author: 'Test Author', sourceFormat: 'EPUB', chapters: ['One', 'Two', 'Three'].map((n, i) => ({ id: `c${i + 1}`, title: `Chapter ${n}`, text })) };
        const open = indexedDB.open('margin-cloud-library', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('books', { keyPath: 'id' });
        open.onerror = () => failed(open.error);
        open.onsuccess = () => { const save = open.result.transaction('books', 'readwrite'); save.objectStore('books').put(book); save.oncomplete = () => { open.result.close(); done(); }; };
      }));
    },
    ignore: [/\/api\/|status of (4|5)\d\d|\[vite\]|WebSocket/],
    attempts: {
      'a first visit fits the phone': async ({ page, go, spill }) => {
        await page.setViewportSize({ width: 320, height: 700 });
        await go('/read');
        await page.evaluate(() => localStorage.clear());
        await go('/read');
        return spill();
      },
      'the reader asks for sign-in first': async ({ context, url }) => {
        const visitor = await context.browser().newContext();
        const r = await visitor.request.get(url + '/read', { maxRedirects: 0 });
        await visitor.close();
        return r.status() >= 300 && r.status() < 500 ? '' : `/read answered ${r.status()} to a visitor who is not signed in`;
      },
    },
  },
};
