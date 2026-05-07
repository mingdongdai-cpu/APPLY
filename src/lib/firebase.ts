import { initializeApp } from 'firebase/app';
import { getAuth, inMemoryPersistence, setPersistence } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
setPersistence(auth, inMemoryPersistence).catch((err) => {
  console.error('Failed to set auth persistence:', err);
});
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
