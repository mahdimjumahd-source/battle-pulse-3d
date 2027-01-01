import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
  runTransaction,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// Shared Firebase Web configuration matching the Android app (gen-lang-client-0060787388)
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDTR94KAiZ9ftgv0-yEs1cpd3zDLkHKCs4",
  authDomain: "gen-lang-client-0060787388.firebaseapp.com",
  projectId: "gen-lang-client-0060787388",
  storageBucket: "gen-lang-client-0060787388.firebasestorage.app",
  messagingSenderId: "687149314552",
};

const DATABASE_ID = "ai-studio-android-58f42d32-331c-44c4-a60b-c0a3de926e00";
const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateRoomCode() {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += CHARS[Math.floor(Math.random() * CHARS.length)];
  }
  return code;
}

export class WebOnlineManager {
  constructor() {
    this.app = initializeApp(FIREBASE_CONFIG);
    this.auth = getAuth(this.app);
    this.db = getFirestore(this.app, DATABASE_ID);
    this.provider = new GoogleAuthProvider();
    this.user = null;
    this.activeRoomCode = null;
    this.activeRoom = null;
    this.roomUnsub = null;
    this.onAuthChange = () => {};
    this.onRoomChange = () => {};

    getRedirectResult(this.auth).catch(() => {});
    onAuthStateChanged(this.auth, async (u) => {
      this.user = u;
      if (u) {
        await this.ensureProfile(u).catch(() => {});
      } else {
        this.detachRoom();
      }
      this.onAuthChange(u);
    });
  }

  async signInGoogle() {
    try {
      const cred = await signInWithPopup(this.auth, this.provider);
      this.user = cred.user;
      await this.ensureProfile(cred.user);
      return cred.user;
    } catch (err) {
      if (err?.code === "auth/popup-blocked") {
        await signInWithRedirect(this.auth, this.provider);
        return null;
      }
      throw err;
    }
  }

  async signOutUser() {
    this.detachRoom();
    await signOut(this.auth);
  }

