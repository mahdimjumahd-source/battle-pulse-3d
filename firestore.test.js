const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE = "alice_uid_001";
const BOB = "bob_uid_002";
const EVE = "eve_uid_003";
const ROOM = "BP7K9X";

const [emulatorHost, emulatorPortStr] = (
  process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085"
).split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

function validProfile(uid) {
  const past = new Date(Date.now() - 2000);
  return {
    userId: uid,
    displayName: "Mahdi",
    selectedCharacter: "voxel",
    level: 1,
    xp: 0,
    kills: 0,
    deaths: 0,
    wins: 0,
    matchesPlayed: 0,
    headshots: 0,
    unlockedWeapons: ["pistol", "rifle", "smg", "sniper", "launcher"],
    unlockedCharacters: ["voxel", "soldier", "robot", "striker", "custom_glb"],
    language: "ar",
    quality: "ultra",
    sensitivity: 1.0,
    autoAim: true,
    soundEnabled: true,
    darkTheme: true,
    controlMode: "touch",
    cameraMode: "tpp",
    renderStyle: "3d",
    targetScore: 35,
    botDifficulty: "hard",
    botCount: 8,
    createdAt: past,
    updatedAt: past,
  };
}

function validRoom(hostUid) {
  const past = new Date(Date.now() - 2000);
  return {
    hostId: hostUid,
    hostName: "Mahdi",
    status: "waiting",
    mapId: "city",
    modeId: "deathmatch",
    language: "ar",
    maxPlayers: 10,
    playerCount: 1,
    targetScore: 35,
    memberUids: [hostUid],
    roster: {
      [hostUid]: {
        name: "Mahdi",
        characterId: "voxel",
        team: "blue",
        weaponId: "rifle",
        x: 0,
        y: 0,
        z: 0,
        ry: 0,
        hp: 100,
        kills: 0,
        deaths: 0,
        alive: true,
      },
    },
    events: [],
    blueScore: 0,
    redScore: 0,
    flagOwnerTeam: "none",
    bombState: "idle",
    timeRemainingSec: 300,
    winnerTeam: "none",
    createdAt: past,
    updatedAt: past,
  };
}

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules, host: emulatorHost, port: emulatorPort },
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  if (testEnv) await testEnv.clearFirestore();
});

test("Unauthenticated users cannot read or write profiles or rooms", async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(db.collection("players").doc(ALICE).get());
  await assertFails(db.collection("players").doc(ALICE).set(validProfile(ALICE)));
  await assertFails(db.collection("rooms").doc(ROOM).get());
  await assertFails(db.collection("rooms").doc(ROOM).set(validRoom(ALICE)));
});

test("Player profile: owner CRUD works, cross-user blocked, ghost field rejected", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE).firestore();
  const bobDb = testEnv.authenticatedContext(BOB).firestore();

  await assertSucceeds(aliceDb.collection("players").doc(ALICE).set(validProfile(ALICE)));
  await assertSucceeds(aliceDb.collection("players").doc(ALICE).get());

  // Owner partial update allowed including cameraMode, quality ultra, botDifficulty, targetScore
  await assertSucceeds(
    aliceDb.collection("players").doc(ALICE).update({
      selectedCharacter: "robot",
      cameraMode: "fps",
      renderStyle: "2d",
      quality: "ultra",
      botDifficulty: "impossible",
      botCount: 10,
      targetScore: 35,
      kills: 5,
      xp: 250,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Invalid targetScore rejected
  await assertFails(
    aliceDb.collection("players").doc(ALICE).update({
      targetScore: 99,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Ghost field rejected
  await assertFails(
    aliceDb.collection("players").doc(ALICE).update({
      isAdmin: true,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Cross-user read & write rejected
  await assertFails(bobDb.collection("players").doc(ALICE).get());
  await assertFails(
    bobDb.collection("players").doc(ALICE).update({
      kills: 999,
      updatedAt: new Date(Date.now() - 500),
    })
  );
  // List blocked on players collection
  await assertFails(aliceDb.collection("players").get());
});

test("Room 5v5 lifecycle: create, friend join, host start, sync telemetry, finish locks room", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE).firestore();
  const bobDb = testEnv.authenticatedContext(BOB).firestore();
  const eveDb = testEnv.authenticatedContext(EVE).firestore();

  // Host creates room
  await assertSucceeds(aliceDb.collection("rooms").doc(ROOM).set(validRoom(ALICE)));

  // Filtered member list succeeds; unfiltered fails
  await assertSucceeds(
    aliceDb.collection("rooms").where("memberUids", "array-contains", ALICE).get()
  );
  await assertFails(aliceDb.collection("rooms").get());

  // Bob joins waiting room
  await assertSucceeds(
    bobDb.collection("rooms").doc(ROOM).update({
      memberUids: [ALICE, BOB],
      playerCount: 2,
      [`roster.${BOB}`]: {
        name: "Friend",
        characterId: "striker",
        team: "red",
        weaponId: "smg",
        x: 10,
        y: 0,
        z: 10,
        ry: 3.14,
        hp: 100,
        kills: 0,
        deaths: 0,
        alive: true,
      },
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Non-host Bob cannot start match
  await assertFails(
    bobDb.collection("rooms").doc(ROOM).update({
      status: "playing",
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Host starts match
  await assertSucceeds(
    aliceDb.collection("rooms").doc(ROOM).update({
      status: "playing",
      timeRemainingSec: 300,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Non-member Eve cannot mutate active match
  await assertFails(
    eveDb.collection("rooms").doc(ROOM).update({
      blueScore: 99,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Member Bob syncs telemetry and score
  await assertSucceeds(
    bobDb.collection("rooms").doc(ROOM).update({
      redScore: 1,
      [`roster.${BOB}.x`]: 12.5,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Host finishes match
  await assertSucceeds(
    aliceDb.collection("rooms").doc(ROOM).update({
      status: "finished",
      winnerTeam: "red",
      redScore: 1,
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Terminal state locking: no further updates after finished
  await assertFails(
    aliceDb.collection("rooms").doc(ROOM).update({
      blueScore: 50,
      updatedAt: new Date(Date.now() - 200),
    })
  );
});

test("Invalid room code rejected", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE).firestore();
  await assertFails(aliceDb.collection("rooms").doc("bad").set(validRoom(ALICE)));
});
