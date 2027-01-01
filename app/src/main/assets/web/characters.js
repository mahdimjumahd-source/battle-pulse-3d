import * as THREE from "three";

const texLoader = new THREE.TextureLoader();
const spriteTexCache = new Map();
const skinImageCache = new Map();

const SPRITE_BASE = "../sprites/";
const SKINS_STORAGE_KEY = "battle_pulse_skins_v1";
const ACTIVE_SKIN_KEY = "battle_pulse_active_skin_id_v1";
export const MAX_SAVED_SKINS = 5;

// White Minecraft Blocky Model unit scale: 32 pixels = 1.8m tall
const MC_UNIT = 1.8 / 32; // 0.05625m per pixel

// === Saved Skins Manager (up to 5 skins) ===
export function getSavedSkins() {
  try {
    const raw = localStorage.getItem(SKINS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, MAX_SAVED_SKINS) : [];
  } catch {
    return [];
  }
}

function writeSavedSkins(list) {
  try {
    localStorage.setItem(SKINS_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_SAVED_SKINS)));
  } catch {}
}

export function getActiveSkinId() {
  try {
    return localStorage.getItem(ACTIVE_SKIN_KEY) || "";
  } catch {
    return "";
  }
}

export function setActiveSkinId(id) {
  try {
    if (id) localStorage.setItem(ACTIVE_SKIN_KEY, id);
    else localStorage.removeItem(ACTIVE_SKIN_KEY);
  } catch {}
}

export function getActiveSkin() {
  const id = getActiveSkinId();
  if (!id) return null;
  const list = getSavedSkins();
  return list.find((s) => s.id === id) || null;
}

export function saveSkinEntry({ id, name, dataUrl, thumbUrl, isLegacy = false, hasOuterLayer = false, width = 64, height = 64 }) {
  const list = getSavedSkins();
  const cleanName = String(name || "Skin").trim().slice(0, 20) || "Skin";
  const skinId = id || `skin_${Date.now()}_${Math.floor(Math.random() * 999)}`;
  const existingIdx = list.findIndex((s) => s.id === skinId);
  const entry = {
    id: skinId,
    name: cleanName,
    dataUrl,
    thumbUrl: thumbUrl || dataUrl,
    isLegacy,
    hasOuterLayer,
    width,
    height,
    createdAt: Date.now(),
  };
  if (existingIdx >= 0) {
    list[existingIdx] = entry;
  } else {
    list.unshift(entry);
    while (list.length > MAX_SAVED_SKINS) list.pop();
  }
  writeSavedSkins(list);
  setActiveSkinId(skinId);
  return entry;
}

export function deleteSkinEntry(id) {
  const list = getSavedSkins().filter((s) => s.id !== id);
  writeSavedSkins(list);
  if (getActiveSkinId() === id) {
    setActiveSkinId(list[0]?.id || "");
  }
  return list;
}

export function syncExternalSkins(skins, activeId) {
  if (Array.isArray(skins)) {
    writeSavedSkins(skins.slice(0, MAX_SAVED_SKINS));
  }
  if (typeof activeId === "string") {
    setActiveSkinId(activeId);
  }
}

// === PNG Skin Loading, Analysis & UV Face Extraction ===
export function loadImageFromDataUrl(dataUrl) {
  if (!dataUrl) return Promise.resolve(null);
  if (skinImageCache.has(dataUrl)) return Promise.resolve(skinImageCache.get(dataUrl));
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      skinImageCache.set(dataUrl, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function makeSkinCanvas(img) {
  const w = img.width || 64;
  const h = img.height || 64;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, w, h);
  return { canvas, ctx, width: w, height: h, scale: w / 64, isLegacy: h <= w / 2 + 1 };
}

function regionHasOpaquePixels(ctx, sx, sy, sw, sh, scale) {
  const rx = Math.max(0, Math.round(sx * scale));
  const ry = Math.max(0, Math.round(sy * scale));
  const rw = Math.max(1, Math.round(sw * scale));
  const rh = Math.max(1, Math.round(sh * scale));
  if (rx + rw > ctx.canvas.width || ry + rh > ctx.canvas.height) return false;
  try {
    const data = ctx.getImageData(rx, ry, rw, rh).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 24) return true;
    }
  } catch {}
  return false;
}

function makeFaceTexture(sourceCanvas, sx, sy, sw, sh, scale, mirrorX = false, isOuter = false) {
  const cw = Math.max(1, Math.round(sw * scale));
  const ch = Math.max(1, Math.round(sh * scale));
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, cw, ch);

  if (mirrorX) {
    ctx.translate(cw, 0);
    ctx.scale(-1, 1);
  }
  const rx = Math.round(sx * scale);
  const ry = Math.round(sy * scale);
  if (rx >= 0 && ry >= 0 && rx + cw <= sourceCanvas.width && ry + ch <= sourceCanvas.height) {
    ctx.drawImage(sourceCanvas, rx, ry, cw, ch, 0, 0, cw, ch);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  if ("colorSpace" in tex) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: isOuter ? 0.72 : 0.8,
    metalness: 0.04,
    transparent: isOuter,
    alphaTest: isOuter ? 0.1 : 0,
    side: isOuter ? THREE.DoubleSide : THREE.FrontSide,
  });
}

