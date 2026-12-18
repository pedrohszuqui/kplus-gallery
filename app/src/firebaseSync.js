import { initializeApp, getApps } from "firebase/app";
import {
  initializeAuth,
  getAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  inMemoryPersistence,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from "firebase/auth";
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentSingleTabManager,
  doc,
  onSnapshot,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";

// Pré-configurado para o projeto galeria-kplus (Firebase Spark — Gratuito)
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDhR3alrd2XqACh8RUd_IlpTPqFe84BcZY",
  authDomain: "device-streaming-8fc7ea1d.firebaseapp.com",
  projectId: "device-streaming-8fc7ea1d",
  storageBucket: "device-streaming-8fc7ea1d.firebasestorage.app",
  messagingSenderId: "551240160211",
  appId: "1:551240160211:web:9ce48e046cad26a4f1d526",
};

export const WEB_APP_URL = "https://device-streaming-8fc7ea1d.web.app";
export const FIRESTORE_MAX_DOC_BYTES = 1048576;
export const FIRESTORE_SAFE_DOC_BYTES = 850000;

export function utf8ByteLength(obj) {
  return new TextEncoder().encode(JSON.stringify(obj)).length;
}

export function mergeItemMaps(localMap, remoteMap) {
  const merged = {};
  let localWasAhead = false;
  const keys = new Set([
    ...Object.keys(localMap || {}),
    ...Object.keys(remoteMap || {}),
  ]);

  for (const k of keys) {
    const l = localMap?.[k];
    const r = remoteMap?.[k];
    if (l && !r) {
      merged[k] = l;
      localWasAhead = true;
    } else if (!l && r) {
      merged[k] = r;
    } else {
      const lt = Number(l.updatedAt || 0);
      const rt = Number(r.updatedAt || 0);
      if (lt > rt) {
        merged[k] = l;
        localWasAhead = true;
      } else {
        merged[k] = r;
      }
    }
  }
  return { merged, localWasAhead };
}