  async ensureProfile(user) {
    const ref = doc(this.db, "players", user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        userId: user.uid,
        displayName: (user.displayName || "Warrior").slice(0, 40),
        selectedCharacter: "voxel",
        level: 1,
        xp: 0,
        kills: 0,
        deaths: 0,
        wins: 0,
        matchesPlayed: 0,
        headshots: 0,
        unlockedWeapons: ["pistol", "rifle", "smg", "sniper", "launcher"],
        unlockedCharacters: ["voxel", "soldier", "robot", "striker"],
        language: "ar",
        quality: "medium",
        sensitivity: 1.0,
        autoAim: true,
        soundEnabled: true,
        darkTheme: true,
        controlMode: "touch",
        cameraMode: "tpp",
        renderStyle: "3d",
        targetScore: 35,
        botDifficulty: "normal",
        botCount: 7,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  async updateDisplayName(newName) {
    if (!this.user) return;
    const clean = String(newName || "").trim().slice(0, 20);
    if (!clean) return;
    const uid = this.user.uid;
    try {
      await updateDoc(doc(this.db, "players", uid), {
        displayName: clean,
        updatedAt: serverTimestamp(),
      });
    } catch {}
    if (this.activeRoomCode) {
      try {
        await updateDoc(doc(this.db, "rooms", this.activeRoomCode), {
          [`roster.${uid}.name`]: clean,
          updatedAt: serverTimestamp(),
        });
      } catch {}
    }
  }

  async createRoom({ mapId = "city", modeId = "deathmatch", language = "ar", maxPlayers = 10, targetScore = 35, characterId = "voxel" }) {
    if (!this.user) throw new Error("سجّل الدخول عبر Google للعب أونلاين");
    const uid = this.user.uid;
    const name = (this.user.displayName || "Warrior").slice(0, 40);
    const code = generateRoomCode();
    const validTarget = [20, 35, 50].includes(Number(targetScore)) ? Number(targetScore) : 35;
    const validMode = ["deathmatch", "capture", "defuse"].includes(modeId) ? modeId : "deathmatch";
    const ref = doc(this.db, "rooms", code);

    const payload = {
      hostId: uid,
      hostName: name,
      status: "waiting",
      mapId,
      modeId: validMode,
      language,
      maxPlayers: Math.max(2, Math.min(10, Number(maxPlayers) || 10)),
      playerCount: 1,
      targetScore: validTarget,
      memberUids: [uid],
      roster: {
        [uid]: {
          name,
          characterId,
          team: "blue",
          weaponId: "rifle",
          x: -18,
          y: 0,
          z: -18,
          ry: 0,
          hp: 100,
          kills: 0,
          deaths: 0,
          alive: true,
          crouching: false,
          firing: false,
        },
      },
      events: [],
      blueScore: 0,
      redScore: 0,
      flagOwnerTeam: "none",
      bombState: "idle",
      timeRemainingSec: 300,
      winnerTeam: "none",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, payload);
    this.watchRoom(code);
    return code;
  }

  async joinRoom(roomCode, characterId = "voxel") {
    if (!this.user) throw new Error("سجّل الدخول عبر Google للعب أونلاين");
    const clean = (roomCode || "").toUpperCase().trim();
    if (!/^[A-Z0-9]{6}$/.test(clean)) throw new Error("أدخل رمز غرفة صحيح مكوّن من 6 أحرف.");
    const uid = this.user.uid;
    const name = (this.user.displayName || "Warrior").slice(0, 40);
    const ref = doc(this.db, "rooms", clean);

    await runTransaction(this.db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error("الغرفة غير موجودة.");
      const room = snap.data();
      const memberUids = Array.isArray(room.memberUids) ? [...room.memberUids] : [];
      if (memberUids.includes(uid)) return;
      if (room.status !== "waiting") throw new Error("بدأت المباراة بالفعل.");
      if (memberUids.length >= (room.maxPlayers || 10)) throw new Error("الغرفة ممتلئة.");

      const roster = { ...(room.roster || {}) };
      const blueCount = Object.values(roster).filter((p) => p.team === "blue").length;
      const redCount = Object.values(roster).filter((p) => p.team === "red").length;
      const team = blueCount <= redCount ? "blue" : "red";

      memberUids.push(uid);
      roster[uid] = {
        name,
        characterId,
        team,
        weaponId: "rifle",
        x: team === "blue" ? -18 : 18,
        y: 0,
        z: team === "blue" ? -18 : 18,
        ry: 0,
        hp: 100,
        kills: 0,
        deaths: 0,
        alive: true,
        crouching: false,
        firing: false,
      };

      tx.update(ref, {
        memberUids,
        playerCount: memberUids.length,
        roster,
        updatedAt: serverTimestamp(),
      });
    });

    this.watchRoom(clean);
    return clean;
  }

  watchRoom(roomCode) {
    this.detachRoom();
    this.activeRoomCode = roomCode;
    const ref = doc(this.db, "rooms", roomCode);
    this.roomUnsub = onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          this.activeRoom = null;
          this.onRoomChange(null);
          return;
        }
        this.activeRoom = { roomCode, ...snap.data() };
        this.onRoomChange(this.activeRoom);
      },
      (err) => {
        console.warn("Web room snapshot error:", err);
      }
    );
  }

  detachRoom() {
    if (this.roomUnsub) {
      this.roomUnsub();
      this.roomUnsub = null;
    }
    this.activeRoomCode = null;
    this.activeRoom = null;
  }

  async startMatch(roomCode) {
    const ref = doc(this.db, "rooms", roomCode);
    await updateDoc(ref, {
      status: "playing",
      timeRemainingSec: 300,
      updatedAt: serverTimestamp(),
    });
  }

  async leaveRoom(roomCode) {
    if (!this.user || !roomCode) {
      this.detachRoom();
      return;
    }
    const uid = this.user.uid;
    const ref = doc(this.db, "rooms", roomCode);
    try {
      await runTransaction(this.db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const room = snap.data();
        const memberUids = (room.memberUids || []).filter((id) => id !== uid);
        const roster = { ...(room.roster || {}) };
        delete roster[uid];
        if (memberUids.length === 0) return;
        tx.update(ref, {
          memberUids,
          playerCount: memberUids.length,
          roster,
          updatedAt: serverTimestamp(),
        });
      });
    } catch {}
    this.detachRoom();
  }

  async syncPlayerState(roomCode, playerState, flagOwnerTeam, bombState, timeRemainingSec, blueScore, redScore, events) {
    if (!this.user || !roomCode) return;
    const uid = this.user.uid;
    const ref = doc(this.db, "rooms", roomCode);
    const patch = {
      [`roster.${uid}`]: playerState,
      flagOwnerTeam: ["none", "blue", "red"].includes(flagOwnerTeam) ? flagOwnerTeam : "none",
      bombState: ["idle", "planted", "defused", "exploded"].includes(bombState) ? bombState : "idle",
      timeRemainingSec: Math.max(0, Math.min(1800, Math.round(timeRemainingSec || 0))),
      updatedAt: serverTimestamp(),
    };
    if (typeof blueScore === "number") patch.blueScore = Math.max(0, Math.min(50, Math.round(blueScore)));
    if (typeof redScore === "number") patch.redScore = Math.max(0, Math.min(50, Math.round(redScore)));
    if (Array.isArray(events)) patch.events = events.slice(-12);
    try {
      await updateDoc(ref, patch);
    } catch {}
  }

  async finishMatch(roomCode, winnerTeam, blueScore, redScore) {
    if (!this.user || !roomCode) return;
    const ref = doc(this.db, "rooms", roomCode);
    try {
      await updateDoc(ref, {
        status: "finished",
        winnerTeam: ["none", "blue", "red", "draw"].includes(winnerTeam) ? winnerTeam : "draw",
        blueScore: Math.max(0, Math.min(50, Math.round(blueScore || 0))),
        redScore: Math.max(0, Math.min(50, Math.round(redScore || 0))),
        timeRemainingSec: 0,
        updatedAt: serverTimestamp(),
      });
    } catch {}
  }
}