// Extract clean face thumbnail (front head + hat overlay)
export function extractSkinThumbnail(sourceCanvas, scale) {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#162032";
  ctx.fillRect(0, 0, 64, 64);
  // Head base (8,8,8,8)
  ctx.drawImage(sourceCanvas, Math.round(8 * scale), Math.round(8 * scale), Math.round(8 * scale), Math.round(8 * scale), 6, 6, 52, 52);
  // Hat overlay (40,8,8,8)
  if (regionHasOpaquePixels(sourceCanvas.getContext("2d"), 40, 8, 8, 8, scale)) {
    ctx.drawImage(sourceCanvas, Math.round(40 * scale), Math.round(8 * scale), Math.round(8 * scale), Math.round(8 * scale), 2, 2, 60, 60);
  }
  return c.toDataURL("image/png");
}

// Draw full 2D front + back character preview from Minecraft skin onto a canvas
export function renderSkinPreview2D(canvas, img, isLegacy = false) {
  if (!canvas || !img) return;
  const { canvas: src, scale } = makeSkinCanvas(img);
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);

  // Clean subtle backdrop grid
  ctx.fillStyle = "#0e1726";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(0,229,255,0.1)";
  for (let gx = 0; gx < w; gx += 16) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
  }
  for (let gy = 0; gy < h; gy += 16) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
  }

  const px = Math.max(2, Math.floor(Math.min(w / 38, h / 36)));
  const drawPart = (sx, sy, sw, sh, dx, dy, mirror = false) => {
    ctx.save();
    if (mirror) {
      ctx.translate(dx + sw * px, dy);
      ctx.scale(-1, 1);
      ctx.drawImage(src, sx * scale, sy * scale, sw * scale, sh * scale, 0, 0, sw * px, sh * px);
    } else {
      ctx.drawImage(src, sx * scale, sy * scale, sw * scale, sh * scale, dx, dy, sw * px, sh * px);
    }
    ctx.restore();
  };

  // Left half: FRONT view
  const fx = Math.floor(w * 0.27) - 8 * px;
  const topY = Math.floor((h - 32 * px) / 2);
  // Head
  drawPart(8, 8, 8, 8, fx + 4 * px, topY);
  drawPart(40, 8, 8, 8, fx + 4 * px, topY);
  // Body
  drawPart(20, 20, 8, 12, fx + 4 * px, topY + 8 * px);
  if (!isLegacy) drawPart(20, 36, 8, 12, fx + 4 * px, topY + 8 * px);
  // Right Arm (viewer left)
  drawPart(44, 20, 4, 12, fx, topY + 8 * px);
  if (!isLegacy) drawPart(44, 36, 4, 12, fx, topY + 8 * px);
  // Left Arm (viewer right)
  if (isLegacy) {
    drawPart(44, 20, 4, 12, fx + 12 * px, topY + 8 * px, true);
  } else {
    drawPart(36, 52, 4, 12, fx + 12 * px, topY + 8 * px);
    drawPart(52, 52, 4, 12, fx + 12 * px, topY + 8 * px);
  }
  // Right Leg (viewer left)
  drawPart(4, 20, 4, 12, fx + 4 * px, topY + 20 * px);
  if (!isLegacy) drawPart(4, 36, 4, 12, fx + 4 * px, topY + 20 * px);
  // Left Leg (viewer right)
  if (isLegacy) {
    drawPart(4, 20, 4, 12, fx + 8 * px, topY + 20 * px, true);
  } else {
    drawPart(20, 52, 4, 12, fx + 8 * px, topY + 20 * px);
    drawPart(4, 52, 4, 12, fx + 8 * px, topY + 20 * px);
  }

  // Right half: BACK view
  const bx = Math.floor(w * 0.73) - 8 * px;
  drawPart(24, 8, 8, 8, bx + 4 * px, topY);
  drawPart(56, 8, 8, 8, bx + 4 * px, topY);
  drawPart(32, 20, 8, 12, bx + 4 * px, topY + 8 * px);
  if (!isLegacy) drawPart(32, 36, 8, 12, bx + 4 * px, topY + 8 * px);
  if (isLegacy) {
    drawPart(52, 20, 4, 12, bx, topY + 8 * px, true);
  } else {
    drawPart(44, 52, 4, 12, bx, topY + 8 * px);
    drawPart(60, 52, 4, 12, bx, topY + 8 * px);
  }
  drawPart(52, 20, 4, 12, bx + 12 * px, topY + 8 * px);
  if (!isLegacy) drawPart(52, 36, 4, 12, bx + 12 * px, topY + 8 * px);
  if (isLegacy) {
    drawPart(12, 20, 4, 12, bx + 4 * px, topY + 20 * px, true);
  } else {
    drawPart(28, 52, 4, 12, bx + 4 * px, topY + 20 * px);
    drawPart(12, 52, 4, 12, bx + 4 * px, topY + 20 * px);
  }
  drawPart(12, 20, 4, 12, bx + 8 * px, topY + 20 * px);
  if (!isLegacy) drawPart(12, 36, 4, 12, bx + 8 * px, topY + 20 * px);
}