export function createFirebaseSync({
  getStore,
  getBaseCatalog,
  onRemoteMerge,
  onStatusChange,
  onAuthChange,
  onError,
}) {
  let app = null;
  let auth = null;
  let db = null;
  let currentUser = null;
  let unsubs = [];
  const writeTimers = {
    base_catalog: null,
    overrides: null,
    custom_books: null,
    preferences: null,
  };

  const stats = {
    sessionReads: 0,
    sessionWrites: 0,
    lastSyncAt: null,
    status: "local",
    label: "Entrar para sincronizar",
  };

  function emitStatus(status, label) {
    stats.status = status;
    stats.label = label;
    onStatusChange?.({ ...stats });
  }

  function stopListeners() {
    for (const u of unsubs) {
      try { u(); } catch {}
    }
    unsubs = [];
    for (const k of Object.keys(writeTimers)) {
      clearTimeout(writeTimers[k]);
      writeTimers[k] = null;
    }
  }

  function init() {
    try {
      const existing = getApps();
      app = existing.length ? existing[0] : initializeApp(FIREBASE_CONFIG);

      try {
        auth = initializeAuth(app, {
          persistence: [
            indexedDBLocalPersistence,
            browserLocalPersistence,
            inMemoryPersistence,
          ],
        });
      } catch {
        auth = getAuth(app);
      }

      try {
        db = initializeFirestore(app, {
          localCache: persistentLocalCache({
            tabManager: persistentSingleTabManager({ forceOwnership: true }),
          }),
          experimentalAutoDetectLongPolling: true,
        });
      } catch {
        db = getFirestore(app);
      }

      onAuthStateChanged(auth, async (user) => {
        stopListeners();
        currentUser = user || null;
        await onAuthChange?.(currentUser);
        if (currentUser) {
          startListeners(currentUser);
        } else {
          emitStatus("local", "Entrar para sincronizar");
        }
      });

      window.addEventListener("online", () => {
        if (currentUser) emitStatus("synced", "Nuvem ativa");
      });
      window.addEventListener("offline", () => {
        if (currentUser) emitStatus("offline", "Offline (cache local)");
      });
    } catch (err) {
      console.error("Erro ao inicializar Firebase:", err);
      emitStatus("error", "Erro Firebase");
      onError?.(`Erro ao inicializar Firebase: ${err.message || err}`);
    }
  }

  function scheduleWrite(docId, immediate = false) {
    if (!currentUser || !db) return;
    clearTimeout(writeTimers[docId]);
    writeTimers[docId] = setTimeout(() => writeDoc(docId), immediate ? 0 : 350);
  }

  async function writeDoc(docId) {
    if (!currentUser || !db) return;
    const store = getStore();
    const ref = doc(db, "users", currentUser.uid, "library", docId);

    let payload;
    if (docId === "base_catalog") {
      const items = Array.isArray(getBaseCatalog?.()) ? getBaseCatalog() : [];
      payload = { schemaVersion: 1, items, updatedAt: serverTimestamp() };
    } else if (docId === "overrides") {
      payload = { schemaVersion: 1, items: store.overrides, updatedAt: serverTimestamp() };
    } else if (docId === "custom_books") {
      payload = { schemaVersion: 1, items: store.customBooks, updatedAt: serverTimestamp() };
    } else {
      payload = {
        schemaVersion: 1,
        view: store.preferences.view === "series" ? "series" : "gallery",
        sort: ["author", "title", "date_desc", "date_asc", "rating_desc"].includes(store.preferences.sort)
          ? store.preferences.sort
          : "date_desc",
        showAll: Boolean(store.preferences.showAll),
        clientUpdatedAt: Number(store.preferences.updatedAt || Date.now()),
        updatedAt: serverTimestamp(),
      };
    }

    const bytes = utf8ByteLength(payload);
    if (bytes > FIRESTORE_MAX_DOC_BYTES - 16384) {
      emitStatus("error", "Limite 1 MiB excedido");
      onError?.("Documento próximo ao limite de 1 MiB do Firestore. Faça backup JSON e reduza notas muito longas.");
      return;
    }

    try {
      emitStatus("syncing", "Sincronizando…");
      await setDoc(ref, payload);
      stats.sessionWrites += 1;
      stats.lastSyncAt = Date.now();
      emitStatus(
        navigator.onLine ? "synced" : "offline",
        navigator.onLine ? "Nuvem ativa" : "Offline (fila)"
      );
    } catch (err) {
      console.error("Erro ao salvar no Firestore:", err);
      emitStatus("error", "Erro na nuvem");
      onError?.(`Falha ao sincronizar (${err.code || err.message}).`);
    }
  }

  function startListeners(user) {
    stopListeners();
    emitStatus("syncing", "Sincronizando…");

    const subscribe = (docId, handleSnap) => {
      const ref = doc(db, "users", user.uid, "library", docId);
      const unsub = onSnapshot(
        ref,
        { includeMetadataChanges: true },
        (snap) => {
          if (!snap.metadata.fromCache) {
            stats.sessionReads += 1;
          }
          handleSnap(snap);

          if (snap.metadata.hasPendingWrites) {
            emitStatus("syncing", "Enviando…");
          } else if (!navigator.onLine || snap.metadata.fromCache) {
            emitStatus("offline", "Offline (cache)");
          } else {
            stats.lastSyncAt = Date.now();
            emitStatus("synced", "Nuvem ativa");
          }
        },
        (err) => {
          console.error(`Listener ${docId} erro:`, err);
          emitStatus("error", "Erro de permissão");
          onError?.(`Erro ao ler Firestore (${err.code || err.message}).`);
        }
      );
      unsubs.push(unsub);
    };

    subscribe("base_catalog", (snap) => {
      const remoteList = snap.exists() && Array.isArray(snap.data().items) ? snap.data().items : [];
      onRemoteMerge("base_catalog", remoteList);
    });

    subscribe("overrides", (snap) => {
      const remoteItems = snap.exists() ? snap.data().items || {} : {};
      const store = getStore();
      const { merged, localWasAhead } = mergeItemMaps(store.overrides, remoteItems);
      onRemoteMerge("overrides", merged);
      if (localWasAhead && !snap.metadata.hasPendingWrites) {
        scheduleWrite("overrides");
      }
    });

    subscribe("custom_books", (snap) => {
      const remoteItems = snap.exists() ? snap.data().items || {} : {};
      const store = getStore();
      const { merged, localWasAhead } = mergeItemMaps(store.customBooks, remoteItems);
      onRemoteMerge("custom_books", merged);
      if (localWasAhead && !snap.metadata.hasPendingWrites) {
        scheduleWrite("custom_books");
      }
    });

    subscribe("preferences", (snap) => {
      const store = getStore();
      if (!snap.exists()) {
        if (store.preferences.updatedAt > 0) scheduleWrite("preferences");
        return;
      }
      const data = snap.data();
      const remoteTs = Number(data.clientUpdatedAt || 0);
      if (remoteTs >= Number(store.preferences.updatedAt || 0)) {
        onRemoteMerge("preferences", {
          view: data.view === "series" ? "series" : "gallery",
          sort: data.sort || "date_desc",
          showAll: Boolean(data.showAll),
          updatedAt: remoteTs,
        });
      }
    });
  }

  async function signInEmail(email, password) {
    if (!auth) throw new Error("Firebase não inicializado");
    return signInWithEmailAndPassword(auth, email.trim(), password);
  }

  async function signUpEmail(email, password) {
    if (!auth) throw new Error("Firebase não inicializado");
    return createUserWithEmailAndPassword(auth, email.trim(), password);
  }

  async function resetPassword(email) {
    if (!auth) throw new Error("Firebase não inicializado");
    return sendPasswordResetEmail(auth, email.trim());
  }

  async function logout() {
    if (!auth) return;
    stopListeners();
    await signOut(auth);
  }

  async function forceSyncAll() {
    if (!currentUser) return;
    const ops = [
      writeDoc("overrides"),
      writeDoc("custom_books"),
      writeDoc("preferences"),
    ];
    if (Array.isArray(getBaseCatalog?.()) && getBaseCatalog().length > 0) {
      ops.push(writeDoc("base_catalog"));
    }
    await Promise.all(ops);
  }

  return {
    init,
    scheduleWrite,
    writeBaseCatalog: () => writeDoc("base_catalog"),
    signInEmail,
    signUpEmail,
    resetPassword,
    logout,
    forceSyncAll,
    getUser: () => currentUser,
    getStats: () => ({ ...stats }),
  };
}
