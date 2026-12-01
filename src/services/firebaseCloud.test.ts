import assert from 'node:assert/strict';
import test from 'node:test';

import { FirebaseCloudStore } from './firebaseCloud';

/** Behaves like Firestore's BulkWriter: queued writes only complete after close(). */
function fakeFirestore() {
  const written: string[] = [];
  const firestore = {
    bulkWriter() {
      const pending: Array<() => void> = [];
      return {
        set(ref: any) {
          return new Promise(resolve => pending.push(() => { written.push(ref.path); resolve(undefined); }));
        },
        async close() { pending.splice(0).forEach(fn => fn()); }
      };
    }
  };
  const root = {
    collection: (name: string) => ({ get: async () => ({ docs: [] }), doc: (id: string) => ({ path: `${name}/${id}` }) }),
    set: async () => undefined
  };
  return { firestore, root, written };
}

test('saving app state does not deadlock on the BulkWriter', async () => {
  const store = new FirebaseCloudStore() as any;
  const fake = fakeFirestore();
  store.firestore = fake.firestore;
  store.root = fake.root;
  const result = await Promise.race([
    store.saveAppState({ profiles: [{ id: 'p1' }, { id: 'p2' }], events: [{ id: 'e1' }] }).then(() => 'done'),
    new Promise(resolve => setTimeout(() => resolve('hung'), 3000))
  ]);
  assert.equal(result, 'done');
  assert.equal(fake.written.filter(p => p.startsWith('profiles/')).length, 2);
  assert.equal(fake.written.filter(p => p.startsWith('events/')).length, 1);
});