export async function analyzeSkinDataUrl(dataUrl) {
  const img = await loadImageFromDataUrl(dataUrl);
  if (!img) return null;
  const info = makeSkinCanvas(img);
  const { canvas, ctx, width, height, scale, isLegacy } = info;
  const hasHat = regionHasOpaquePixels(ctx, 40, 8, 8, 8, scale);
  const hasJacket = !isLegacy && regionHasOpaquePixels(ctx, 20, 36, 8, 12, scale);
  const hasSleeves = !isLegacy && (
    regionHasOpaquePixels(ctx, 44, 36, 4, 12, scale) ||
    regionHasOpaquePixels(ctx, 52, 52, 4, 12, scale)
  );
  const hasTrousers = !isLegacy && (
    regionHasOpaquePixels(ctx, 4, 36, 4, 12, scale) ||
    regionHasOpaquePixels(ctx, 4, 52, 4, 12, scale)
  );
  const thumbUrl = extractSkinThumbnail(canvas, scale);
  return {
    img,
    width,
    height,
    isLegacy,
    hasOuterLayer: hasHat || hasJacket || hasSleeves || hasTrousers,
    parts: { hasHat, hasJacket, hasSleeves, hasTrousers },
    thumbUrl,
    formatLabel: isLegacy ? `${width}×${height} (Legacy)` : width > 64 ? `${width}×${height} (HD)` : `${width}×${height}`,
  };
}

// Helper: BoxGeometry faces order is [+X, -X, +Y, -Y, +Z, -Z]
// Because Battle Pulse characters face -Z: front = index 5 (-Z), back = index 4 (+Z)
// Looking from behind (+Z looking at -Z): character right = +X (index 0), left = -X (index 1)
function createBoxMaterials(srcCanvas, scale, uv, mirror = false, isOuter = false) {
  const mat = (coords, flip = false) =>
    makeFaceTexture(srcCanvas, coords[0], coords[1], coords[2], coords[3], scale, flip, isOuter);
  if (!mirror) {
    return [
      mat(uv.right),      // +X (character right)
      mat(uv.left),       // -X (character left)
      mat(uv.top),        // +Y
      mat(uv.bottom),     // -Y
      mat(uv.back),       // +Z (back)
      mat(uv.front),      // -Z (front)
    ];
  }
  // Legacy 64x32 mirror for left arm/leg: swap left/right and flip horizontally
  return [
    mat(uv.left, true),   // +X
    mat(uv.right, true),  // -X
    mat(uv.top, true),    // +Y
    mat(uv.bottom, true), // -Y
    mat(uv.back, true),   // +Z (back)
    mat(uv.front, true),  // -Z (front)
  ];
}

const MC_UV = {
  head: { front: [8, 8, 8, 8], back: [24, 8, 8, 8], right: [0, 8, 8, 8], left: [16, 8, 8, 8], top: [8, 0, 8, 8], bottom: [16, 0, 8, 8] },
  hat: { front: [40, 8, 8, 8], back: [56, 8, 8, 8], right: [32, 8, 8, 8], left: [48, 8, 8, 8], top: [40, 0, 8, 8], bottom: [48, 0, 8, 8] },
  body: { front: [20, 20, 8, 12], back: [32, 20, 8, 12], right: [16, 20, 4, 12], left: [28, 20, 4, 12], top: [20, 16, 8, 4], bottom: [28, 16, 8, 4] },
  jacket: { front: [20, 36, 8, 12], back: [32, 36, 8, 12], right: [16, 36, 4, 12], left: [28, 36, 4, 12], top: [20, 32, 8, 4], bottom: [28, 32, 8, 4] },
  rArm: { front: [44, 20, 4, 12], back: [52, 20, 4, 12], right: [40, 20, 4, 12], left: [48, 20, 4, 12], top: [44, 16, 4, 4], bottom: [48, 16, 4, 4] },
  rSleeve: { front: [44, 36, 4, 12], back: [52, 36, 4, 12], right: [40, 36, 4, 12], left: [48, 36, 4, 12], top: [44, 32, 4, 4], bottom: [48, 32, 4, 4] },
  lArm: { front: [36, 52, 4, 12], back: [44, 52, 4, 12], right: [32, 52, 4, 12], left: [40, 52, 4, 12], top: [36, 48, 4, 4], bottom: [40, 48, 4, 4] },
  lSleeve: { front: [52, 52, 4, 12], back: [60, 52, 4, 12], right: [48, 52, 4, 12], left: [56, 52, 4, 12], top: [52, 48, 4, 4], bottom: [56, 48, 4, 4] },
  rLeg: { front: [4, 20, 4, 12], back: [12, 20, 4, 12], right: [0, 20, 4, 12], left: [8, 20, 4, 12], top: [4, 16, 4, 4], bottom: [8, 16, 4, 4] },
  rPants: { front: [4, 36, 4, 12], back: [12, 36, 4, 12], right: [0, 36, 4, 12], left: [8, 36, 4, 12], top: [4, 32, 4, 4], bottom: [8, 32, 4, 4] },
  lLeg: { front: [20, 52, 4, 12], back: [28, 52, 4, 12], right: [16, 52, 4, 12], left: [24, 52, 4, 12], top: [20, 48, 4, 4], bottom: [24, 48, 4, 4] },
  lPants: { front: [4, 52, 4, 12], back: [12, 52, 4, 12], right: [0, 52, 4, 12], left: [8, 52, 4, 12], top: [4, 48, 4, 4], bottom: [8, 48, 4, 4] },
};

