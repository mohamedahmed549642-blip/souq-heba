/**
 * One-time migration: copy Firestore data from souq-heba (US, nam5) → souq-heba-eu (Frankfurt, europe-west3).
 * Usage: node scripts/migrate-firebase-eu.mjs
 * Re-runnable: setDoc overwrites, so orders written to the old DB between the
 * initial copy and the cutover deploy can be synced by running this again.
 */
import { initializeApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  getDocs,
  doc,
  getDoc,
  setDoc,
  writeBatch
} from 'firebase/firestore';

const OLD_CONFIG = {
  apiKey: 'AIzaSyBkmyVjSnofyWpAqGUISmwdAyOZmKhuSsw',
  authDomain: 'souq-heba.firebaseapp.com',
  projectId: 'souq-heba',
  storageBucket: 'souq-heba.firebasestorage.app',
  messagingSenderId: '629249309572',
  appId: '1:629249309572:web:85fce5f90bba9e848d7bd1'
};

const NEW_CONFIG = {
  apiKey: 'AIzaSyD4jCZT5zemkMWCNMPpvbMwCv8_T8-Adeo',
  authDomain: 'souq-heba-eu.firebaseapp.com',
  projectId: 'souq-heba-eu',
  storageBucket: 'souq-heba-eu.firebasestorage.app',
  messagingSenderId: '480020996229',
  appId: '1:480020996229:web:0bb06a2c91be7fd1a289ec'
};

const oldDb = getFirestore(initializeApp(OLD_CONFIG, 'old'));
const newDb = getFirestore(initializeApp(NEW_CONFIG, 'new'));

const COLLECTIONS = ['products', 'orders'];
const DOCS = [
  ['settings', 'admin'],
  ['categories', 'list']
];

async function copyCollection(name) {
  const snap = await getDocs(collection(oldDb, name));
  const docs = snap.docs;
  for (let i = 0; i < docs.length; i += 450) {
    const batch = writeBatch(newDb);
    for (const d of docs.slice(i, i + 450)) {
      batch.set(doc(newDb, name, d.id), d.data());
    }
    await batch.commit();
  }
  const verify = await getDocs(collection(newDb, name));
  const ok = verify.size === docs.length;
  console.log(`${name}: copied ${docs.length}, new count ${verify.size} ${ok ? 'OK' : '!! MISMATCH'}`);
  if (!ok) process.exitCode = 1;
}

async function copyDoc(coll, id) {
  const snap = await getDoc(doc(oldDb, coll, id));
  if (!snap.exists()) {
    console.log(`${coll}/${id}: missing in old DB (skipped)`);
    return;
  }
  await setDoc(doc(newDb, coll, id), snap.data());
  const verify = await getDoc(doc(newDb, coll, id));
  const ok = verify.exists();
  console.log(`${coll}/${id}: ${ok ? 'OK' : '!! MISSING AFTER COPY'}`);
  if (!ok) process.exitCode = 1;
}

for (const name of COLLECTIONS) await copyCollection(name);
for (const [coll, id] of DOCS) await copyDoc(coll, id);
console.log('Migration complete.');
process.exit(process.exitCode || 0);