// Verbindung zu Firebase (anonyme Anmeldung + Firestore). Hier muss nichts geändert werden.
import { firebaseConfig } from "./firebase-config.js";

const V = "10.12.2";
const announce = api => { window.ti4api = api; document.dispatchEvent(new CustomEvent("ti4-api", { detail: api })); };

if (!firebaseConfig || !firebaseConfig.apiKey || /HIER/i.test(firebaseConfig.apiKey)) {
  window.ti4setup = "Die Seite ist noch nicht eingerichtet: In firebase-config.js fehlen die Firebase-Daten.";
} else {
  const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
  const { getAuth, signInAnonymously, onAuthStateChanged } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
  const fs = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
  const { getFirestore, doc, getDoc, setDoc, deleteDoc, collection, addDoc, onSnapshot, query, orderBy, limitToLast, runTransaction } = fs;

  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);
  let uid = null;

  const signedIn = new Promise((res, rej) => {
    const off = onAuthStateChanged(auth, u => { if (u) { uid = u.uid; off(); res(u.uid); } });
    signInAnonymously(auth).catch(rej);
  });
  const has = async (col) => { try { return (await getDoc(doc(db, col, uid))).exists(); } catch { return false; } };
  const tryCreate = async (col, key) => {
    if (await has(col)) return true;
    try { await setDoc(doc(db, col, uid), { key, at: Date.now() }); return true; } catch { return false; }
  };

  announce({
    async ready() { await signedIn; const [player, host] = await Promise.all([has("players"), has("hosts")]); return { uid, player, host }; },
    async activate(code) {
      await signedIn;
      const player = await tryCreate("players", code);
      const host = player ? await has("hosts") : await tryCreate("hosts", code);
      return { player, host };
    },
    watchSeats(cb, err) {
      return onSnapshot(collection(db, "seats"), snap => {
        const out = {};
        snap.forEach(d => { const v = d.data(); const n = Number(d.id); if (v && v.uid && n >= 1 && n <= 8) out[n] = v; });
        cb(out);
      }, err);
    },
    watchChat(cb, err) {
      return onSnapshot(query(collection(db, "chat"), orderBy("at"), limitToLast(300)), snap => cb(snap.docs.map(d => d.data())), err);
    },
    watchEvent(cb, err) { return onSnapshot(doc(db, "event", "info"), snap => cb(snap.exists() ? snap.data() : {}), err); },
    async claimSeat(n, data, old) {
      await runTransaction(db, async tx => {
        const ref = doc(db, "seats", String(n));
        const cur = await tx.get(ref);
        if (cur.exists() && cur.data().uid !== uid) throw new Error("taken");
        tx.set(ref, { uid, nick: data.nick, faction: data.faction, newbie: !!data.newbie, at: Date.now() });
        if (old && old !== n) tx.delete(doc(db, "seats", String(old)));
      });
    },
    removeSeat(n) { return deleteDoc(doc(db, "seats", String(n))); },
    sendChat(text, nick) { return addDoc(collection(db, "chat"), { uid, nick, text, at: Date.now() }); },
    saveEvent(v) { return setDoc(doc(db, "event", "info"), v); }
  });
}