// Apply a loaded Minecraft PNG Image onto an existing White Blocky rig
export function applySkinImageToRig(rig, img) {
  if (!rig?.mcParts || !img) return;
  const { canvas, ctx, scale, isLegacy } = makeSkinCanvas(img);
  const p = rig.mcParts;

  const setMats = (mesh, uv, mirror = false, isOuter = false) => {
    if (!mesh) return;
    mesh.material = createBoxMaterials(canvas, scale, uv, mirror, isOuter);
    mesh.visible = true;
  };

  setMats(p.headMesh, MC_UV.head, false, false);
  setMats(p.torsoMesh, MC_UV.body, false, false);
  setMats(p.rightArmMesh, MC_UV.rArm, false, false);
  setMats(p.rightLegMesh, MC_UV.rLeg, false, false);

  if (isLegacy) {
    setMats(p.leftArmMesh, MC_UV.rArm, true, false);
    setMats(p.leftLegMesh, MC_UV.rLeg, true, false);
  } else {
    setMats(p.leftArmMesh, MC_UV.lArm, false, false);
    setMats(p.leftLegMesh, MC_UV.lLeg, false, false);
  }

  // Outer layers (Hat / Jacket / Sleeves / Trousers)
  const hasHat = regionHasOpaquePixels(ctx, 40, 8, 8, 8, scale);
  if (p.hatOuter) {
    p.hatOuter.visible = hasHat;
    if (hasHat) setMats(p.hatOuter, MC_UV.hat, false, true);
  }

  const hasJacket = !isLegacy && regionHasOpaquePixels(ctx, 20, 36, 8, 12, scale);
  if (p.jacketOuter) {
    p.jacketOuter.visible = hasJacket;
    if (hasJacket) setMats(p.jacketOuter, MC_UV.jacket, false, true);
  }

  const hasRSleeve = !isLegacy && regionHasOpaquePixels(ctx, 44, 36, 4, 12, scale);
  if (p.rightSleeveOuter) {
    p.rightSleeveOuter.visible = hasRSleeve;
    if (hasRSleeve) setMats(p.rightSleeveOuter, MC_UV.rSleeve, false, true);
  }

  const hasLSleeve = !isLegacy && regionHasOpaquePixels(ctx, 52, 52, 4, 12, scale);
  if (p.leftSleeveOuter) {
    p.leftSleeveOuter.visible = hasLSleeve;
    if (hasLSleeve) setMats(p.leftSleeveOuter, MC_UV.lSleeve, false, true);
  }

  const hasRPants = !isLegacy && regionHasOpaquePixels(ctx, 4, 36, 4, 12, scale);
  if (p.rightPantsOuter) {
    p.rightPantsOuter.visible = hasRPants;
    if (hasRPants) setMats(p.rightPantsOuter, MC_UV.rPants, false, true);
  }

  const hasLPants = !isLegacy && regionHasOpaquePixels(ctx, 4, 52, 4, 12, scale);
  if (p.leftPantsOuter) {
    p.leftPantsOuter.visible = hasLPants;
    if (hasLPants) setMats(p.leftPantsOuter, MC_UV.lPants, false, true);
  }
}

