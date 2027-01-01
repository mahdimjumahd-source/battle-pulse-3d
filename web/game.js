import * as THREE from "three";
import { getLang } from "./i18n.js";
import { SoundEngine } from "./audio.js";
import {
  MAX_SAVED_SKINS,
  analyzeSkinDataUrl,
  createCharacterRig,
  createWeaponViewmodel,
  deleteSkinEntry,
  getActiveSkin,
  getActiveSkinId,
  getSavedSkins,
  renderSkinPreview2D,
  saveSkinEntry,
  setActiveSkinId,
  syncExternalSkins,
} from "./characters.js";
import { buildMap } from "./maps.js";
import { ButtonLayoutEditor } from "./layoutEditor.js";

// Tuned realistic movement & jump physics (identical on Mobile & Desktop)
const PHYSICS = {
  GRAVITY: 22.0,
  JUMP_VELOCITY: 8.8, // peak height ≈ v²/(2g) ≈ 1.76m
  GROUND_ACCEL: 16.0,
  GROUND_FRICTION: 12.5,
  AIR_ACCEL: 5.4,
  AIR_FRICTION: 1.4,
  SLIDE_SPEED: 14.0,
  STEP_HEIGHT: 0.65,
  PLAYER_RADIUS: 0.52,
};

const NAME_REGEX = /^[\p{L}\p{N}_\- ]{1,20}$/u;

export function validateUsername(raw) {
  const clean = String(raw || "").trim().replace(/\s+/g, " ");
  if (!clean || clean.length > 20 || !NAME_REGEX.test(clean)) {
    return { valid: false, value: clean };
  }
  return { valid: true, value: clean };
}

// Weapon catalog (1-5)
const WEAPONS = [
  { id: "pistol", dmg: 20, hsMult: 1.8, fireRate: 0.24, mag: 15, maxRes: 999, infiniteRes: true, reload: 1.1, spread: 0.012, recoil: 0.016, range: 65, auto: false },
  { id: "rifle", dmg: 26, hsMult: 1.9, fireRate: 0.12, mag: 30, maxRes: 120, infiniteRes: false, reload: 1.55, spread: 0.015, recoil: 0.02, range: 90, auto: true },
  { id: "smg", dmg: 18, hsMult: 1.6, fireRate: 0.075, mag: 38, maxRes: 152, infiniteRes: false, reload: 1.35, spread: 0.026, recoil: 0.015, range: 55, auto: true },
  { id: "sniper", dmg: 88, hsMult: 2.2, fireRate: 0.95, mag: 6, maxRes: 24, infiniteRes: false, reload: 2.1, spread: 0.002, recoil: 0.06, range: 140, auto: false },
  { id: "launcher", dmg: 95, hsMult: 1.0, fireRate: 1.25, mag: 3, maxRes: 12, infiniteRes: false, reload: 2.3, spread: 0.01, recoil: 0.075, range: 70, auto: false, explosive: true },
];

const isAndroid = typeof window.AndroidBridge !== "undefined";
const storageKey = "battle_pulse_3d_state_v1";

function loadLocalPrefs() {
  try {
    return JSON.parse(localStorage.getItem(storageKey) || "{}");
  } catch {
    return {};
  }
}

function saveLocalPrefs(patch) {
  try {
    const merged = { ...loadLocalPrefs(), ...patch };
    localStorage.setItem(storageKey, JSON.stringify(merged));
  } catch {}
}

class BattlePulseGame {
  constructor() {
    const saved = loadLocalPrefs();
    this.config = {
      isOnline: false,
      roomCode: "",
      mapId: saved.mapId || "city",
      modeId: saved.modeId || "deathmatch",
      characterId: saved.characterId || "voxel",
      playerTeam: "blue",
      playerName: saved.playerName || "Mahdi",
      isHost: true,
      language: saved.language || "ar",
      quality: saved.quality || "medium",
      cameraMode: saved.cameraMode || "fps",
      renderStyle: saved.renderStyle || "3d",
      targetScore: [20, 35, 50].includes(Number(saved.targetScore)) ? Number(saved.targetScore) : 35,
      botDifficulty: saved.botDifficulty || (isAndroid ? "normal" : "easy"),
      botCount: Math.max(5, Math.min(10, Number(saved.botCount) || 7)),
      sensitivity: saved.sensitivity ?? 1.0,
      autoAim: saved.autoAim ?? true,
      soundEnabled: saved.soundEnabled ?? true,
      darkTheme: saved.darkTheme ?? true,
      controlMode: saved.controlMode || "touch",
      silencer: saved.silencer ?? false,
      tppFollowCam: saved.tppFollowCam ?? true,
      myUid: "local_player",
    };

    this.sound = new SoundEngine();
    this.sound.setEnabled(this.config.soundEnabled);

    // Core Three.js state
    this.canvas = document.getElementById("game-canvas");
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 220);
    this.scene.add(this.camera);

    this.renderer = null;
    this.mapData = null;
    this.weaponRig = null;
    this.localPlayerRig = null;
    this.camTransition = this.config.cameraMode === "tpp" ? 1 : 0; // 0 = FPS, 1 = TPP
    this.muzzleLight = new THREE.PointLight(0xffca28, 0, 12);
    this.scene.add(this.muzzleLight);
    this.explosionLight = new THREE.PointLight(0xff5a36, 0, 26);
    this.scene.add(this.explosionLight);

    // Player physics & combat
    this.playerPos = new THREE.Vector3(-18, 1.65, -18);
    this.playerVel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.grounded = true;
    this.crouching = false;
    this.slidingTimer = 0;
    this.maxHp = isAndroid ? 100 : 130;
    this.maxArmor = isAndroid ? 50 : 80;
    this.hp = this.maxHp;
    this.armor = this.maxArmor;
    this.spawnShieldTimer = 0;
    this.kills = 0;
    this.deaths = 0;
    this.headshots = 0;
    this.grenades = 3;
    this.curWeaponIdx = 1;
    this.ammo = WEAPONS.map((w) => ({ mag: w.mag, res: w.maxRes }));
    this.fireCooldown = 0;
    this.reloadingTimer = 0;
    this.adsActive = false;
    this.stepTimer = 0;
    this.animPhase = 0;
    this.recoilPitch = 0;
    this.flashTimer = 0;
    this.hitMarkerTimer = 0;
    this.damageTimer = 0;
    this.shakeAmount = 0;
    this.expLightTimer = 0;

    // Match state
    this.running = false;
    this.paused = false;
    this.matchEnded = false;
    this.blueScore = 0;
    this.redScore = 0;
    this.timeRemaining = 300;
    this.wave = 1;
    this.flagOwner = "none";
    this.bombState = "idle";
    this.bombTimer = 0;
    this.targetScore = this.config.targetScore;
    this.landingDip = 0;
    this.pendingSkin = null;
    this.dustPuffs = [];

    // Entities
    this.bots = []; // ONLY used in single-player! Always [] in online mode.
    this.remotePlayers = new Map(); // Online real players keyed by uid
    this.projectiles = []; // Grenades / launcher rockets
    this.tracers = []; // Bullet trail FX
    this.explosions = []; // Expanding shockwave rings
    this.events = []; // Combat kill feed events
    this.processedHitKeys = new Set();
    this.syncAccum = 0;
    this.lastFrame = performance.now();

    // Inputs & Free Fire movement state
    this.keys = {};
    this.joyVec = { x: 0, y: 0 };
    this.moveVel = new THREE.Vector2(0, 0);
    this.charFacingYaw = 0;
    this.sprintLocked = false;
    this.touchFiring = false;
    this.leftTouchFiring = false;
    this.mouseFiring = false;
    this.joyTouchId = null;
    this.joyOrigin = null;
    this.aimTouchId = null;
    this.aimLast = { x: 0, y: 0 };
    this.fireDragId = null;
    this.fireDragLast = { x: 0, y: 0 };
    this.leftFireTouchId = null;
    this.mouseDragging = false;
    this.mouseDragMoved = false;
    this.mouseLast = { x: 0, y: 0 };

    // Optional Web fallback broadcast channel (real browser tab-to-tab test)
    this.bc = null;

    this.layoutEditor = new ButtonLayoutEditor();