// White Minecraft Blocky Model Template (~1.8m tall, exact 8x8x8 / 8x12x4 / 4x12x4 proportions)
function buildMinecraftWhiteRig(team, enableShadows, skinDataUrl = null) {
  const root = new THREE.Group();
  const u = MC_UNIT;
  const whiteMat = () =>
    new THREE.MeshStandardMaterial({ color: 0xf1f4f9, roughness: 0.78, metalness: 0.04 });
  const lightTrim = () =>
    new THREE.MeshStandardMaterial({ color: 0xdce3ec, roughness: 0.82, metalness: 0.02 });
  const emptyOuter = () =>
    new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0, alphaTest: 0.1 });

  const meshify = (geo, mat, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = enableShadows && cast;
    m.receiveShadow = enableShadows;
    return m;
  };

  // Legs (4×12×4 each, pivot at hip y = 12u = 0.675m)
  const legGeo = new THREE.BoxGeometry(4 * u, 12 * u, 4 * u);
  const legOuterGeo = new THREE.BoxGeometry(4.45 * u, 12.45 * u, 4.45 * u);

  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-2 * u, 12 * u, 0);
  const leftLegMesh = meshify(legGeo, lightTrim());
  leftLegMesh.position.y = -6 * u;
  const leftPantsOuter = meshify(legOuterGeo, emptyOuter(), false);
  leftPantsOuter.position.y = -6 * u;
  leftPantsOuter.visible = false;
  leftLegPivot.add(leftLegMesh, leftPantsOuter);

  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(2 * u, 12 * u, 0);
  const rightLegMesh = meshify(legGeo, lightTrim());
  rightLegMesh.position.y = -6 * u;
  const rightPantsOuter = meshify(legOuterGeo, emptyOuter(), false);
  rightPantsOuter.position.y = -6 * u;
  rightPantsOuter.visible = false;
  rightLegPivot.add(rightLegMesh, rightPantsOuter);

  // Torso (8×12×4, centered at y = 18u = 1.0125m)
  const torsoMesh = meshify(new THREE.BoxGeometry(8 * u, 12 * u, 4 * u), whiteMat());
  torsoMesh.position.y = 18 * u;
  const jacketOuter = meshify(new THREE.BoxGeometry(8.5 * u, 12.5 * u, 4.5 * u), emptyOuter(), false);
  jacketOuter.position.y = 18 * u;
  jacketOuter.visible = false;

  // Head (8×8×8, pivot at neck y = 24u = 1.35m)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 24 * u, 0);
  const headMesh = meshify(new THREE.BoxGeometry(8 * u, 8 * u, 8 * u), whiteMat());
  headMesh.position.y = 4 * u;
  headMesh.userData.isHead = true;
  const hatOuter = meshify(new THREE.BoxGeometry(8.9 * u, 8.9 * u, 8.9 * u), emptyOuter(), false);
  hatOuter.position.y = 4 * u;
  hatOuter.userData.isHead = true;
  hatOuter.visible = false;
  headPivot.add(headMesh, hatOuter);

  // Arms (4×12×4, pivot at shoulder y = 23u, centered at ±6u)
  const armGeo = new THREE.BoxGeometry(4 * u, 12 * u, 4 * u);
  const armOuterGeo = new THREE.BoxGeometry(4.45 * u, 12.45 * u, 4.45 * u);

  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-6 * u, 23 * u, 0);
  const leftArmMesh = meshify(armGeo, whiteMat());
  leftArmMesh.position.y = -5 * u;
  const leftSleeveOuter = meshify(armOuterGeo, emptyOuter(), false);
  leftSleeveOuter.position.y = -5 * u;
  leftSleeveOuter.visible = false;
  leftArmPivot.add(leftArmMesh, leftSleeveOuter);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(6 * u, 23 * u, 0);
  const rightArmMesh = meshify(armGeo, whiteMat());
  rightArmMesh.position.y = -5 * u;
  const rightSleeveOuter = meshify(armOuterGeo, emptyOuter(), false);
  rightSleeveOuter.position.y = -5 * u;
  rightSleeveOuter.visible = false;
  rightArmPivot.add(rightArmMesh, rightSleeveOuter);

  // Held tactical rifle attached to right arm
  const gun = meshify(
    new THREE.BoxGeometry(0.08, 0.12, 0.56),
    new THREE.MeshStandardMaterial({ color: 0x1a1f28, metalness: 0.7, roughness: 0.3 })
  );
  gun.position.set(0, -0.45, -0.28);
  rightArmPivot.add(gun);

  root.add(
    leftLegPivot,
    rightLegPivot,
    torsoMesh,
    jacketOuter,
    headPivot,
    leftArmPivot,
    rightArmPivot
  );

  const rig = {
    group: root,
    mixer: null,
    actions: {},
    procedural: {
      leftLegPivot,
      rightLegPivot,
      leftArmPivot,
      rightArmPivot,
      headPivot,
      torso: torsoMesh,
    },
    mcParts: {
      headMesh,
      hatOuter,
      torsoMesh,
      jacketOuter,
      leftArmMesh,
      leftSleeveOuter,
      rightArmMesh,
      rightSleeveOuter,
      leftLegMesh,
      leftPantsOuter,
      rightLegMesh,
      rightPantsOuter,
    },
  };

  if (skinDataUrl) {
    loadImageFromDataUrl(skinDataUrl).then((img) => {
      if (img) applySkinImageToRig(rig, img);
    });
  }

  return rig;
}

// === 2D Sprite Fallback & Portrait Loader ===
function makeFallbackSpriteTexture(charId, team, isBoss) {
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 240;
  const ctx = c.getContext("2d");
  const palettes = {
    voxel: "#e2e8f0",
    custom_skin: "#00e5ff",
    soldier: "#4caf50",
    robot: "#607d8b",
    striker: "#ff5a36",
  };
  const body = isBoss ? "#ffd54f" : palettes[charId] || "#e2e8f0";
  const accent = team === "blue" ? "#29b6f6" : "#ff5252";

  const grd = ctx.createRadialGradient(80, 120, 16, 80, 120, 96);
  grd.addColorStop(0, accent + "66");
  grd.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 160, 240);

  ctx.fillStyle = "#1f2937";
  ctx.fillRect(52, 148, 22, 76);
  ctx.fillRect(86, 148, 22, 76);
  ctx.fillStyle = body;
  ctx.fillRect(42, 78, 76, 74);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(42, 78, 76, 74);
  ctx.fillStyle = body;
  ctx.fillRect(20, 84, 20, 62);
  ctx.fillRect(120, 84, 20, 62);
  ctx.fillStyle = charId === "voxel" ? "#f1f5f9" : "#e0b088";
  ctx.fillRect(54, 24, 52, 50);
  ctx.fillStyle = accent;
  ctx.fillRect(60, 42, 40, 12);
  if (isBoss) {
    ctx.fillStyle = "#ffca28";
    ctx.beginPath();
    ctx.moveTo(50, 24);
    ctx.lineTo(62, 6);
    ctx.lineTo(80, 20);
    ctx.lineTo(98, 6);
    ctx.lineTo(110, 24);
    ctx.closePath();
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

function getCharacterSpriteTexture(charId, team, isBoss) {
  const key = `${charId}_${team}_${isBoss ? "boss" : "std"}`;
  if (spriteTexCache.has(key)) return spriteTexCache.get(key);

  const fallback = makeFallbackSpriteTexture(charId, team, isBoss);
  spriteTexCache.set(key, fallback);

  const file = charId === "custom_skin" ? "voxel" : charId;
  const imgUrl = `${SPRITE_BASE}${file}.jpg`;
  texLoader.load(
    imgUrl,
    (loaded) => { spriteTexCache.set(key, loaded); },
    undefined,
    () => {}
  );
  return fallback;
}

function build2DSpriteCharacter(charId, team, isBoss) {
  const root = new THREE.Group();
  const baseTex = getCharacterSpriteTexture(charId, team, isBoss);
  const spriteMat = new THREE.SpriteMaterial({ map: baseTex, transparent: true });
  const sprite = new THREE.Sprite(spriteMat);
  const h = isBoss ? 2.18 : 1.85;
  sprite.scale.set(h * 0.68, h, 1);
  sprite.position.y = h / 2;
  sprite.userData.isCharacterSprite = true;
  root.add(sprite);

  const bodyHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 1.38, 0.75),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  bodyHit.position.y = 0.7;
  root.add(bodyHit);

  const headHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.45, 0.55),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  headHit.position.y = isBoss ? 1.88 : 1.6;
  headHit.userData.isHead = true;
  root.add(headHit);

  const file = charId === "custom_skin" ? "voxel" : charId;
  texLoader.load(
    `${SPRITE_BASE}${file}.jpg`,
    (loaded) => {
      spriteMat.map = loaded;
      spriteMat.needsUpdate = true;
    },
    undefined,
    () => {}
  );

  return {
    group: root,
    sprite,
    mixer: null,
    actions: {},
    procedural: null,
    isSprite: true,
    baseHeight: h,
  };
}