    this.initDom();
    this.exposeBridge();
  }

  initRenderer() {
    if (this.renderer) return true;
    try {
      const highAA = this.config.quality === "high" || this.config.quality === "ultra";
      const gl2 = this.canvas.getContext("webgl2", { antialias: highAA });
      const gl1 = !gl2 ? this.canvas.getContext("webgl") || this.canvas.getContext("experimental-webgl") : null;
      if (!gl2 && !gl1) throw new Error("No WebGL context");

      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        context: gl2 || gl1,
        antialias: highAA,
        powerPreference: "high-performance",
      });
      this.renderer.setPixelRatio(
        this.config.quality === "low" ? 1 : Math.min(window.devicePixelRatio || 1, highAA ? 2 : 1.5)
      );
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.renderer.shadowMap.enabled = this.config.quality !== "low";
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      return true;
    } catch (e) {
      const L = getLang(this.config.language);
      const errEl = document.getElementById("loading-error");
      errEl.textContent = L.noWebgl + " (" + e.message + ")";
      errEl.classList.remove("hidden");
      return false;
    }
  }

  exposeBridge() {
    window.BattlePulseBridge = {
      configureAndStart: async (jsonStr) => {
        try {
          const cfg = typeof jsonStr === "string" ? JSON.parse(jsonStr) : jsonStr;
          if (cfg.characterId === "custom_glb") cfg.characterId = "voxel";
          if (Array.isArray(cfg.savedSkins)) {
            syncExternalSkins(cfg.savedSkins, cfg.activeSkinId || "");
          } else if (typeof cfg.activeSkinId === "string" && cfg.activeSkinId) {
            setActiveSkinId(cfg.activeSkinId);
          }
          delete cfg.savedSkins;
          this.config = { ...this.config, ...cfg };
          this.targetScore = [20, 35, 50].includes(Number(this.config.targetScore)) ? Number(this.config.targetScore) : 35;
          this.config.botCount = Math.max(5, Math.min(10, Number(this.config.botCount) || 7));
          this.camTransition = this.config.cameraMode === "tpp" ? 1 : 0;
          saveLocalPrefs({
            language: this.config.language,
            playerName: this.config.playerName,
            characterId: this.config.characterId,
            quality: this.config.quality,
            cameraMode: this.config.cameraMode,
            renderStyle: this.config.renderStyle,
            targetScore: this.targetScore,
            botDifficulty: this.config.botDifficulty,
            botCount: this.config.botCount,
            sensitivity: this.config.sensitivity,
            autoAim: this.config.autoAim,
            soundEnabled: this.config.soundEnabled,
            darkTheme: this.config.darkTheme,
            controlMode: this.config.controlMode,
          });
          this.applyUiPrefs();
          await this.startMatch();
        } catch (err) {
          console.error("configureAndStart failed", err);
        }
      },
      onRoomUpdate: (jsonStr) => {
        try {
          const room = typeof jsonStr === "string" ? JSON.parse(jsonStr) : jsonStr;
          this.handleOnlineRoomUpdate(room);
        } catch (err) {
          console.warn("onRoomUpdate failed", err);
        }
      },
      setDisplayName: (name) => {
        const res = validateUsername(name);
        if (res.valid) {
          this.config.playerName = res.value;
          saveLocalPrefs({ playerName: res.value });
          this.updatePlayerNameUi();
        }
      },
      setSkinsData: (jsonStr, activeId = "") => {
        try {
          const list = typeof jsonStr === "string" ? JSON.parse(jsonStr) : jsonStr;
          syncExternalSkins(Array.isArray(list) ? list : [], activeId);
          this.renderSavedSkinsUI();
          if (this.running) this.rebuildLocalPlayerRig();
        } catch {}
      },
      setLanguage: (lang) => {
        this.config.language = lang;
        this.applyUiPrefs();
      },
    };
  }

  async boot() {
    document.getElementById("loader-fill").style.width = "65%";
    if (!this.initRenderer()) return;

    if (this.config.characterId === "custom_glb") {
      this.config.characterId = "voxel";
      saveLocalPrefs({ characterId: "voxel" });
    }
    this.applyUiPrefs();

    if (isAndroid && window.AndroidBridge?.requestInitialConfig) {
      window.AndroidBridge.requestInitialConfig();
    } else {
      document.getElementById("loading-overlay").classList.add("hidden");
      document.getElementById("web-lobby").classList.remove("hidden");
    }

    document.getElementById("loader-fill").style.width = "100%";
    this.syncOrientationClass();
    window.addEventListener("resize", () => this.onResize());
    window.addEventListener("orientationchange", () => this.handleOrientationChange());
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", () => this.onResize());
    }
    this.loop(performance.now());
  }

  applyUiPrefs() {
    const L = getLang(this.config.language);
    document.documentElement.lang = this.config.language;
    document.documentElement.dir = this.config.language === "ar" ? "rtl" : "ltr";
    document.body.classList.toggle("theme-dark", !!this.config.darkTheme);
    document.body.classList.toggle("theme-light", !this.config.darkTheme);
    document.body.classList.toggle("ultra-bloom", this.config.quality === "ultra");

    document.getElementById("loading-title").textContent = L.appName;
    document.getElementById("loading-subtitle").textContent = L.loading;
    document.getElementById("pause-title").textContent = L.appName;
    document.getElementById("btn-resume").textContent = L.resume;
    document.getElementById("btn-restart").textContent = L.restart;
    document.getElementById("btn-switch-char").textContent = L.switchChar;
    document.getElementById("btn-exit").textContent = L.exit;
    document.getElementById("lbl-lang").textContent = L.language;
    document.getElementById("lbl-quality").textContent = L.quality;
    document.getElementById("lbl-camera").textContent = L.cameraToggle;
    document.getElementById("lbl-render-style").textContent = L.renderStyle;
    document.getElementById("lbl-target-score").textContent = L.scoreLimit;
    document.getElementById("lbl-bot-diff").textContent = L.botDifficulty;
    document.getElementById("lbl-sens").textContent = L.sensitivity;
    document.getElementById("lbl-autoaim").textContent = L.autoAim;
    document.getElementById("lbl-sound").textContent = L.sound;
    document.getElementById("lbl-music").textContent = L.music;
    document.getElementById("lbl-theme").textContent = L.darkTheme;
    document.getElementById("lbl-silencer").textContent = L.silencer;
    const uploadLbl = document.getElementById("lbl-upload-skin");
    if (uploadLbl) uploadLbl.textContent = L.uploadSkin;
    const profileLbl = document.getElementById("lbl-profile-title");
    if (profileLbl) profileLbl.textContent = L.profileTitle;
    const usernameLbl = document.getElementById("lbl-username");
    if (usernameLbl) usernameLbl.textContent = L.usernameLabel;
    document.getElementById("sb-title").textContent = L.scoreboard;
    document.getElementById("btn-who").textContent = L.founderQ;
    document.getElementById("founder-reply").textContent = L.founderA;
    document.getElementById("btn-result-replay").textContent = L.replay;
    document.getElementById("btn-result-exit").textContent = L.exit;

    document.getElementById("select-lang").value = this.config.language;
    document.getElementById("select-quality").value = this.config.quality;
    document.getElementById("select-camera").value = this.config.cameraMode;
    document.getElementById("select-render-style").value = this.config.renderStyle;
    document.getElementById("select-target-score").value = String(this.targetScore);
    document.getElementById("select-bot-diff").value = this.config.botDifficulty;
    const wlDiff = document.getElementById("wl-diff");
    if (wlDiff) wlDiff.value = this.config.botDifficulty;
    document.getElementById("input-sens").value = this.config.sensitivity;
    document.getElementById("toggle-autoaim").checked = !!this.config.autoAim;
    document.getElementById("toggle-sound").checked = !!this.config.soundEnabled;
    document.getElementById("toggle-theme").checked = !!this.config.darkTheme;
    document.getElementById("toggle-silencer").checked = !!this.config.silencer;

    const camBtn = document.getElementById("btn-camera");
    if (camBtn) camBtn.textContent = this.config.cameraMode === "tpp" ? "TPP" : "FPS";
    document.querySelectorAll(".score-target-val").forEach((el) => { el.textContent = String(this.targetScore); });

    const slots = document.querySelectorAll(".weapon-slot span");
    slots.forEach((sp, i) => { sp.textContent = L.weapons[i] || ""; });

    document.getElementById("minimap-map-name").textContent = L.maps[this.config.mapId] || this.config.mapId;
    document.getElementById("conn-text").textContent = this.config.isOnline ? `${L.online} • ${this.config.roomCode}` : L.local;

    const touchEl = document.getElementById("touch-controls");
    touchEl.classList.toggle("hidden", this.config.controlMode === "keyboard" && !this.layoutEditor?.editing);
    const tppToggle = document.getElementById("toggle-tpp-follow");
    if (tppToggle) tppToggle.checked = this.config.tppFollowCam !== false;

    this.layoutEditor?.apply();
    this.syncLayoutSettingsUi();
    this.sound.setEnabled(this.config.soundEnabled);
    this.updatePlayerNameUi();
    this.updateCharBadge();
    this.renderCharPicker();
    this.renderSavedSkinsUI();
  }

  updatePlayerNameUi() {
    const nameHud = document.getElementById("player-name-hud");
    if (nameHud) nameHud.textContent = this.config.playerName;
    const pauseInput = document.getElementById("input-username");
    if (pauseInput && document.activeElement !== pauseInput) pauseInput.value = this.config.playerName;
    const wlInput = document.getElementById("wl-username-input");
    if (wlInput && document.activeElement !== wlInput) wlInput.value = this.config.playerName;
    const userBadge = document.getElementById("wl-user-badge");
    if (userBadge && this.webOnline?.user) userBadge.textContent = `● ${this.config.playerName}`;
    if (this.localPlayerRig) {
      this.localPlayerRig.updateHpBar(this.hp, this.config.playerName, this.config.playerTeam === "blue" ? "#29b6f6" : "#ff5252");
    }
  }

  async savePlayerUsername(rawName, statusEl) {
    const L = getLang(this.config.language);
    const res = validateUsername(rawName);
    if (!res.valid) {
      if (statusEl) {
        statusEl.textContent = L.nameInvalid;
        statusEl.className = "wl-error";
      }
      this.showPrompt(L.nameInvalid, 2000);
      return false;
    }
    this.config.playerName = res.value;
    saveLocalPrefs({ playerName: res.value });
    this.updatePlayerNameUi();
    if (isAndroid && window.AndroidBridge?.saveDisplayName) {
      window.AndroidBridge.saveDisplayName(res.value);
    }
    if (this.webOnline?.user && this.webOnline.updateDisplayName) {
      this.webOnline.updateDisplayName(res.value).catch(() => {});
    }
    if (this.running && this.config.isOnline) {
      this.syncOnlineState(true);
    }
    if (statusEl) {
      statusEl.textContent = L.nameSaved;
      statusEl.className = "skin-ok-text";
    }
    this.showPrompt(L.nameSaved, 1500);
    return true;
  }

  syncLayoutSettingsUi() {
    if (!this.layoutEditor) return;
    const sizeSel = document.getElementById("select-btn-size");
    const opInput = document.getElementById("input-btn-opacity");
    if (sizeSel) {
      const gs = this.layoutEditor.layout.globalScale;
      sizeSel.value = gs <= 0.88 ? "0.8" : gs >= 1.15 ? "1.25" : "1.0";
    }
    if (opInput) opInput.value = String(this.layoutEditor.layout.opacity.toFixed(2));
  }

  toggleCameraMode(forceMode) {
    const next = forceMode === "fps" || forceMode === "tpp"
      ? forceMode
      : this.config.cameraMode === "tpp" ? "fps" : "tpp";
    this.config.cameraMode = next;
    saveLocalPrefs({ cameraMode: next });
    if (isAndroid && window.AndroidBridge?.saveCameraMode) {
      window.AndroidBridge.saveCameraMode(next);
    }
    this.applyUiPrefs();
    const L = getLang(this.config.language);
    this.showPrompt(next === "tpp" ? L.tpp : L.fps, 1200);
  }

  rebuildLocalPlayerRig() {
    if (this.localPlayerRig?.group) {
      this.scene.remove(this.localPlayerRig.group);
    }
    const shadows = this.config.quality !== "low";
    this.localPlayerRig = createCharacterRig(
      this.config.characterId,
      this.config.playerTeam,
      shadows,
      this.config.renderStyle,
      false
    );
    this.localPlayerRig.group.visible = this.camTransition > 0.12;
    this.localPlayerRig.updateHpBar(this.hp, this.config.playerName, this.config.playerTeam === "blue" ? "#29b6f6" : "#ff5252");
    this.scene.add(this.localPlayerRig.group);
  }

  updateCharBadge() {
    const L = getLang(this.config.language);
    const activeSkin = this.config.characterId === "custom_skin" ? getActiveSkin() : null;
    document.getElementById("char-badge").textContent = activeSkin
      ? activeSkin.name
      : (L.chars[this.config.characterId] || this.config.characterId);
  }

  renderCharPicker() {
    const L = getLang(this.config.language);
    const grid = document.getElementById("char-quick-grid");
    if (!grid) return;
    grid.innerHTML = "";
    ["voxel", "custom_skin", "soldier", "robot", "striker"].forEach((cid) => {
      const btn = document.createElement("button");
      btn.className = "char-chip" + (this.config.characterId === cid ? " active" : "");
      btn.textContent = L.chars[cid] || cid;
      btn.onclick = () => {
        this.config.characterId = cid;
        saveLocalPrefs({ characterId: cid });
        const wlChar = document.getElementById("wl-char");
        if (wlChar) wlChar.value = cid;
        this.updateCharBadge();
        this.renderCharPicker();
        this.rebuildLocalPlayerRig();
        if (isAndroid && window.AndroidBridge?.saveCharacterSelection) {
          window.AndroidBridge.saveCharacterSelection(cid);
        }
      };
      grid.appendChild(btn);
    });
  }

  renderSavedSkinsUI() {
    const skins = getSavedSkins();
    const activeId = getActiveSkinId();
    ["saved-skins-grid", "wl-saved-skins-grid"].forEach((containerId) => {
      const el = document.getElementById(containerId);
      if (!el) return;
      el.innerHTML = "";
      if (skins.length === 0) {
        const empty = document.createElement("div");
        empty.className = "wl-hint";
        empty.textContent = "لا توجد سكنات محفوظة بعد (القالب الأبيض جاهز)";
        el.appendChild(empty);
        return;
      }
      skins.forEach((s) => {
        const card = document.createElement("div");
        card.className = "skin-card" + (s.id === activeId && this.config.characterId === "custom_skin" ? " active" : "");
        const img = document.createElement("img");
        img.src = s.thumbUrl || s.dataUrl;
        img.alt = s.name;
        img.className = "skin-thumb";
        const name = document.createElement("span");
        name.className = "skin-name";
        name.textContent = s.name;
        const del = document.createElement("button");
        del.type = "button";
        del.className = "skin-del-btn";
        del.textContent = "✕";
        del.onclick = (ev) => {
          ev.stopPropagation();
          const left = deleteSkinEntry(s.id);
          if (left.length === 0 && this.config.characterId === "custom_skin") {
            this.config.characterId = "voxel";
            saveLocalPrefs({ characterId: "voxel" });
          }
          if (isAndroid && window.AndroidBridge?.deleteSkin) {
            window.AndroidBridge.deleteSkin(s.id);
          }
          this.updateCharBadge();
          this.renderCharPicker();
          this.renderSavedSkinsUI();
          if (this.running) this.rebuildLocalPlayerRig();
        };
        card.onclick = () => {
          setActiveSkinId(s.id);
          this.config.characterId = "custom_skin";
          saveLocalPrefs({ characterId: "custom_skin" });
          const wlChar = document.getElementById("wl-char");
          if (wlChar) wlChar.value = "custom_skin";
          if (isAndroid && window.AndroidBridge?.selectActiveSkin) {
            window.AndroidBridge.selectActiveSkin(s.id);
          }
          this.updateCharBadge();
          this.renderCharPicker();
          this.renderSavedSkinsUI();
          if (this.running) this.rebuildLocalPlayerRig();
          this.showPrompt(`✓ ${s.name}`, 1200);
        };
        card.append(img, name, del);
        el.appendChild(card);
      });
    });
  }

  async handleSkinFileUpload(file, prefix) {
    if (!file) return;
    if (!file.type.includes("png") && !file.name.toLowerCase().endsWith(".png")) {
      this.showPrompt("يرجى رفع صورة PNG فقط", 2000);
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || "");
      const info = await analyzeSkinDataUrl(dataUrl);
      if (!info) {
        this.showPrompt("تعذّر قراءة صورة السكن", 2000);
        return;
      }
      this.pendingSkin = {
        dataUrl,
        thumbUrl: info.thumbUrl,
        width: info.width,
        height: info.height,
        isLegacy: info.isLegacy,
        hasOuterLayer: info.hasOuterLayer,
        defaultName: file.name.replace(/\.png$/i, "").slice(0, 20) || "Skin",
      };
      const wrap = document.getElementById(`${prefix}-skin-preview-wrap`);
      const canvas = document.getElementById(`${prefix}-skin-preview-canvas`);
      const meta = document.getElementById(`${prefix}-skin-meta`);
      const nameInput = document.getElementById(`${prefix}-skin-name`);
      if (wrap) wrap.classList.remove("hidden");
      if (canvas) renderSkinPreview2D(canvas, info.img, info.isLegacy);
      if (meta) {
        const layers = info.hasOuterLayer ? " + طبقة خارجية" : "";
        meta.textContent = `${info.formatLabel}${layers}`;
      }
      if (nameInput) nameInput.value = this.pendingSkin.defaultName;
    };
    reader.readAsDataURL(file);
  }

  confirmPendingSkin(prefix) {
    if (!this.pendingSkin) return;
    const nameInput = document.getElementById(`${prefix}-skin-name`);
    const skinName = (nameInput?.value || this.pendingSkin.defaultName || "Skin").trim().slice(0, 20);
    const entry = saveSkinEntry({
      name: skinName,
      dataUrl: this.pendingSkin.dataUrl,
      thumbUrl: this.pendingSkin.thumbUrl,
      isLegacy: this.pendingSkin.isLegacy,
      hasOuterLayer: this.pendingSkin.hasOuterLayer,
      width: this.pendingSkin.width,
      height: this.pendingSkin.height,
    });
    this.config.characterId = "custom_skin";
    saveLocalPrefs({ characterId: "custom_skin" });
    const wlChar = document.getElementById("wl-char");
    if (wlChar) wlChar.value = "custom_skin";
    if (isAndroid && window.AndroidBridge?.saveSkinFromWeb) {
      window.AndroidBridge.saveSkinFromWeb(entry.id, entry.name, entry.dataUrl, entry.thumbUrl);
    }
    const wrap = document.getElementById(`${prefix}-skin-preview-wrap`);
    if (wrap) wrap.classList.add("hidden");
    this.pendingSkin = null;
    this.updateCharBadge();
    this.renderCharPicker();
    this.renderSavedSkinsUI();
    if (this.running) this.rebuildLocalPlayerRig();
    this.showPrompt(`✓ ${entry.name} (${getSavedSkins().length}/${MAX_SAVED_SKINS})`, 1800);
  }

  clearSceneObjects() {
    if (this.mapData?.group) this.scene.remove(this.mapData.group);
    if (this.localPlayerRig?.group) {
      this.scene.remove(this.localPlayerRig.group);
      this.localPlayerRig = null;
    }
    this.bots.forEach((b) => this.scene.remove(b.rig.group));
    this.bots = [];
    this.remotePlayers.forEach((rp) => this.scene.remove(rp.rig.group));
    this.remotePlayers.clear();
    this.projectiles.forEach((p) => this.scene.remove(p.mesh));
    this.projectiles = [];
    this.tracers.forEach((t) => this.scene.remove(t.line));
    this.tracers = [];
    this.explosions.forEach((e) => this.scene.remove(e.mesh));
    this.explosions = [];
    this.dustPuffs.forEach((d) => this.scene.remove(d.mesh));
    this.dustPuffs = [];
  }

  async startMatch() {
    document.getElementById("loading-overlay").classList.add("hidden");
    document.getElementById("web-lobby").classList.add("hidden");
    document.getElementById("result-modal").classList.add("hidden");
    document.getElementById("pause-modal").classList.add("hidden");
    document.getElementById("hud").classList.remove("hidden");

    this.clearSceneObjects();
    this.mapData = buildMap(this.scene, this.config.mapId, this.config.quality);
    this.switchWeapon(this.curWeaponIdx, true);

    const spawns = this.config.playerTeam === "red" ? this.mapData.redSpawns : this.mapData.blueSpawns;
    const sp = spawns[0].clone();
    this.playerPos.set(sp.x, 1.65, sp.z);
    this.yaw = this.config.playerTeam === "red" ? 0 : Math.PI;
    this.charFacingYaw = this.yaw;
    this.pitch = 0;
    this.playerVel.set(0, 0, 0);
    this.moveVel.set(0, 0);
    this.sprintLocked = false;

    this.maxHp = (!isAndroid && !this.config.isOnline) ? 130 : 100;
    this.maxArmor = (!isAndroid && !this.config.isOnline) ? 80 : 50;
    this.hp = this.maxHp;
    this.armor = this.maxArmor;
    this.spawnShieldTimer = 1.8;
    this.kills = 0;
    this.deaths = 0;
    this.headshots = 0;
    this.grenades = 3;
    this.ammo = WEAPONS.map((w) => ({ mag: w.mag, res: w.maxRes }));
    this.targetScore = [20, 35, 50].includes(Number(this.config.targetScore)) ? Number(this.config.targetScore) : 35;
    this.blueScore = 0;
    this.redScore = 0;
    this.timeRemaining = this.config.modeId === "survival" ? 600 : 300;
    this.wave = 1;
    this.flagOwner = "none";
    this.bombState = "idle";
    this.bombTimer = 0;
    this.events = [];
    this.matchEnded = false;
    this.paused = false;
    this.running = true;
    this.rebuildLocalPlayerRig();

    // CRITICAL: Spawn AI bots ONLY in single-player! ZERO bots in online 5v5 mode!
    if (!this.config.isOnline) {
      this.spawnSoloBots();
    }

    this.applyUiPrefs();
    this.updateHud();
    this.addKillFeed(
      this.config.isOnline
        ? `Online Room ${this.config.roomCode} • Live (Max ${this.targetScore})`
        : `${getLang(this.config.language).maps[this.config.mapId]} • ${this.config.modeId.toUpperCase()} • ${this.targetScore}`
    );
  }

  getDifficultyProfile() {
    const d = this.config.botDifficulty || (isAndroid ? "normal" : "easy");
    if (d === "easy") return { acc: 0.14, dmgScale: 0.42, cdScale: 2.1, spdScale: 0.72 };
    if (d === "hard") return { acc: 0.52, dmgScale: 1.15, cdScale: 0.82, spdScale: 1.12 };
    if (d === "impossible") return { acc: 0.74, dmgScale: 1.5, cdScale: 0.62, spdScale: 1.3 };
    return { acc: 0.28, dmgScale: 0.68, cdScale: 1.45, spdScale: 0.9 };
  }

  hasLineOfSight(fromPos, toPos) {
    if (!this.mapData || !this.mapData.colliders?.length) return true;
    const dx = toPos.x - fromPos.x;
    const dz = toPos.z - fromPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2) return true;
    const steps = Math.min(18, Math.ceil(dist / 2.2));
    const probe = new THREE.Vector3();
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      probe.set(fromPos.x + dx * t, 1.1, fromPos.z + dz * t);
      for (const box of this.mapData.colliders) {
        if (box.containsPoint(probe)) return false;
      }
    }
    return true;
  }

  spawnSoloBots() {
    const totalCount = Math.max(5, Math.min(10, Number(this.config.botCount) || 7));
    const enemyCount = this.config.modeId === "survival" ? Math.min(10, 4 + this.wave) : Math.max(3, totalCount - 2);
    const allyCount = this.config.modeId === "survival" ? 0 : Math.max(1, totalCount - enemyCount);
    const chars = ["voxel", "soldier", "robot", "striker"];
    const roles = ["normal", "sniper", "rusher"];
    const shadows = this.config.quality !== "low";
    const style = this.config.renderStyle || "3d";
    const L = getLang(this.config.language);

    for (let i = 0; i < enemyCount; i++) {
      const sp = this.mapData.redSpawns[i % this.mapData.redSpawns.length].clone();
      sp.x += (Math.random() - 0.5) * 4.5;
      sp.z += (Math.random() - 0.5) * 4.5;
      const isBoss = i === enemyCount - 1;
      const role = isBoss ? "boss" : roles[i % 3];
      const cid = isBoss ? "robot" : chars[i % chars.length];
      const maxHp = isBoss ? 240 : role === "rusher" ? 115 : 95;
      const botName = isBoss ? `★ ${L.boss} ★` : `CS-${role.toUpperCase()}-${i + 1}`;
      const rig = createCharacterRig(cid, "red", shadows, style, isBoss);
      rig.group.position.set(sp.x, 0, sp.z);
      rig.updateHpBar(maxHp, botName, "#ff5252");
      this.scene.add(rig.group);
      this.bots.push({
        id: `bot_e_${i}_${Date.now()}`,
        name: botName,
        team: "red",
        role,
        isBoss,
        charId: cid,
        rig,
        pos: sp,
        hp: maxHp,
        maxHp,
        alive: true,
        respawnTimer: 0,
        fireCd: 1.0 + Math.random() * 1.4,
        target: sp.clone(),
        moveTimer: 0,
        strafeDir: Math.random() > 0.5 ? 1 : -1,
        kills: 0,
        deaths: 0,
      });
    }

    for (let i = 0; i < allyCount; i++) {
      const sp = this.mapData.blueSpawns[(i + 1) % this.mapData.blueSpawns.length].clone();
      const cid = chars[(i + 1) % chars.length];
      const botName = `ALLY-${i + 1}`;
      const rig = createCharacterRig(cid, "blue", shadows, style, false);
      rig.group.position.set(sp.x, 0, sp.z);
      rig.updateHpBar(100, botName, "#29b6f6");
      this.scene.add(rig.group);
      this.bots.push({
        id: `bot_a_${i}_${Date.now()}`,
        name: botName,
        team: "blue",
        role: "normal",
        isBoss: false,
        charId: cid,
        rig,
        pos: sp,
        hp: 100,
        maxHp: 100,
        alive: true,
        respawnTimer: 0,
        fireCd: 1.3,
        target: sp.clone(),
        moveTimer: 0,
        strafeDir: 1,
        kills: 0,
        deaths: 0,
      });
    }
  }

  switchWeapon(idx, force = false) {
    if (idx < 0 || idx >= WEAPONS.length) return;
    if (!force && idx === this.curWeaponIdx) return;
    this.curWeaponIdx = idx;
    this.reloadingTimer = 0;
    this.adsActive = false;
    document.getElementById("scope-overlay").classList.add("hidden");

    if (this.weaponRig?.group) this.camera.remove(this.weaponRig.group);
    this.weaponRig = createWeaponViewmodel(WEAPONS[idx].id, this.config.silencer);
    this.camera.add(this.weaponRig.group);

    document.querySelectorAll(".weapon-slot").forEach((b, i) => b.classList.toggle("active", i === idx));
    this.updateHud();
  }

  startReload() {
    const w = WEAPONS[this.curWeaponIdx];
    const st = this.ammo[this.curWeaponIdx];
    if (this.reloadingTimer > 0 || st.mag >= w.mag) return;
    if (!w.infiniteRes && st.res <= 0) return;
    this.reloadingTimer = w.reload;
    this.sound.playReload();
    this.showPrompt(getLang(this.config.language).reloading, w.reload * 1000);
  }

  fireWeapon() {
    if (this.reloadingTimer > 0 || this.fireCooldown > 0 || !this.running || this.paused) return;
    const w = WEAPONS[this.curWeaponIdx];
    const st = this.ammo[this.curWeaponIdx];
    if (st.mag <= 0) {
      this.startReload();
      return;
    }

    st.mag--;
    this.fireCooldown = w.fireRate;
    this.sound.playShot(w.id, this.config.silencer);
    this.recoilPitch += w.recoil * (this.adsActive ? 0.45 : 1.0);
    this.flashTimer = 0.055;
    if (this.weaponRig) {
      this.weaponRig.flash.visible = true;
      this.weaponRig.group.position.z = this.weaponRig.basePos.z + 0.09;
    }
    if (this.config.quality === "high" || this.config.quality === "ultra") {
      this.muzzleLight.intensity = this.config.quality === "ultra" ? 3.5 : 2.0;
      this.muzzleLight.position.copy(this.playerPos).add(new THREE.Vector3(-Math.sin(this.yaw) * 0.9, -0.1, -Math.cos(this.yaw) * 0.9));
    }

    // Explosive grenade launcher projectile
    if (w.explosive) {
      this.spawnProjectile(true);
      this.updateHud();
      return;
    }

    // Optional light Auto-Aim nudge toward closest visible enemy near crosshair
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    if (this.config.autoAim) {
      let bestTarget = null;
      let bestDot = 0.965;
      const targets = this.config.isOnline
        ? [...this.remotePlayers.values()].filter((rp) => rp.team !== this.config.playerTeam && rp.alive)
        : this.bots.filter((b) => b.team === "red" && b.alive);
      targets.forEach((t) => {
        const chest = new THREE.Vector3(t.pos.x, t.pos.y + 1.25, t.pos.z);
        const dir = chest.sub(this.camera.position).normalize();
        const dot = forward.dot(dir);
        if (dot > bestDot) {
          bestDot = dot;
          bestTarget = dir;
        }
      });
      if (bestTarget) forward.lerp(bestTarget, 0.72).normalize();
    }

    // Spread
    const spread = this.adsActive ? w.spread * 0.25 : w.spread;
    forward.x += (Math.random() - 0.5) * spread;
    forward.y += (Math.random() - 0.5) * spread;
    forward.z += (Math.random() - 0.5) * spread;
    forward.normalize();

    // Origin starts slightly past player head in TPP so player doesn't raycast their own back
    const rayOrigin = this.camTransition > 0.25
      ? this.camera.position.clone().addScaledVector(forward, 3.2 * this.camTransition)
      : this.camera.position.clone();
    const raycaster = new THREE.Raycaster(rayOrigin, forward, 0.2, w.range);
    let endPt = rayOrigin.clone().addScaledVector(forward, w.range);

    // Check enemy hits
    const enemyMeshes = [];
    const lookup = new Map();
    if (this.config.isOnline) {
      this.remotePlayers.forEach((rp) => {
        if (rp.team !== this.config.playerTeam && rp.alive) {
          rp.rig.group.traverse((c) => {
            if (c.isMesh) { enemyMeshes.push(c); lookup.set(c, rp); }
          });
        }
      });
    } else {
      this.bots.forEach((b) => {
        if (b.team === "red" && b.alive) {
          b.rig.group.traverse((c) => {
            if (c.isMesh) { enemyMeshes.push(c); lookup.set(c, b); }
          });
        }
      });
    }

    const hits = raycaster.intersectObjects(enemyMeshes, false);
    if (hits.length > 0) {
      const hit = hits[0];
      endPt = hit.point;
      const target = lookup.get(hit.object);
      const isHead = !!hit.object.userData.isHead || (hit.point.y - target.pos.y) > 1.42;
      const dmg = Math.round(w.dmg * (isHead ? w.hsMult : 1.0));
      this.applyHitToTarget(target, dmg, isHead);
    }

    // Tracer FX
    const startPt = this.camera.position.clone().addScaledVector(forward, 0.6);
    startPt.y -= 0.08;
    const lineGeo = new THREE.BufferGeometry().setFromPoints([startPt, endPt]);
    const line = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: this.config.silencer ? 0x00e5ff : 0xffd54f, transparent: true, opacity: 0.75 })
    );
    this.scene.add(line);
    this.tracers.push({ line, life: 0.07 });

    if (st.mag === 0) this.startReload();
    this.updateHud();
  }

  applyHitToTarget(target, dmg, isHead) {
    this.sound.playHit(isHead);
    this.hitMarkerTimer = 0.16;
    const hm = document.getElementById("hit-marker");
    hm.classList.remove("hidden");
    hm.classList.toggle("headshot", isHead);
    if (isHead) {
      document.getElementById("headshot-flash").classList.remove("hidden");
      setTimeout(() => document.getElementById("headshot-flash").classList.add("hidden"), 110);
    }

    if (this.config.isOnline) {
      // Broadcast hit event to room via Kotlin/Firestore
      const evt = {
        type: "hit",
        from: this.config.myUid,
        to: target.uid,
        dmg,
        hs: isHead,
        t: Date.now(),
      };
      this.events.push(evt);
      if (this.events.length > 12) this.events.shift();
      target.hp = Math.max(0, target.hp - dmg);
      if (target.hp <= 0) {
        this.kills++;
        if (isHead) this.headshots++;
        if (this.config.playerTeam === "blue") this.blueScore = Math.min(this.targetScore, this.blueScore + 1);
        else this.redScore = Math.min(this.targetScore, this.redScore + 1);
        this.addKillFeed(`${this.config.playerName} ⊕ ${target.name}${isHead ? " ★" : ""}`);
      }
      this.syncOnlineState(true);
      if (this.blueScore >= this.targetScore) this.endMatch("blue", true);
      else if (this.redScore >= this.targetScore) this.endMatch("red", true);
      return;
    }

    // Single-player bot hit
    target.hp -= dmg;
    target.rig.updateHpBar(Math.max(0, target.hp), target.name, "#ff5252");
    if (target.hp <= 0 && target.alive) {
      target.alive = false;
      target.deaths++;
      target.rig.group.visible = false;
      target.respawnTimer = this.config.modeId === "survival" ? 999 : 4.2;
      this.kills++;
      if (isHead) this.headshots++;
      this.blueScore = Math.min(this.targetScore, this.blueScore + (target.isBoss ? 2 : 1));
      this.addKillFeed(`${this.config.playerName} ⊕ ${target.name}${isHead ? " ★HS" : ""}`);

      if (this.config.modeId === "survival") {
        const aliveEnemies = this.bots.filter((b) => b.team === "red" && b.alive).length;
        if (aliveEnemies === 0) {
          this.wave++;
          this.hp = Math.min(100, this.hp + 35);
          this.grenades = Math.min(5, this.grenades + 1);
          this.showPrompt(`${getLang(this.config.language).wave} ${this.wave}!`, 2200);
          this.spawnSoloBots();
        }
      } else if (this.blueScore >= this.targetScore) {
        this.endMatch("blue", true);
      }
    }
  }

  throwGrenade() {
    if (this.grenades <= 0 || !this.running || this.paused) return;
    this.grenades--;
    this.spawnProjectile(false);
    this.updateHud();
  }

  spawnProjectile(isRocket) {
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(isRocket ? 0.14 : 0.12, 8, 8),
      new THREE.MeshBasicMaterial({ color: isRocket ? 0xff5a36 : 0x00e676 })
    );
    mesh.position.copy(this.camera.position).addScaledVector(dir, 0.8);
    this.scene.add(mesh);
    this.projectiles.push({
      mesh,
      vel: dir.multiplyScalar(isRocket ? 28 : 16).add(new THREE.Vector3(0, isRocket ? 1.5 : 5.5, 0)),
      fuse: isRocket ? 1.8 : 1.7,
      radius: isRocket ? 7.5 : 8.5,
      dmg: isRocket ? 95 : 105,
    });
  }

  detonate(pos, radius, maxDmg) {
    this.sound.playExplosion();
    this.shakeAmount = 0.25;

    const ring = new THREE.Mesh(
      new THREE.SphereGeometry(1, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xff7043, transparent: true, opacity: 0.65, wireframe: false })
    );
    ring.position.copy(pos);
    this.scene.add(ring);
    this.explosions.push({ mesh: ring, life: 0.4, maxR: radius });
    if (this.config.quality !== "low") {
      this.explosionLight.position.copy(pos);
      this.explosionLight.intensity = this.config.quality === "ultra" ? 6.0 : 3.2;
      this.expLightTimer = 0.25;
    }

    const targets = this.config.isOnline
      ? [...this.remotePlayers.values()].filter((rp) => rp.team !== this.config.playerTeam && rp.alive)
      : this.bots.filter((b) => b.team === "red" && b.alive);

    targets.forEach((t) => {
      const dist = t.pos.distanceTo(pos);
      if (dist <= radius) {
        const dmg = Math.round(maxDmg * (1 - dist / radius));
        this.applyHitToTarget(t, dmg, false);
      }
    });
  }

  damagePlayer(dmg) {
    if (!this.running || this.matchEnded || this.spawnShieldTimer > 0) return;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, Math.round(dmg * 0.45));
      this.armor -= absorbed;
      dmg -= absorbed;
    }
    this.hp = Math.max(0, this.hp - dmg);
    this.damageTimer = 0.28;
    document.getElementById("damage-vignette").classList.remove("hidden");
    if (this.hp <= 0) {
      this.deaths++;
      this.redScore = Math.min(this.targetScore, this.redScore + 1);
      this.addKillFeed(`Enemy ⊕ ${this.config.playerName}`);
      if (this.config.modeId === "survival") {
        this.endMatch("red");
        return;
      }
      // Respawn at team spawn with brief spawn protection
      const spawns = this.config.playerTeam === "red" ? this.mapData.redSpawns : this.mapData.blueSpawns;
      const sp = spawns[Math.floor(Math.random() * spawns.length)];
      this.playerPos.set(sp.x, 1.65, sp.z);
      this.hp = this.maxHp || 100;
      this.armor = this.maxArmor || 50;
      this.spawnShieldTimer = 1.8;
      if (this.redScore >= this.targetScore) this.endMatch("red", true);
    }
    this.updateHud();
  }

  // Spawn subtle dust puff ring on jump / landing
  spawnDustPuff(x, y, z, scale = 1.0) {
    const geo = new THREE.RingGeometry(0.18, 0.42, 12);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xdce6f2,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.04, z);
    mesh.scale.setScalar(scale * 0.6);
    this.scene.add(mesh);
    this.dustPuffs.push({ mesh, life: 0.28, maxLife: 0.28, scale });
  }

  tryJump() {
    if (!this.running || this.paused || !this.grounded) return;
    this.playerVel.y = PHYSICS.JUMP_VELOCITY;
    this.grounded = false;
    this.crouching = false;
    this.slidingTimer = 0;
    this.sound.playJump?.();
    const eyeH = 1.65;
    this.spawnDustPuff(this.playerPos.x, Math.max(0, this.playerPos.y - eyeH), this.playerPos.z, 0.85);
  }

  computeGroundY(x, z, feetY, radius = PHYSICS.PLAYER_RADIUS) {
    let groundY = 0;
    if (!this.mapData?.colliders) return groundY;
    const minX = x - radius;
    const maxX = x + radius;
    const minZ = z - radius;
    const maxZ = z + radius;
    for (const box of this.mapData.colliders) {
      if (maxX > box.min.x && minX < box.max.x && maxZ > box.min.z && minZ < box.max.z) {
        if (box.max.y <= feetY + PHYSICS.STEP_HEIGHT + 0.08 && box.max.y > groundY && box.max.y <= 3.6) {
          groundY = box.max.y;
        }
      }
    }
    return groundY;
  }

  checkWallCollision(pos, radius = PHYSICS.PLAYER_RADIUS, feetY = 0) {
    if (!this.mapData) return false;
    const pBox = new THREE.Box3(
      new THREE.Vector3(pos.x - radius, feetY + PHYSICS.STEP_HEIGHT + 0.05, pos.z - radius),
      new THREE.Vector3(pos.x + radius, feetY + 1.72, pos.z + radius)
    );
    return this.mapData.colliders.some((box) => box.intersectsBox(pBox));
  }

  lerpAngle(current, target, t) {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * t;
  }

  updatePlayer(dt) {
    // Free Fire-style 360° camera-relative omnidirectional input
    let fwd = 0;
    let strafe = 0;
    if (this.keys["KeyW"] || this.keys["ArrowUp"]) fwd += 1;
    if (this.keys["KeyS"] || this.keys["ArrowDown"]) fwd -= 1;
    if (this.keys["KeyA"] || this.keys["ArrowLeft"]) strafe -= 1;
    if (this.keys["KeyD"] || this.keys["ArrowRight"]) strafe += 1;
    fwd -= this.joyVec.y;
    strafe += this.joyVec.x;

    let inputLen = Math.hypot(fwd, strafe);
    // Cancel sprint lock when pulling strongly backward
    if (this.sprintLocked && fwd < -0.55) {
      this.sprintLocked = false;
      const sb = document.getElementById("btn-sprint");
      if (sb) sb.classList.remove("active");
    }
    // Auto-run forward when Sprint Lock is engaged with no stick deflection
    if (this.sprintLocked && inputLen < 0.1) {
      fwd = 1;
      strafe = 0;
      inputLen = 1;
    }

    if (inputLen > 1) {
      fwd /= inputLen;
      strafe /= inputLen;
      inputLen = 1;
    }

    const joyMag = Math.hypot(this.joyVec.x, this.joyVec.y);
    const sprinting = inputLen > 0.08 && (
      this.sprintLocked ||
      !!(this.keys["ShiftLeft"] || this.keys["ShiftRight"]) ||
      joyMag > 0.82
    );

    // Reflect sprint visual glow on floating joystick & toggle
    const joyBase = document.getElementById("joystick-base");
    if (joyBase) joyBase.classList.toggle("sprint-active", sprinting && (joyMag > 0.82 || this.sprintLocked));
    const sprintBtn = document.getElementById("btn-sprint");
    if (sprintBtn) sprintBtn.classList.toggle("active", this.sprintLocked);

    const maxSpeed = this.slidingTimer > 0 ? PHYSICS.SLIDE_SPEED : this.crouching ? 4.9 : sprinting ? 10.2 : 7.0;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const desiredVx = (-sinY * fwd + cosY * strafe) * maxSpeed;
    const desiredVz = (-cosY * fwd - sinY * strafe) * maxSpeed;

    // Realistic Ground vs Air acceleration & friction (identical Mobile & Desktop)
    const accel = this.grounded
      ? (inputLen > 0.05 ? PHYSICS.GROUND_ACCEL : PHYSICS.GROUND_FRICTION)
      : (inputLen > 0.05 ? PHYSICS.AIR_ACCEL : PHYSICS.AIR_FRICTION);
    const blend = Math.min(1, dt * accel);
    this.moveVel.x += (desiredVx - this.moveVel.x) * blend;
    this.moveVel.y += (desiredVz - this.moveVel.y) * blend;

    const moveX = this.moveVel.x * dt;
    const moveZ = this.moveVel.y * dt;
    const eyeH = this.crouching || this.slidingTimer > 0 ? 1.05 : 1.65;
    const feetY = Math.max(0, this.playerPos.y - eyeH);

    const nextX = this.playerPos.clone();
    nextX.x += moveX;
    if (!this.checkWallCollision(nextX, PHYSICS.PLAYER_RADIUS, feetY)) {
      this.playerPos.x = nextX.x;
    } else {
      this.moveVel.x *= 0.12;
    }

    const nextZ = this.playerPos.clone();
    nextZ.z += moveZ;
    if (!this.checkWallCollision(nextZ, PHYSICS.PLAYER_RADIUS, feetY)) {
      this.playerPos.z = nextZ.z;
    } else {
      this.moveVel.y *= 0.12;
    }

    // Gravity, Single Jump, Step-up & Cover-top landing
    const wasGrounded = this.grounded;
    const prevVy = this.playerVel.y;
    const groundY = this.computeGroundY(this.playerPos.x, this.playerPos.z, feetY);
    const targetEyeY = groundY + eyeH;

    this.playerVel.y -= PHYSICS.GRAVITY * dt;
    this.playerPos.y += this.playerVel.y * dt;
    if (this.playerPos.y <= targetEyeY) {
      this.playerPos.y = targetEyeY;
      this.playerVel.y = 0;
      this.grounded = true;
      if (!wasGrounded && prevVy < -3.5) {
        this.sound.playLand?.();
        this.landingDip = Math.min(0.24, Math.abs(prevVy) * 0.02);
        this.spawnDustPuff(this.playerPos.x, groundY, this.playerPos.z, 1.25);
      }
    } else if (this.playerPos.y > targetEyeY + 0.12) {
      this.grounded = false;
    }

    if (this.slidingTimer > 0) this.slidingTimer -= dt;
    this.landingDip *= Math.max(0, 1 - dt * 10);

    // Recoil recovery
    this.recoilPitch *= 0.84;
    const finalPitch = Math.max(-1.3, Math.min(1.3, this.pitch + this.recoilPitch));

    // Head bob & steps
    const speedMag = Math.hypot(this.moveVel.x, this.moveVel.y);
    const moving = speedMag > 0.45;
    if (moving && this.grounded) {
      this.animPhase += dt * (sprinting ? 1.32 : Math.max(0.75, speedMag / 7.0));
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.sound.playStep(this.config.mapId);
        this.stepTimer = sprinting ? 0.29 : 0.43;
      }
    }

    const isFiring = this.mouseFiring || this.touchFiring || this.leftTouchFiring;
    const bob = moving && this.grounded ? Math.sin(this.animPhase * 11) * 0.045 : 0;
    const shakeX = this.shakeAmount > 0 ? (Math.random() - 0.5) * this.shakeAmount : 0;
    const shakeY = this.shakeAmount > 0 ? (Math.random() - 0.5) * this.shakeAmount : 0;
    this.shakeAmount = Math.max(0, this.shakeAmount - dt * 0.9);

    // Smooth FPS <-> TPP camera transition
    const desiredCam = this.config.cameraMode === "tpp" ? 1 : 0;
    this.camTransition += (desiredCam - this.camTransition) * Math.min(1, dt * 10);

    const fpsPos = new THREE.Vector3(this.playerPos.x + shakeX, this.playerPos.y + bob - this.landingDip + shakeY, this.playerPos.z);

    // Over-the-right-shoulder TPP camera with wall collision pullback
    const backDist = 3.45;
    const rightOffset = 0.66;
    const tppIdeal = new THREE.Vector3(
      this.playerPos.x + sinY * backDist + cosY * rightOffset,
      Math.max(1.2, this.playerPos.y + 0.55 - finalPitch * 1.15 - this.landingDip),
      this.playerPos.z + cosY * backDist - sinY * rightOffset
    );
    if (this.camTransition > 0.02 && this.mapData) {
      for (let s = 1; s >= 0.25; s -= 0.15) {
        const probe = fpsPos.clone().lerp(tppIdeal, s);
        if (!this.checkWallCollision(probe, 0.28, 0)) {
          tppIdeal.copy(probe);
          break;
        }
      }
    }

    this.camera.position.copy(fpsPos.lerp(tppIdeal, this.camTransition));
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = finalPitch;

    if (this.spawnShieldTimer > 0) this.spawnShieldTimer = Math.max(0, this.spawnShieldTimer - dt);

    // TPP character facing: follows camera yaw so character always stays viewed from behind when rotating!
    if (this.config.tppFollowCam !== false || isFiring || this.adsActive) {
      this.charFacingYaw = this.lerpAngle(this.charFacingYaw, this.yaw, Math.min(1, dt * 18));
    } else if (moving) {
      const moveYaw = Math.atan2(-this.moveVel.x, -this.moveVel.y);
      this.charFacingYaw = this.lerpAngle(this.charFacingYaw, moveYaw, Math.min(1, dt * 11));
    }

    // Local Player 3D/2D Rig visible in TPP, hidden in FPS
    if (this.localPlayerRig) {
      const showBody = this.camTransition > 0.12;
      this.localPlayerRig.group.visible = showBody;
      if (showBody) {
        this.localPlayerRig.group.position.set(this.playerPos.x, Math.max(0, this.playerPos.y - eyeH), this.playerPos.z);
        this.localPlayerRig.group.rotation.y = this.charFacingYaw;
        const pState = !this.grounded
          ? (this.playerVel.y > 0.3 ? "jump" : "fall")
          : isFiring ? "shoot" : moving ? (sprinting ? "run" : "walk") : "idle";
        this.localPlayerRig.animate(dt, pState, this.animPhase);
        this.localPlayerRig.updateHpBar(this.hp, this.config.playerName, this.config.playerTeam === "blue" ? "#29b6f6" : "#ff5252");
      }
    }

    // FOV for ADS / Sniper scope
    const targetFov = this.adsActive
      ? WEAPONS[this.curWeaponIdx].id === "sniper" ? 26 : 48
      : sprinting && moving ? 80 : 72;
    this.camera.fov += (targetFov - this.camera.fov) * 0.22;
    this.camera.updateProjectionMatrix();

    // Weapon viewmodel visible only in FPS (hidden in TPP and Sniper ADS)
    if (this.weaponRig) {
      this.weaponRig.group.position.z += (this.weaponRig.basePos.z - this.weaponRig.group.position.z) * 0.25;
      this.weaponRig.group.position.y =
        this.weaponRig.basePos.y + (this.reloadingTimer > 0 ? -0.14 : bob * 0.45);
      this.weaponRig.group.visible =
        this.camTransition < 0.2 && !(this.adsActive && WEAPONS[this.curWeaponIdx].id === "sniper");
    }

    // Firing / Reload timers
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.reloadingTimer > 0) {
      this.reloadingTimer -= dt;
      if (this.reloadingTimer <= 0) {
        const w = WEAPONS[this.curWeaponIdx];
        const st = this.ammo[this.curWeaponIdx];
        if (w.infiniteRes) {
          st.mag = w.mag;
        } else {
          const need = w.mag - st.mag;
          const take = Math.min(need, st.res);
          st.mag += take;
          st.res -= take;
        }
        this.updateHud();
      }
    }

    if (isFiring && (WEAPONS[this.curWeaponIdx].auto || this.fireCooldown <= 0)) {
      this.fireWeapon();
    }

    // Objectives (CTF / Defuse)
    this.updateObjectives(dt);
  }

  updateObjectives(dt) {
    const L = getLang(this.config.language);
    const banner = document.getElementById("objective-banner");
    if (this.config.modeId === "capture" && this.mapData) {
      const distRedFlag = this.playerPos.distanceTo(this.mapData.redFlag.position);
      const distBlueFlag = this.playerPos.distanceTo(this.mapData.blueFlag.position);
      if (distRedFlag < 3.0 && this.flagOwner !== "blue") {
        this.flagOwner = "blue";
        this.showPrompt(L.flagTaken, 1800);
      }
      if (this.flagOwner === "blue" && distBlueFlag < 3.2) {
        this.flagOwner = "none";
        this.blueScore = Math.min(this.targetScore, this.blueScore + 5);
        this.showPrompt("+5 CTF!", 1800);
        if (this.blueScore >= this.targetScore) this.endMatch("blue", true);
      }
      banner.textContent = `🚩 ${this.flagOwner === "blue" ? L.flagTaken : "CTF"}`;
      banner.classList.remove("hidden");
    } else if (this.config.modeId === "defuse" && this.mapData) {
      const distSite = this.playerPos.distanceTo(this.mapData.bombSite.position);
      if (this.bombState === "idle" && distSite < 3.2) {
        this.bombState = "planted";
        this.bombTimer = 25;
        this.showPrompt(L.bombPlanted, 2000);
      }
      if (this.bombState === "planted") {
        this.bombTimer -= dt;
        banner.textContent = `💣 ${Math.ceil(this.bombTimer)}s`;
        banner.classList.remove("hidden");
        if (this.bombTimer <= 0) {
          this.bombState = "exploded";
          this.blueScore = Math.min(this.targetScore, this.blueScore + 10);
          this.detonate(this.mapData.bombSite.position, 14, 40);
          if (this.blueScore >= this.targetScore) this.endMatch("blue", true);
        }
      }
    } else if (this.config.modeId === "survival") {
      banner.textContent = `${L.wave} ${this.wave}`;
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }

  updateBots(dt) {
    if (this.config.isOnline) return; // Zero bots online!
    const arena = this.mapData.arenaHalf - 3;
    const diff = this.getDifficultyProfile();

    this.bots.forEach((b) => {
      if (!b.alive) {
        b.respawnTimer -= dt;
        if (b.respawnTimer <= 0) {
          const sp = (b.team === "red" ? this.mapData.redSpawns : this.mapData.blueSpawns)[Math.floor(Math.random() * 4)].clone();
          b.pos.copy(sp);
          b.hp = b.maxHp || 100;
          b.alive = true;
          b.rig.group.visible = true;
          b.rig.updateHpBar(b.hp, b.name, b.team === "blue" ? "#29b6f6" : "#ff5252");
        }
        return;
      }

      const toPlayer = new THREE.Vector3(this.playerPos.x - b.pos.x, 0, this.playerPos.z - b.pos.z);
      const distPlayer = toPlayer.length();

      b.moveTimer -= dt;
      if (b.moveTimer <= 0 || b.pos.distanceTo(b.target) < 1.6) {
        b.moveTimer = 1.6 + Math.random() * 2.2;
        b.strafeDir = Math.random() > 0.5 ? 1 : -1;
        if (b.team === "red") {
          // CS-style cover seeking when hurt, flanking when healthy
          if (b.hp < b.maxHp * 0.4 && Math.random() < 0.7) {
            const away = toPlayer.clone().negate().normalize();
            b.target.set(
              b.pos.x + away.x * 10 + (Math.random() - 0.5) * 6,
              0,
              b.pos.z + away.z * 10 + (Math.random() - 0.5) * 6
            );
          } else if (b.role === "sniper") {
            const keepDist = toPlayer.clone().normalize().multiplyScalar(-14);
            b.target.set(this.playerPos.x + keepDist.x + (Math.random() - 0.5) * 8, 0, this.playerPos.z + keepDist.z + (Math.random() - 0.5) * 8);
          } else if (b.role === "rusher" || b.isBoss) {
            b.target.set(this.playerPos.x + (Math.random() - 0.5) * 7, 0, this.playerPos.z + (Math.random() - 0.5) * 7);
          } else if (Math.random() < 0.7) {
            b.target.set(this.playerPos.x + (Math.random() - 0.5) * 14, 0, this.playerPos.z + (Math.random() - 0.5) * 14);
          } else {
            b.target.set((Math.random() - 0.5) * arena * 1.4, 0, (Math.random() - 0.5) * arena * 1.4);
          }
        } else {
          // Allies patrol & assist near player
          b.target.set(this.playerPos.x + (Math.random() - 0.5) * 18, 0, this.playerPos.z + (Math.random() - 0.5) * 18);
        }
        b.target.x = Math.max(-arena, Math.min(arena, b.target.x));
        b.target.z = Math.max(-arena, Math.min(arena, b.target.z));
      }

      const dir = b.target.clone().sub(b.pos);
      dir.y = 0;
      const baseSpd = b.role === "rusher" ? 5.6 : b.role === "sniper" ? 3.2 : b.isBoss ? 4.9 : 4.2;
      const spd = baseSpd * diff.spdScale;
      if (dir.length() > 0.3) {
        dir.normalize();
        const tryPos = b.pos.clone().addScaledVector(dir, spd * dt);
        if (!this.checkWallCollision(tryPos, 0.5)) {
          b.pos.copy(tryPos);
        } else {
          // Strafe around cover
          const perp = new THREE.Vector3(-dir.z * b.strafeDir, 0, dir.x * b.strafeDir);
          const strafePos = b.pos.clone().addScaledVector(perp, spd * dt);
          if (!this.checkWallCollision(strafePos, 0.5)) b.pos.copy(strafePos);
          b.moveTimer = 0;
        }
      }

      b.rig.group.position.set(b.pos.x, 0, b.pos.z);
      b.rig.group.rotation.y = Math.atan2(-toPlayer.x, -toPlayer.z);

      let animState = "walk";
      const engageRange = b.role === "sniper" ? 44 : b.isBoss ? 34 : 28;
      if (b.team === "red" && distPlayer < engageRange) {
        // CS-style strafing during gunfight
        if (distPlayer < 18) {
          const strafeVec = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x).normalize().multiplyScalar(b.strafeDir * spd * 0.45 * dt);
          const spTry = b.pos.clone().add(strafeVec);
          if (!this.checkWallCollision(spTry, 0.5)) b.pos.copy(spTry);
        }
        b.fireCd -= dt;
        if (b.fireCd <= 0 && this.hasLineOfSight(b.pos, this.playerPos)) {
          animState = "shoot";
          const baseCd = b.role === "sniper" ? 2.4 : b.role === "rusher" ? 1.05 : b.isBoss ? 0.95 : 1.55;
          b.fireCd = baseCd * diff.cdScale;
          const acc = b.role === "sniper" ? Math.min(0.84, diff.acc + 0.12) : diff.acc;
          if (Math.random() < acc) {
            const baseDmg = b.role === "sniper" ? 17 : b.isBoss ? 13 : 9;
            this.damagePlayer(Math.round(baseDmg * diff.dmgScale));
          }
        }
      }
      b.rig.animate(dt, animState, this.animPhase + b.pos.x * 0.1);
    });
  }

  handleOnlineRoomUpdate(room) {
    if (!room || !this.config.isOnline) return;
    if (typeof room.targetScore === "number") this.targetScore = Math.min(50, Math.max(20, room.targetScore));
    if (typeof room.blueScore === "number") this.blueScore = Math.min(this.targetScore, room.blueScore);
    if (typeof room.redScore === "number") this.redScore = Math.min(this.targetScore, room.redScore);
    if (typeof room.timeRemainingSec === "number") this.timeRemaining = room.timeRemainingSec;
    if (room.status === "finished" && !this.matchEnded) {
      this.endMatch(room.winnerTeam || "draw", true);
      return;
    }

    const roster = room.roster || {};
    const seen = new Set();
    const shadows = this.config.quality !== "low";

    Object.entries(roster).forEach(([uid, p]) => {
      if (uid === this.config.myUid) return;
      seen.add(uid);
      let rp = this.remotePlayers.get(uid);
      if (!rp || rp.characterId !== p.characterId || rp.renderStyle !== this.config.renderStyle) {
        if (rp) this.scene.remove(rp.rig.group);
        const rig = createCharacterRig(p.characterId || "voxel", p.team || "red", shadows, this.config.renderStyle, false);
        this.scene.add(rig.group);
        rp = {
          uid,
          name: p.name || "Friend",
          characterId: p.characterId || "voxel",
          renderStyle: this.config.renderStyle,
          team: p.team || "red",
          rig,
          pos: new THREE.Vector3(p.x || 0, 0, p.z || 0),
          targetPos: new THREE.Vector3(p.x || 0, 0, p.z || 0),
          ry: p.ry || 0,
          hp: p.hp ?? 100,
          alive: p.alive !== false,
          kills: p.kills || 0,
          deaths: p.deaths || 0,
        };
        this.remotePlayers.set(uid, rp);
      }
      rp.targetPos.set(p.x || 0, 0, p.z || 0);
      rp.ry = p.ry || 0;
      rp.hp = p.hp ?? 100;
      rp.alive = p.alive !== false;
      rp.firing = !!p.firing;
      rp.kills = p.kills || 0;
      rp.deaths = p.deaths || 0;
      rp.rig.group.visible = rp.alive;
      rp.rig.updateHpBar(rp.hp, rp.name, rp.team === "blue" ? "#29b6f6" : "#ff5252");
    });

    // Remove disconnected players
    for (const [uid, rp] of this.remotePlayers.entries()) {
      if (!seen.has(uid)) {
        this.scene.remove(rp.rig.group);
        this.remotePlayers.delete(uid);
      }
    }

    // Apply incoming hit events targeting local player
    if (Array.isArray(room.events) && this.running && !this.matchEnded) {
      room.events.forEach((evt) => {
        if (!evt || evt.type !== "hit" || evt.to !== this.config.myUid) return;
        const key = `${evt.from}_${evt.to}_${evt.t}`;
        if (this.processedHitKeys.has(key)) return;
        this.processedHitKeys.add(key);
        if (this.processedHitKeys.size > 60) {
          const first = this.processedHitKeys.values().next().value;
          this.processedHitKeys.delete(first);
        }
        if (typeof evt.dmg === "number" && evt.dmg > 0) {
          this.damagePlayer(Math.min(120, Math.round(evt.dmg)));
        }
      });
    }
    this.updateHud();
  }

  syncOnlineState(force = false) {
    if (!this.config.isOnline) return;
    if (!force && this.syncAccum < 0.25) return;
    this.syncAccum = 0;

    const payload = {
      name: this.config.playerName,
      characterId: this.config.characterId,
      team: this.config.playerTeam,
      weaponId: WEAPONS[this.curWeaponIdx].id,
      x: Number(this.playerPos.x.toFixed(2)),
      y: 0,
      z: Number(this.playerPos.z.toFixed(2)),
      ry: Number(this.charFacingYaw.toFixed(2)),
      hp: Math.round(this.hp),
      kills: this.kills,
      deaths: this.deaths,
      alive: this.hp > 0,
      crouching: this.crouching,
      firing: !!(this.mouseFiring || this.touchFiring || this.leftTouchFiring),
    };

    if (isAndroid && window.AndroidBridge?.syncRoomPlayer) {
      window.AndroidBridge.syncRoomPlayer(
        this.config.roomCode,
        JSON.stringify(payload),
        this.flagOwner,
        this.bombState,
        Math.round(this.timeRemaining)
      );
    } else if (this.webOnline && this.config.roomCode) {
      this.webOnline.syncPlayerState(
        this.config.roomCode,
        payload,
        this.flagOwner,
        this.bombState,
        Math.round(this.timeRemaining),
        this.blueScore,
        this.redScore,
        this.events
      );
    }
  }

  updateEffects(dt) {
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        if (this.weaponRig) this.weaponRig.flash.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }
    if (this.expLightTimer > 0) {
      this.expLightTimer -= dt;
      this.explosionLight.intensity = Math.max(0, this.expLightTimer * 22);
    }
    if (this.mapData?.particles) {
      this.mapData.particles.rotation.y += dt * 0.035;
    }
    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer -= dt;
      if (this.hitMarkerTimer <= 0) document.getElementById("hit-marker").classList.add("hidden");
    }
    if (this.damageTimer > 0) {
      this.damageTimer -= dt;
      if (this.damageTimer <= 0) document.getElementById("damage-vignette").classList.add("hidden");
    }

    // Smooth remote players with real walk/run/shoot animation inference
    this.remotePlayers.forEach((rp) => {
      const dist = rp.pos.distanceTo(rp.targetPos);
      rp.pos.lerp(rp.targetPos, 0.22);
      rp.rig.group.position.copy(rp.pos);
      rp.rig.group.rotation.y = this.lerpAngle(rp.rig.group.rotation.y, rp.ry, 0.22);
      const rState = rp.firing ? "shoot" : dist > 0.35 ? "run" : dist > 0.05 ? "walk" : "idle";
      rp.rig.animate(dt, rState, this.animPhase + (rp.pos.x + rp.pos.z) * 0.12);
    });

    // Tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      this.tracers[i].life -= dt;
      if (this.tracers[i].life <= 0) {
        this.scene.remove(this.tracers[i].line);
        this.tracers.splice(i, 1);
      }
    }

    // Projectiles (grenades / rockets)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.vel.y -= 16 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.15) {
        p.mesh.position.y = 0.15;
        p.vel.y *= -0.45;
        p.vel.x *= 0.72;
        p.vel.z *= 0.72;
      }
      p.fuse -= dt;
      if (p.fuse <= 0) {
        this.detonate(p.mesh.position.clone(), p.radius, p.dmg);
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Explosions
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const e = this.explosions[i];
      e.life -= dt;
      const pct = 1 - Math.max(0, e.life / 0.4);
      e.mesh.scale.setScalar(1 + pct * e.maxR * 0.7);
      e.mesh.material.opacity = 0.65 * (1 - pct);
      if (e.life <= 0) {
        this.scene.remove(e.mesh);
        this.explosions.splice(i, 1);
      }
    }

    // Jump / Landing Dust Puffs
    for (let i = this.dustPuffs.length - 1; i >= 0; i--) {
      const d = this.dustPuffs[i];
      d.life -= dt;
      const pct = 1 - Math.max(0, d.life / d.maxLife);
      d.mesh.scale.setScalar(d.scale * (0.6 + pct * 2.1));
      d.mesh.material.opacity = 0.48 * (1 - pct);
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        this.dustPuffs.splice(i, 1);
      }
    }
  }

  drawMinimap() {
    const c = document.getElementById("minimap-canvas");
    if (!c || !this.mapData) return;
    const ctx = c.getContext("2d");
    const size = c.width;
    const half = this.mapData.arenaHalf;
    const toPx = (v) => ((v + half) / (half * 2)) * size;

    ctx.fillStyle = "#081224";
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = "rgba(0,229,255,0.22)";
    ctx.strokeRect(1, 1, size - 2, size - 2);

    // Flags / Bomb
    ctx.fillStyle = "#29b6f6";
    ctx.fillRect(toPx(-22) - 3, toPx(-22) - 3, 6, 6);
    ctx.fillStyle = "#ff5252";
    ctx.fillRect(toPx(22) - 3, toPx(22) - 3, 6, 6);

    const drawDot = (x, z, color, r = 3) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(toPx(x), toPx(z), r, 0, Math.PI * 2);
      ctx.fill();
    };

    if (this.config.isOnline) {
      this.remotePlayers.forEach((rp) => {
        if (rp.alive) drawDot(rp.pos.x, rp.pos.z, rp.team === "blue" ? "#29b6f6" : "#ff5252", 3.5);
      });
    } else {
      this.bots.forEach((b) => {
        if (b.alive) drawDot(b.pos.x, b.pos.z, b.team === "blue" ? "#29b6f6" : "#ff5252", 3);
      });
    }

    // Player chevron
    const px = toPx(this.playerPos.x);
    const pz = toPx(this.playerPos.z);
    ctx.fillStyle = "#00e676";
    ctx.beginPath();
    ctx.arc(px, pz, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#00e676";
    ctx.beginPath();
    ctx.moveTo(px, pz);
    ctx.lineTo(px - Math.sin(this.yaw) * 11, pz - Math.cos(this.yaw) * 11);
    ctx.stroke();
  }

  updateHud() {
    const L = getLang(this.config.language);
    const w = WEAPONS[this.curWeaponIdx];
    const st = this.ammo[this.curWeaponIdx];
    document.getElementById("score-blue").textContent = this.blueScore;
    document.getElementById("score-red").textContent = this.redScore;
    const mins = String(Math.floor(Math.max(0, this.timeRemaining) / 60)).padStart(2, "0");
    const secs = String(Math.floor(Math.max(0, this.timeRemaining) % 60)).padStart(2, "0");
    document.getElementById("match-timer").textContent = `${mins}:${secs}`;
    document.getElementById("hp-value").textContent = Math.round(this.hp);
    document.getElementById("hp-bar").style.width = `${Math.max(0, Math.min(100, (this.hp / (this.maxHp || 100)) * 100))}%`;
    document.getElementById("armor-bar").style.width = `${Math.max(0, Math.min(100, (this.armor / (this.maxArmor || 50)) * 100))}%`;
    document.getElementById("kd-mini").textContent = `${this.kills} / ${this.deaths}`;
    document.getElementById("weapon-name").textContent = L.weapons[this.curWeaponIdx] || w.id;
    document.getElementById("ammo-cur").textContent = st.mag;
    document.getElementById("ammo-res").textContent = w.infiniteRes ? "∞" : st.res;
    document.getElementById("grenade-count").textContent = `💣 ${this.grenades}`;
    document.getElementById("attach-badge").textContent = this.config.silencer ? "SILENCER" : "OPTIC";
  }

  addKillFeed(msg) {
    const feed = document.getElementById("kill-feed");
    const el = document.createElement("div");
    el.className = "kill-item";
    el.textContent = msg;
    feed.prepend(el);
    while (feed.children.length > 4) feed.removeChild(feed.lastChild);
    setTimeout(() => el.remove(), 4500);
  }

  showPrompt(text, ms = 1400) {
    const p = document.getElementById("center-prompt");
    p.textContent = text;
    p.classList.remove("hidden");
    clearTimeout(this._promptTimer);
    this._promptTimer = setTimeout(() => p.classList.add("hidden"), ms);
  }

  renderScoreboard() {
    const container = document.getElementById("scoreboard-content");
    const rows = [
      { name: this.config.playerName + " ★", team: this.config.playerTeam, kills: this.kills, deaths: this.deaths },
    ];
    if (this.config.isOnline) {
      this.remotePlayers.forEach((rp) => rows.push({ name: rp.name, team: rp.team, kills: rp.kills, deaths: rp.deaths }));
    } else {
      this.bots.forEach((b) => rows.push({ name: b.name, team: b.team, kills: b.kills, deaths: b.deaths }));
    }
    rows.sort((a, b) => b.kills - a.kills);
    container.innerHTML = `<table class="sb-table"><thead><tr><th>#</th><th>Player</th><th>K</th><th>D</th></tr></thead><tbody>${rows
      .map(
        (r, i) =>
          `<tr><td>${i + 1}</td><td class="${r.team === "blue" ? "sb-blue" : "sb-red"}">${r.name}</td><td>${r.kills}</td><td>${r.deaths}</td></tr>`
      )
      .join("")}</tbody></table>`;
  }

  endMatch(winnerTeam, hitCap = false) {
    if (this.matchEnded) return;
    this.matchEnded = true;
    this.running = false;
    const L = getLang(this.config.language);
    const won = winnerTeam === this.config.playerTeam || (winnerTeam === "draw" && this.kills >= this.deaths);
    let title = winnerTeam === "draw" ? L.draw : won ? L.victory : L.defeat;
    if (won && hitCap) {
      title = (L.congratsTarget || "مبروك! وصلت إلى {score} نقطة!").replace("{score}", String(this.targetScore));
    }
    document.getElementById("result-title").textContent = title;
    document.getElementById("result-score").textContent = `${this.blueScore}/${this.targetScore} : ${this.redScore}/${this.targetScore}`;
    document.getElementById("result-stats").innerHTML = `K: ${this.kills} • D: ${this.deaths} • HS: ${this.headshots}`;
    document.getElementById("result-modal").classList.remove("hidden");

    if (isAndroid && window.AndroidBridge?.onMatchEnded) {
      window.AndroidBridge.onMatchEnded(this.kills, this.deaths, this.headshots, won, winnerTeam, this.blueScore, this.redScore);
    } else if (this.config.isOnline && this.config.isHost && this.webOnline && this.config.roomCode) {
      this.webOnline.finishMatch(this.config.roomCode, winnerTeam, this.blueScore, this.redScore);
    }
  }

  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    if (this.running && !this.paused && !this.matchEnded) {
      this.timeRemaining = Math.max(0, this.timeRemaining - dt);
      if (this.timeRemaining <= 0) {
        this.endMatch(this.blueScore > this.redScore ? "blue" : this.redScore > this.blueScore ? "red" : "draw");
      }
      this.updatePlayer(dt);
      this.updateBots(dt);
      this.updateEffects(dt);
      this.drawMinimap();
      this.updateHud();

      this.syncAccum += dt;
      this.syncOnlineState(false);
    }

    if (this.renderer) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  syncOrientationClass() {
    const isPortrait = window.innerHeight >= window.innerWidth;
    document.body.classList.toggle("is-portrait", isPortrait);
    document.body.classList.toggle("is-landscape", !isPortrait);
  }

  handleOrientationChange() {
    // Reset active touch IDs so held fingers don't jump yaw/pitch or stick joystick across rotation
    this.joyTouchId = null;
    this.joyOrigin = null;
    this.aimTouchId = null;
    this.fireDragId = null;
    this.leftFireTouchId = null;
    this.joyVec = { x: 0, y: 0 };
    this.touchFiring = false;
    this.leftTouchFiring = false;
    const base = document.getElementById("joystick-base");
    const knob = document.getElementById("joystick-knob");
    if (base) {
      base.style.left = "";
      base.style.top = "";
      base.style.bottom = "";
      base.classList.remove("active", "sprint-active");
    }
    if (knob) knob.style.transform = "translate(-50%, -50%)";

    // Preserve yaw, pitch, playerPos, and camera mode — only update aspect & canvas dimensions
    this.onResize();
    setTimeout(() => this.onResize(), 120);
    setTimeout(() => this.onResize(), 300);
  }

  onResize() {
    this.syncOrientationClass();
    if (!this.renderer) return;
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  initDom() {
    // Desktop keyboard
    window.addEventListener("keydown", (e) => {
      this.keys[e.code] = true;
      if (e.code === "Space" && this.running && !this.paused && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        this.tryJump();
      }
      if (e.code === "ControlLeft" || e.code === "KeyC") {
        this.crouching = !this.crouching;
        if (this.keys["ShiftLeft"]) this.slidingTimer = 0.5;
      }
      if (e.code === "KeyR") this.startReload();
      if (e.code === "KeyG") this.throwGrenade();
      if (e.code === "KeyV" && this.running) this.toggleCameraMode();
      if (e.code.startsWith("Digit")) {
        const idx = parseInt(e.code.replace("Digit", ""), 10) - 1;
        if (idx >= 0 && idx < 5) this.switchWeapon(idx);
      }
      if (e.code === "Escape" && this.running) this.togglePause();
    });
    window.addEventListener("keyup", (e) => { this.keys[e.code] = false; });

    // Desktop Mouse: Pointer Lock (on click) + Drag-to-Look fallback (works in ALL modes & iframes!)
    const startMouseLook = (e) => {
      if (!this.running || this.paused || this.layoutEditor?.editing) return;
      this.sound.unlock();
      if (e.button === 2) {
        this.adsActive = !this.adsActive;
        document.getElementById("scope-overlay").classList.toggle("hidden", !(this.adsActive && WEAPONS[this.curWeaponIdx].id === "sniper"));
        return;
      }
      this.mouseDragging = true;
      this.mouseDragMoved = false;
      this.mouseLast = { x: e.clientX, y: e.clientY };

      if (!isAndroid && document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
        try { this.canvas.requestPointerLock(); } catch {}
      }
      if (document.pointerLockElement === this.canvas && e.button === 0) {
        this.mouseFiring = true;
      }
    };
    this.canvas.addEventListener("mousedown", startMouseLook);
    document.getElementById("aim-zone").addEventListener("mousedown", startMouseLook);

    window.addEventListener("mouseup", (e) => {
      if (this.mouseDragging && !this.mouseDragMoved && e.button === 0 && this.running && !this.paused && document.pointerLockElement !== this.canvas) {
        // Quick tap without drag fires a single shot
        this.fireWeapon();
      }
      this.mouseDragging = false;
      this.mouseFiring = false;
    });
    window.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("mousemove", (e) => {
      if (!this.running || this.paused || this.layoutEditor?.editing) return;
      if (document.pointerLockElement === this.canvas) {
        this.yaw -= e.movementX * 0.0026 * this.config.sensitivity;
        this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch - e.movementY * 0.0024 * this.config.sensitivity));
      } else if (this.mouseDragging) {
        const dx = e.clientX - this.mouseLast.x;
        const dy = e.clientY - this.mouseLast.y;
        this.mouseLast = { x: e.clientX, y: e.clientY };
        if (Math.hypot(dx, dy) > 1.5) this.mouseDragMoved = true;
        this.yaw -= dx * 0.0046 * this.config.sensitivity;
        this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch - dy * 0.0042 * this.config.sensitivity));
      }
    });

    // Floating 360° Touch Joystick (Free Fire style: centers where thumb lands)
    const joyZone = document.getElementById("joystick-zone");
    const joyBase = document.getElementById("joystick-base");
    const joyKnob = document.getElementById("joystick-knob");
    const resetJoyVisual = () => {
      joyBase.style.left = "";
      joyBase.style.top = "";
      joyBase.style.bottom = "";
      joyBase.classList.remove("active", "sprint-active");
      joyKnob.style.transform = "translate(-50%, -50%)";
    };
    joyZone.addEventListener("touchstart", (e) => {
      e.preventDefault();
      this.sound.unlock();
      if (this.joyTouchId !== null) return;
      const t = e.changedTouches[0];
      const zr = joyZone.getBoundingClientRect();
      const bw = joyBase.offsetWidth || 112;
      const bh = joyBase.offsetHeight || 112;
      const ox = Math.max(bw / 2 + 4, Math.min(zr.width - bw / 2 - 4, t.clientX - zr.left));
      const oy = Math.max(bh / 2 + 4, Math.min(zr.height - bh / 2 - 4, t.clientY - zr.top));
      this.joyTouchId = t.identifier;
      this.joyOrigin = { x: zr.left + ox, y: zr.top + oy };
      joyBase.style.left = `${ox - bw / 2}px`;
      joyBase.style.top = `${oy - bh / 2}px`;
      joyBase.style.bottom = "auto";
      joyBase.classList.add("active");
    }, { passive: false });
    joyZone.addEventListener("touchmove", (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this.joyTouchId && this.joyOrigin) {
          const dx = t.clientX - this.joyOrigin.x;
          const dy = t.clientY - this.joyOrigin.y;
          const maxR = 46;
          const dist = Math.hypot(dx, dy);
          const clamped = Math.min(maxR, dist);
          const nx = dist > 0 ? dx / dist : 0;
          const ny = dist > 0 ? dy / dist : 0;
          this.joyVec.x = (nx * clamped) / maxR;
          this.joyVec.y = (ny * clamped) / maxR;
          joyKnob.style.transform = `translate(calc(-50% + ${nx * clamped}px), calc(-50% + ${ny * clamped}px))`;
        }
      }
    }, { passive: false });
    const resetJoy = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.joyTouchId) {
          this.joyTouchId = null;
          this.joyOrigin = null;
          this.joyVec = { x: 0, y: 0 };
          resetJoyVisual();
        }
      }
    };
    joyZone.addEventListener("touchend", resetJoy);
    joyZone.addEventListener("touchcancel", resetJoy);

    // Multi-touch Aim Drag
    const aimZone = document.getElementById("aim-zone");
    aimZone.addEventListener("touchstart", (e) => {
      this.sound.unlock();
      if (this.aimTouchId !== null) return;
      const t = e.changedTouches[0];
      this.aimTouchId = t.identifier;
      this.aimLast = { x: t.clientX, y: t.clientY };
    }, { passive: true });
    aimZone.addEventListener("touchmove", (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.aimTouchId) {
          const dx = t.clientX - this.aimLast.x;
          const dy = t.clientY - this.aimLast.y;
          this.aimLast = { x: t.clientX, y: t.clientY };
          this.yaw -= dx * 0.0052 * this.config.sensitivity;
          this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch - dy * 0.0044 * this.config.sensitivity));
        }
      }
    }, { passive: true });
    const clearAim = (e) => {
      for (const t of e.changedTouches) if (t.identifier === this.aimTouchId) this.aimTouchId = null;
    };
    aimZone.addEventListener("touchend", clearAim);
    aimZone.addEventListener("touchcancel", clearAim);

    // Pro Right Fire button with Drag-Shoot (aim while holding fire!)
    const fireBtn = document.getElementById("btn-fire");
    fireBtn.addEventListener("touchstart", (e) => {
      e.preventDefault();
      this.sound.unlock();
      const t = e.changedTouches[0];
      this.fireDragId = t.identifier;
      this.fireDragLast = { x: t.clientX, y: t.clientY };
      this.touchFiring = true;
    }, { passive: false });
    fireBtn.addEventListener("touchmove", (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this.fireDragId) {
          const dx = t.clientX - this.fireDragLast.x;
          const dy = t.clientY - this.fireDragLast.y;
          this.fireDragLast = { x: t.clientX, y: t.clientY };
          this.yaw -= dx * 0.0048 * this.config.sensitivity;
          this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch - dy * 0.0042 * this.config.sensitivity));
        }
      }
    }, { passive: false });
    const endRightFire = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.fireDragId) {
          this.fireDragId = null;
          this.touchFiring = false;
        }
      }
    };
    fireBtn.addEventListener("touchend", endRightFire);
    fireBtn.addEventListener("touchcancel", endRightFire);
    fireBtn.addEventListener("mousedown", () => { this.touchFiring = true; });
    fireBtn.addEventListener("mouseup", () => { this.touchFiring = false; });

    // Secondary Left Fire button (Free Fire claw / thumb-run shooting)
    const fireLeftBtn = document.getElementById("btn-fire-left");
    if (fireLeftBtn) {
      fireLeftBtn.addEventListener("touchstart", (e) => {
        e.preventDefault();
        this.sound.unlock();
        this.leftFireTouchId = e.changedTouches[0].identifier;
        this.leftTouchFiring = true;
      }, { passive: false });
      const endLeftFire = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === this.leftFireTouchId) {
            this.leftFireTouchId = null;
            this.leftTouchFiring = false;
          }
        }
      };
      fireLeftBtn.addEventListener("touchend", endLeftFire);
      fireLeftBtn.addEventListener("touchcancel", endLeftFire);
      fireLeftBtn.addEventListener("mousedown", () => { this.leftTouchFiring = true; });
      fireLeftBtn.addEventListener("mouseup", () => { this.leftTouchFiring = false; });
    }

    // Sprint Lock toggle
    const sprintBtn = document.getElementById("btn-sprint");
    if (sprintBtn) {
      sprintBtn.addEventListener("touchstart", (e) => {
        e.preventDefault();
        this.sprintLocked = !this.sprintLocked;
        sprintBtn.classList.toggle("active", this.sprintLocked);
      }, { passive: false });
      sprintBtn.onclick = () => {
        this.sprintLocked = !this.sprintLocked;
        sprintBtn.classList.toggle("active", this.sprintLocked);
      };
    }

    document.getElementById("btn-ads").onclick = () => {
      this.adsActive = !this.adsActive;
      document.getElementById("scope-overlay").classList.toggle("hidden", !(this.adsActive && WEAPONS[this.curWeaponIdx].id === "sniper"));
    };
    document.getElementById("btn-jump").onclick = () => this.tryJump();
    document.getElementById("btn-jump").addEventListener("touchstart", (e) => {
      e.preventDefault();
      this.tryJump();
    }, { passive: false });
    document.getElementById("btn-crouch").onclick = () => {
      this.crouching = !this.crouching;
      if (Math.hypot(this.moveVel.x, this.moveVel.y) > 4.2) this.slidingTimer = 0.58;
    };
    document.getElementById("btn-reload").onclick = () => this.startReload();
    document.getElementById("btn-grenade").onclick = () => this.throwGrenade();
    document.getElementById("btn-camera").onclick = () => this.toggleCameraMode();
    document.getElementById("btn-camera-touch").onclick = () => this.toggleCameraMode();

    // Weapon slots
    document.querySelectorAll(".weapon-slot").forEach((btn) => {
      btn.onclick = () => this.switchWeapon(parseInt(btn.dataset.slot, 10));
    });

    // Top bar & Modals
    document.getElementById("btn-pause").onclick = () => this.togglePause();
    document.getElementById("btn-resume").onclick = () => this.togglePause(false);
    document.getElementById("btn-resume-x").onclick = () => this.togglePause(false);
    document.getElementById("btn-restart").onclick = () => this.startMatch();
    document.getElementById("btn-exit").onclick = () => this.exitToMenu();
    document.getElementById("btn-result-replay").onclick = () => this.startMatch();
    document.getElementById("btn-result-exit").onclick = () => this.exitToMenu();

    document.getElementById("btn-switch-char").onclick = () => {
      document.getElementById("char-picker-panel").classList.toggle("hidden");
    };
    document.getElementById("btn-scoreboard").onclick = () => {
      this.renderScoreboard();
      document.getElementById("scoreboard-modal").classList.remove("hidden");
    };
    document.getElementById("btn-sb-close").onclick = () => {
      document.getElementById("scoreboard-modal").classList.add("hidden");
    };
    document.getElementById("btn-who").onclick = () => {
      document.getElementById("founder-reply").classList.toggle("hidden");
    };

    // Settings controls
    document.getElementById("select-lang").onchange = (e) => {
      this.config.language = e.target.value;
      saveLocalPrefs({ language: this.config.language });
      this.applyUiPrefs();
    };
    document.getElementById("select-quality").onchange = (e) => {
      this.config.quality = e.target.value;
      saveLocalPrefs({ quality: this.config.quality });
      if (this.renderer) {
        const highAA = this.config.quality === "high" || this.config.quality === "ultra";
        this.renderer.shadowMap.enabled = this.config.quality !== "low";
        this.renderer.setPixelRatio(this.config.quality === "low" ? 1 : Math.min(window.devicePixelRatio || 1, highAA ? 2 : 1.5));
      }
      if (isAndroid && window.AndroidBridge?.saveQuality) window.AndroidBridge.saveQuality(this.config.quality);
      this.applyUiPrefs();
    };
    document.getElementById("select-camera").onchange = (e) => {
      this.toggleCameraMode(e.target.value);
    };
    document.getElementById("select-render-style").onchange = (e) => {
      this.config.renderStyle = e.target.value;
      saveLocalPrefs({ renderStyle: this.config.renderStyle });
      if (isAndroid && window.AndroidBridge?.saveRenderStyle) window.AndroidBridge.saveRenderStyle(this.config.renderStyle);
      if (this.running) {
        this.rebuildLocalPlayerRig();
        if (!this.config.isOnline) {
          this.bots.forEach((b) => this.scene.remove(b.rig.group));
          this.bots = [];
          this.spawnSoloBots();
        }
      }
    };
    document.getElementById("select-target-score").onchange = (e) => {
      const val = Number(e.target.value);
      this.targetScore = [20, 35, 50].includes(val) ? val : 35;
      this.config.targetScore = this.targetScore;
      saveLocalPrefs({ targetScore: this.targetScore });
      this.applyUiPrefs();
    };
    document.getElementById("select-bot-diff").onchange = (e) => {
      this.config.botDifficulty = e.target.value;
      saveLocalPrefs({ botDifficulty: this.config.botDifficulty });
    };
    document.getElementById("input-sens").oninput = (e) => {
      this.config.sensitivity = parseFloat(e.target.value);
      saveLocalPrefs({ sensitivity: this.config.sensitivity });
    };
    document.getElementById("toggle-autoaim").onchange = (e) => {
      this.config.autoAim = e.target.checked;
      saveLocalPrefs({ autoAim: this.config.autoAim });
    };
    document.getElementById("toggle-sound").onchange = (e) => {
      this.config.soundEnabled = e.target.checked;
      this.sound.setEnabled(this.config.soundEnabled);
      saveLocalPrefs({ soundEnabled: this.config.soundEnabled });
    };
    document.getElementById("toggle-music").onchange = (e) => {
      this.sound.setMusic(e.target.checked);
    };
    document.getElementById("toggle-theme").onchange = (e) => {
      this.config.darkTheme = e.target.checked;
      this.applyUiPrefs();
      saveLocalPrefs({ darkTheme: this.config.darkTheme });
    };
    document.getElementById("toggle-silencer").onchange = (e) => {
      this.config.silencer = e.target.checked;
      saveLocalPrefs({ silencer: this.config.silencer });
      this.switchWeapon(this.curWeaponIdx, true);
    };
    const tppFollowEl = document.getElementById("toggle-tpp-follow");
    if (tppFollowEl) {
      tppFollowEl.onchange = (e) => {
        this.config.tppFollowCam = e.target.checked;
        saveLocalPrefs({ tppFollowCam: this.config.tppFollowCam });
      };
    }

    // Button Layout Editor controls
    const editBtn = document.getElementById("btn-edit-layout");
    if (editBtn) {
      editBtn.onclick = () => {
        document.getElementById("pause-modal").classList.add("hidden");
        this.layoutEditor?.enter();
      };
    }
    const sizeSel = document.getElementById("select-btn-size");
    if (sizeSel) {
      sizeSel.onchange = (e) => this.layoutEditor?.setGlobalScale(parseFloat(e.target.value));
    }
    const opInput = document.getElementById("input-btn-opacity");
    if (opInput) {
      opInput.oninput = (e) => this.layoutEditor?.setOpacity(parseFloat(e.target.value));
    }
    const resetBtn = document.getElementById("btn-reset-layout");
    if (resetBtn) {
      resetBtn.onclick = () => {
        this.layoutEditor?.reset();
        this.syncLayoutSettingsUi();
        this.showPrompt("تمت إعادة تعيين التخطيط الافتراضي ✓", 1500);
      };
    }
    const leSize = document.getElementById("le-size-slider");
    if (leSize) leSize.oninput = (e) => this.layoutEditor?.setSelectedScale(parseFloat(e.target.value));
    const leOp = document.getElementById("le-opacity-slider");
    if (leOp) leOp.oninput = (e) => this.layoutEditor?.setOpacity(parseFloat(e.target.value));
    const leReset = document.getElementById("le-reset");
    if (leReset) {
      leReset.onclick = () => {
        this.layoutEditor?.reset();
        this.layoutEditor?.syncToolbar();
        this.syncLayoutSettingsUi();
      };
    }
    const leSave = document.getElementById("le-save");
    if (leSave) {
      leSave.onclick = () => {
        this.layoutEditor?.exit();
        if (this.paused) document.getElementById("pause-modal").classList.remove("hidden");
        this.syncLayoutSettingsUi();
        this.showPrompt("تم حفظ تخطيط الأزرار ✓", 1400);
      };
    }

    // Username Profile Save (Pause modal + Web Lobby)
    const savePauseName = document.getElementById("btn-save-username");
    if (savePauseName) {
      savePauseName.onclick = () => {
        this.savePlayerUsername(
          document.getElementById("input-username")?.value,
          document.getElementById("username-status")
        );
      };
    }
    const saveWlName = document.getElementById("wl-save-username");
    if (saveWlName) {
      saveWlName.onclick = () => {
        this.savePlayerUsername(
          document.getElementById("wl-username-input")?.value,
          document.getElementById("wl-username-status")
        );
      };
    }

    // Minecraft PNG Skin Upload, Preview & Confirm (Pause modal + Web Lobby)
    const pauseSkinInput = document.getElementById("file-skin-input");
    if (pauseSkinInput) {
      pauseSkinInput.onchange = (e) => this.handleSkinFileUpload(e.target.files?.[0], "pause");
    }
    const pauseConfirmSkin = document.getElementById("pause-skin-confirm");
    if (pauseConfirmSkin) {
      pauseConfirmSkin.onclick = () => this.confirmPendingSkin("pause");
    }
    const wlSkinInput = document.getElementById("wl-skin-input");
    if (wlSkinInput) {
      wlSkinInput.onchange = (e) => this.handleSkinFileUpload(e.target.files?.[0], "wl");
    }
    const wlConfirmSkin = document.getElementById("wl-skin-confirm");
    if (wlConfirmSkin) {
      wlConfirmSkin.onclick = () => this.confirmPendingSkin("wl");
    }

    // Standalone Web Lobby start
    document.getElementById("wl-start").onclick = () => {
      this.config.mapId = document.getElementById("wl-map").value;
      this.config.modeId = document.getElementById("wl-mode").value;
      this.config.characterId = document.getElementById("wl-char").value;
      this.config.cameraMode = document.getElementById("wl-camera").value;
      this.config.renderStyle = document.getElementById("wl-render-style").value;
      this.config.quality = document.getElementById("wl-quality").value;
      this.config.targetScore = Number(document.getElementById("wl-target").value) || 35;
      this.targetScore = this.config.targetScore;
      this.config.botDifficulty = document.getElementById("wl-diff").value;
      this.config.botCount = Number(document.getElementById("wl-bots").value) || 7;
      this.camTransition = this.config.cameraMode === "tpp" ? 1 : 0;
      this.config.isOnline = false;
      saveLocalPrefs({
        mapId: this.config.mapId,
        modeId: this.config.modeId,
        characterId: this.config.characterId,
        cameraMode: this.config.cameraMode,
        renderStyle: this.config.renderStyle,
        quality: this.config.quality,
        targetScore: this.targetScore,
        botDifficulty: this.config.botDifficulty,
        botCount: this.config.botCount,
      });
      this.applyUiPrefs();
      this.startMatch();
    };

    if (!isAndroid) this.initWebOnlineLobby();
  }

  initWebOnlineLobby() {
    const tabSolo = document.getElementById("wl-tab-solo");
    const tabOnline = document.getElementById("wl-tab-online");
    const panelSolo = document.getElementById("wl-panel-solo");
    const panelOnline = document.getElementById("wl-panel-online");
    const authBox = document.getElementById("wl-online-auth-box");
    const lobbyBox = document.getElementById("wl-online-lobby-box");
    const roomSetup = document.getElementById("wl-room-setup");
    const roomActive = document.getElementById("wl-room-active");
    const userBadge = document.getElementById("wl-user-badge");
    const errBox = document.getElementById("wl-online-error");

    if (!tabSolo || !tabOnline) return;

    const showErr = (msg) => {
      if (!errBox) return;
      errBox.textContent = msg || "";
      errBox.classList.toggle("hidden", !msg);
    };

    const switchTab = (mode) => {
      const online = mode === "online";
      tabSolo.classList.toggle("active", !online);
      tabOnline.classList.toggle("active", online);
      panelSolo.classList.toggle("hidden", online);
      panelOnline.classList.toggle("hidden", !online);
      showErr("");
      if (online && !this.webOnline) this.ensureWebOnline();
    };
    tabSolo.onclick = () => switchTab("solo");
    tabOnline.onclick = () => switchTab("online");

    const renderRoom = (room) => {
      const inRoom = !!room;
      roomSetup.classList.toggle("hidden", inRoom);
      roomActive.classList.toggle("hidden", !inRoom);
      if (!room) return;

      document.getElementById("wl-active-code").textContent = room.roomCode;
      document.getElementById("wl-room-meta").textContent =
        `${room.mapId} • ${room.modeId} • ${room.playerCount || 1}/${room.maxPlayers || 10} • ${room.targetScore || 35}`;

      const blueEl = document.getElementById("wl-roster-blue");
      const redEl = document.getElementById("wl-roster-red");
      blueEl.innerHTML = "";
      redEl.innerHTML = "";
      Object.entries(room.roster || {}).forEach(([uid, p]) => {
        const div = document.createElement("div");
        div.className = "wl-player-pill";
        div.textContent = (p.name || "Player") + (uid === room.hostId ? " ★" : "");
        (p.team === "red" ? redEl : blueEl).appendChild(div);
      });

      const isHost = this.webOnline?.user?.uid === room.hostId;
      const startBtn = document.getElementById("wl-start-online");
      startBtn.disabled = !isHost || (room.playerCount || 1) < 2;
      startBtn.textContent = isHost
        ? ((room.playerCount || 1) < 2 ? "بانتظار انضمام لاعب آخر..." : "بدء المباراة الآن")
        : "بانتظار المضيف لبدء المباراة...";

      // Live game sync or auto-start when host flips status -> playing
      if (room.status === "playing") {
        if (!this.running || !this.config.isOnline || this.config.roomCode !== room.roomCode) {
          const myEntry = (room.roster || {})[this.webOnline.user?.uid] || {};
          this.config.isOnline = true;
          this.config.roomCode = room.roomCode;
          this.config.mapId = room.mapId || "city";
          this.config.modeId = room.modeId || "deathmatch";
          this.config.targetScore = [20, 35, 50].includes(Number(room.targetScore)) ? Number(room.targetScore) : 35;
          this.config.playerTeam = myEntry.team || "blue";
          this.config.playerName = myEntry.name || this.webOnline.user?.displayName || "Warrior";
          this.config.myUid = this.webOnline.user?.uid || "web_player";
          this.config.isHost = isHost;
          this.config.characterId = document.getElementById("wl-char").value || this.config.characterId;
          this.config.cameraMode = document.getElementById("wl-camera").value || this.config.cameraMode;
          this.config.renderStyle = document.getElementById("wl-render-style").value || this.config.renderStyle;
          this.config.quality = document.getElementById("wl-quality").value || this.config.quality;
          this.camTransition = this.config.cameraMode === "tpp" ? 1 : 0;
          this.startMatch();
        } else {
          this.handleOnlineRoomUpdate(room);
        }
      } else if (room.status === "finished" && this.running && this.config.isOnline) {
        this.handleOnlineRoomUpdate(room);
      }
    };

    this._renderWebRoom = renderRoom;
    this._showWebOnlineErr = showErr;

    document.getElementById("wl-google-signin").onclick = async () => {
      showErr("");
      try {
        await this.ensureWebOnline();
        await this.webOnline.signInGoogle();
      } catch (e) {
        const msg = e?.code === "auth/unauthorized-domain"
          ? "يجب إضافة نطاق الموقع إلى Authorized Domains في Firebase Authentication."
          : (e?.message || "تعذّر تسجيل الدخول بـ Google.");
        showErr(msg);
      }
    };

    document.getElementById("wl-google-signout").onclick = async () => {
      await this.webOnline?.signOutUser();
      renderRoom(null);
    };

    document.getElementById("wl-create-room").onclick = async () => {
      showErr("");
      try {
        await this.ensureWebOnline();
        await this.webOnline.createRoom({
          mapId: document.getElementById("wl-on-map").value,
          modeId: document.getElementById("wl-on-mode").value,
          language: this.config.language,
          maxPlayers: Number(document.getElementById("wl-on-max").value) || 10,
          targetScore: Number(document.getElementById("wl-on-target").value) || 35,
          characterId: document.getElementById("wl-char").value || this.config.characterId,
        });
      } catch (e) {
        showErr(e?.message || "فشل إنشاء الغرفة.");
      }
    };

    document.getElementById("wl-join-room").onclick = async () => {
      showErr("");
      try {
        await this.ensureWebOnline();
        const code = document.getElementById("wl-join-code").value;
        await this.webOnline.joinRoom(code, document.getElementById("wl-char").value || this.config.characterId);
      } catch (e) {
        showErr(e?.message || "فشل الانضمام للغرفة.");
      }
    };

    document.getElementById("wl-copy-code").onclick = async () => {
      const code = document.getElementById("wl-active-code").textContent;
      try { await navigator.clipboard.writeText(code); } catch {}
      this.showPrompt(`✓ ${code}`, 1200);
    };

    document.getElementById("wl-start-online").onclick = async () => {
      showErr("");
      try {
        if (this.webOnline?.activeRoomCode) {
          await this.webOnline.startMatch(this.webOnline.activeRoomCode);
        }
      } catch (e) {
        showErr(e?.message || "فشل بدء المباراة.");
      }
    };

    document.getElementById("wl-leave-room").onclick = async () => {
      if (this.webOnline?.activeRoomCode) {
        await this.webOnline.leaveRoom(this.webOnline.activeRoomCode);
      }
      renderRoom(null);
    };

    this._updateWebAuthUi = (user) => {
      authBox.classList.toggle("hidden", !!user);
      lobbyBox.classList.toggle("hidden", !user);
      if (user) {
        userBadge.textContent = `● ${this.config.playerName || user.displayName || "Warrior"}`;
        this.config.myUid = user.uid;
        if (!this.config.playerName || this.config.playerName === "Mahdi") this.config.playerName = (user.displayName || "Warrior").slice(0, 20);
        this.updatePlayerNameUi();
      } else {
        renderRoom(null);
      }
    };
  }

  async ensureWebOnline() {
    if (this.webOnline) return this.webOnline;
    const mod = await import("./online.js");
    const mgr = new mod.WebOnlineManager();
    mgr.onAuthChange = (user) => this._updateWebAuthUi?.(user);
    mgr.onRoomChange = (room) => this._renderWebRoom?.(room);
    this.webOnline = mgr;
    return mgr;
  }

  togglePause(force) {
    if (this.layoutEditor?.editing) {
      this.layoutEditor.exit();
    }
    this.paused = typeof force === "boolean" ? force : !this.paused;
    document.getElementById("pause-modal").classList.toggle("hidden", !this.paused);
    if (this.paused) document.exitPointerLock?.();
  }

  exitToMenu() {
    this.running = false;
    this.paused = false;
    document.exitPointerLock?.();
    if (isAndroid && window.AndroidBridge?.exitMatch) {
      window.AndroidBridge.exitMatch();
    } else {
      document.getElementById("hud").classList.add("hidden");
      document.getElementById("pause-modal").classList.add("hidden");
      document.getElementById("result-modal").classList.add("hidden");
      document.getElementById("web-lobby").classList.remove("hidden");
    }
  }
}

const game = new BattlePulseGame();
game.boot();