// Create articulated tactical procedural 3D characters (soldier, robot, striker)
function buildProceduralCharacter(charId, team, enableShadows) {
  const root = new THREE.Group();
  const teamAccent = team === "blue" ? 0x29b6f6 : 0xff5252;

  const palettes = {
    soldier: { skin: 0xd7a886, body: 0x455a45, legs: 0x2f3b32, armor: 0x263238, visor: 0x111111 },
    robot: { skin: 0x546e7a, body: 0x37474f, legs: 0x263238, armor: 0x78909c, visor: 0x00e5ff },
    striker: { skin: 0xd79f78, body: 0x212121, legs: 0x1b2330, armor: 0xff5a36, visor: 0x00e5ff },
  };
  const p = palettes[charId] || palettes.soldier;

  const makeMat = (color, metal = 0.15, rough = 0.72, emissive = 0x000000) =>
    new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, emissive });

  const meshify = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = enableShadows;
    m.receiveShadow = enableShadows;
    return m;
  };

  const legGeo = new THREE.BoxGeometry(0.22, 0.78, 0.22);
  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.14, 0.78, 0);
  const leftLeg = meshify(legGeo, makeMat(p.legs));
  leftLeg.position.y = -0.39;
  leftLegPivot.add(leftLeg);

  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.14, 0.78, 0);
  const rightLeg = meshify(legGeo, makeMat(p.legs));
  rightLeg.position.y = -0.39;
  rightLegPivot.add(rightLeg);

  const torso = meshify(
    new THREE.BoxGeometry(0.54, 0.62, 0.3),
    makeMat(p.body, charId === "robot" ? 0.6 : 0.2, charId === "robot" ? 0.35 : 0.75)
  );
  torso.position.y = 1.09;

  const chestPlate = meshify(
    new THREE.BoxGeometry(0.46, 0.38, 0.34),
    makeMat(p.armor, 0.45, 0.45)
  );
  chestPlate.position.y = 1.15;

  const teamStrip = meshify(
    new THREE.BoxGeometry(0.56, 0.08, 0.32),
    makeMat(teamAccent, 0.2, 0.3, teamAccent)
  );
  teamStrip.position.y = 1.33;

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.42, 0);
  const head = meshify(
    new THREE.BoxGeometry(0.31, 0.35, 0.31),
    makeMat(p.skin, charId === "robot" ? 0.65 : 0.1, 0.65)
  );
  head.position.y = 0.19;
  head.userData.isHead = true;
  headPivot.add(head);

  const helmet = meshify(
    new THREE.BoxGeometry(0.36, 0.16, 0.36),
    makeMat(p.armor, 0.45, 0.4)
  );
  helmet.position.y = 0.32;
  helmet.userData.isHead = true;
  headPivot.add(helmet);

  const visor = meshify(
    new THREE.BoxGeometry(0.28, 0.08, 0.06),
    new THREE.MeshBasicMaterial({ color: p.visor })
  );
  visor.position.set(0, 0.21, -0.18);
  visor.userData.isHead = true;
  headPivot.add(visor);

  const armGeo = new THREE.BoxGeometry(0.18, 0.62, 0.18);
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.37, 1.32, 0);
  const leftArm = meshify(armGeo, makeMat(p.body));
  leftArm.position.y = -0.26;
  leftArmPivot.add(leftArm);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.37, 1.32, 0);
  const rightArm = meshify(armGeo, makeMat(p.body));
  rightArm.position.y = -0.26;
  rightArmPivot.add(rightArm);

  const gun = meshify(
    new THREE.BoxGeometry(0.08, 0.12, 0.56),
    new THREE.MeshStandardMaterial({ color: 0x1a1f28, metalness: 0.7, roughness: 0.3 })
  );
  gun.position.set(0, -0.45, -0.28);
  rightArmPivot.add(gun);

  root.add(leftLegPivot, rightLegPivot, torso, chestPlate, teamStrip, headPivot, leftArmPivot, rightArmPivot);

  return {
    group: root,
    mixer: null,
    actions: {},
    procedural: { leftLegPivot, rightLegPivot, leftArmPivot, rightArmPivot, headPivot, torso, chestPlate },
  };
}

export function createCharacterRig(
  charId,
  team = "red",
  enableShadows = true,
  renderStyle = "3d",
  isBoss = false,
  customSkinDataUrl = null
) {
  let rig;
  if (renderStyle === "2d") {
    rig = build2DSpriteCharacter(charId, team, isBoss);
  } else if (charId === "custom_skin") {
    const activeUrl = customSkinDataUrl || getActiveSkin()?.dataUrl || null;
    rig = buildMinecraftWhiteRig(team, enableShadows, activeUrl);
  } else if (charId === "voxel") {
    // Pure White Minecraft Blocky Template (or uses active skin only if explicitly selected as custom_skin)
    rig = buildMinecraftWhiteRig(team, enableShadows, customSkinDataUrl || null);
  } else {
    rig = buildProceduralCharacter(charId, team, enableShadows);
  }

  if (isBoss && !rig.isSprite) {
    rig.group.scale.setScalar(1.22);
  }

  // Team glow ring under feet (gold pulsing ring for Boss bot)
  const ringGeo = new THREE.RingGeometry(0.45, isBoss ? 0.68 : 0.56, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color: isBoss ? 0xffca28 : team === "blue" ? 0x29b6f6 : 0xff5252,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: isBoss ? 0.92 : 0.7,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  rig.group.add(ring);

  // Overhead HP bar canvas sprite
  const hpCanvas = document.createElement("canvas");
  hpCanvas.width = 128;
  hpCanvas.height = 24;
  const hpTex = new THREE.CanvasTexture(hpCanvas);
  const hpSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: hpTex, depthTest: false }));
  hpSprite.scale.set(isBoss ? 1.25 : 1.0, 0.2, 1);
  hpSprite.position.set(0, isBoss ? 2.45 : 2.15, 0);
  rig.group.add(hpSprite);

  rig.maxHp = isBoss ? 240 : 100;
  rig.updateHpBar = (hp, name = "", teamColor = "#ff5252") => {
    const ctx = hpCanvas.getContext("2d");
    ctx.clearRect(0, 0, 128, 24);
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.fillRect(4, 12, 120, 9);
    const pct = Math.max(0, Math.min(1, hp / (rig.maxHp || 100)));
    ctx.fillStyle = isBoss ? "#ffca28" : pct > 0.45 ? teamColor : "#ff1744";
    ctx.fillRect(6, 14, 116 * pct, 5);
    if (name) {
      ctx.font = "bold 11px sans-serif";
      ctx.fillStyle = isBoss ? "#ffca28" : "#fff";
      ctx.textAlign = "center";
      ctx.fillText(name.slice(0, 20), 64, 10);
    }
    hpTex.needsUpdate = true;
  };
  rig.updateHpBar(rig.maxHp, "", team === "blue" ? "#29b6f6" : "#ff5252");

  rig.animate = (dt, state, phase) => {
    if (rig.isSprite && rig.sprite) {
      const bob = state === "run" ? Math.abs(Math.sin(phase * 13)) * 0.1 : state === "walk" ? Math.abs(Math.sin(phase * 8)) * 0.05 : 0;
      rig.sprite.position.y = rig.baseHeight / 2 + bob;
      return;
    }

    const p = rig.procedural;
    if (!p) return;
    const smooth = Math.min(1, dt * 14);

    if (state === "jump" || state === "fall") {
      // Airborne tuck / brace pose
      const targetLegL = state === "jump" ? -0.45 : 0.25;
      const targetLegR = state === "jump" ? 0.35 : -0.35;
      p.leftLegPivot.rotation.x += (targetLegL - p.leftLegPivot.rotation.x) * smooth;
      p.rightLegPivot.rotation.x += (targetLegR - p.rightLegPivot.rotation.x) * smooth;
      p.leftArmPivot.rotation.x += (-0.65 - p.leftArmPivot.rotation.x) * smooth;
      p.rightArmPivot.rotation.x += (-1.05 - p.rightArmPivot.rotation.x) * smooth;
    } else if (state === "walk" || state === "run") {
      const amp = state === "run" ? 0.72 : 0.44;
      const spd = state === "run" ? 13 : 8.5;
      const s = Math.sin(phase * spd);
      p.leftLegPivot.rotation.x = s * amp;
      p.rightLegPivot.rotation.x = -s * amp;
      p.leftArmPivot.rotation.x = -s * amp * 0.78;
      p.rightArmPivot.rotation.x = -0.92 + s * 0.16;
    } else if (state === "shoot") {
      p.leftLegPivot.rotation.x *= 0.85;
      p.rightLegPivot.rotation.x *= 0.85;
      p.rightArmPivot.rotation.x = -1.35 + Math.sin(phase * 25) * 0.08;
      p.leftArmPivot.rotation.x += (-0.35 - p.leftArmPivot.rotation.x) * smooth;
    } else {
      p.leftLegPivot.rotation.x *= 0.84;
      p.rightLegPivot.rotation.x *= 0.84;
      p.leftArmPivot.rotation.x = Math.sin(phase * 2.2) * 0.05;
      p.rightArmPivot.rotation.x = -1.05 + Math.sin(phase * 2.2) * 0.03;
    }
  };

  return rig;
}

// First-person viewmodel weapon mesh with recoil, reload, muzzle flash, silencer/scope
export function createWeaponViewmodel(weaponId, hasSilencer = false) {
  const g = new THREE.Group();
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e2736, metalness: 0.78, roughness: 0.28 });
  const accentMat = new THREE.MeshBasicMaterial({ color: weaponId === "launcher" ? 0xff5a36 : 0x00e5ff });

  const specs = {
    pistol: { body: [0.06, 0.09, 0.28], barrel: [0.03, 0.03, 0.16], z: -0.45 },
    rifle: { body: [0.07, 0.11, 0.56], barrel: [0.03, 0.03, 0.26], z: -0.58 },
    smg: { body: [0.075, 0.12, 0.4], barrel: [0.035, 0.035, 0.18], z: -0.52 },
    sniper: { body: [0.07, 0.11, 0.78], barrel: [0.03, 0.03, 0.36], z: -0.68 },
    launcher: { body: [0.13, 0.14, 0.58], barrel: [0.12, 0.12, 0.22], z: -0.56 },
  };
  const s = specs[weaponId] || specs.rifle;

  const body = new THREE.Mesh(new THREE.BoxGeometry(...s.body), darkMetal);
  g.add(body);

  const barrel = new THREE.Mesh(new THREE.BoxGeometry(...s.barrel), darkMetal);
  barrel.position.set(0, 0.025, -s.body[2] * 0.55);
  g.add(barrel);

  const strip = new THREE.Mesh(new THREE.BoxGeometry(s.body[0] + 0.008, 0.015, s.body[2] * 0.7), accentMat);
  strip.position.set(0, s.body[1] * 0.45, 0);
  g.add(strip);

  if (weaponId === "sniper" || weaponId === "rifle" || hasSilencer) {
    const scope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.026, weaponId === "sniper" ? 0.26 : 0.12, 10),
      darkMetal
    );
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, s.body[1] * 0.78, -0.02);
    g.add(scope);
  }

  if (hasSilencer) {
    const sil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.18, 10),
      new THREE.MeshStandardMaterial({ color: 0x0b1018, metalness: 0.9, roughness: 0.2 })
    );
    sil.rotation.x = Math.PI / 2;
    sil.position.set(0, 0.025, -s.body[2] * 0.55 - s.barrel[2] * 0.7);
    g.add(sil);
  }

  const flash = new THREE.Mesh(
    new THREE.ConeGeometry(0.08, 0.22, 6),
    new THREE.MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.9 })
  );
  flash.rotation.x = -Math.PI / 2;
  flash.position.set(0, 0.03, -s.body[2] * 0.75 - 0.16);
  flash.visible = false;
  g.add(flash);

  g.position.set(0.28, -0.24, s.z);
  return { group: g, flash, basePos: g.position.clone() };
}
