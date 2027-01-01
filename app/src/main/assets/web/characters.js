import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
const spriteTexCache = new Map();
let cachedCustomGltf = null;
let cachedCustomUrl = null;

function makeFallbackSpriteTexture(charId, team, isBoss) {
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 240;
  const ctx = c.getContext("2d");
  const palettes = {
    voxel: "#00acc1",
    soldier: "#4caf50",
    robot: "#607d8b",
    striker: "#ff5a36",
    custom_glb: "#ffb300",
  };
  const body = isBoss ? "#ffd54f" : palettes[charId] || "#00acc1";
  const accent = team === "blue" ? "#29b6f6" : "#ff5252";

  // Subtle glow aura
  const grd = ctx.createRadialGradient(80, 120, 16, 80, 120, 96);
  grd.addColorStop(0, accent + "66");
  grd.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 160, 240);

  // Legs
  ctx.fillStyle = "#1f2937";
  ctx.fillRect(52, 148, 22, 76);
  ctx.fillRect(86, 148, 22, 76);
  // Torso
  ctx.fillStyle = body;
  ctx.fillRect(42, 78, 76, 74);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(42, 78, 76, 74);
  // Arms
  ctx.fillStyle = body;
  ctx.fillRect(20, 84, 20, 62);
  ctx.fillRect(120, 84, 20, 62);
  // Head
  ctx.fillStyle = "#e0b088";
  ctx.fillRect(54, 24, 52, 50);
  // Visor
  ctx.fillStyle = accent;
  ctx.fillRect(60, 42, 40, 12);
  // Boss crown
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
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

function getCharacterSpriteTexture(charId, team, isBoss) {
  const key = `${charId}_${team}_${isBoss ? "boss" : "std"}`;
  if (spriteTexCache.has(key)) return spriteTexCache.get(key);

  const fallback = makeFallbackSpriteTexture(charId, team, isBoss);
  spriteTexCache.set(key, fallback);

  // Try loading Android virtual origin portrait image
  const imgUrl = `../sprites/${charId === "custom_glb" ? "voxel" : charId}.jpg`;
  texLoader.load(
    imgUrl,
    (loaded) => {
      const mat = loaded;
      spriteTexCache.set(key, mat);
    },
    undefined,
    () => {
      // Keep canvas fallback silently in standalone browser
    }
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

  // Invisible body/head hitboxes so raycaster can distinguish headshots in 2D mode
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

  // Refresh sprite map asynchronously if real portrait texture finishes loading
  const imgUrl = `../sprites/${charId === "custom_glb" ? "voxel" : charId}.jpg`;
  texLoader.load(
    imgUrl,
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

export async function loadCustomGlbFromDataOrUrl(source) {
  if (!source) return null;
  if (cachedCustomGltf && cachedCustomUrl === source) return cachedCustomGltf;

  return new Promise((resolve) => {
    loader.load(
      source,
      (gltf) => {
        cachedCustomGltf = gltf;
        cachedCustomUrl = source;
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.warn("GLTFLoader failed for", source, err);
        resolve(null);
      }
    );
  });
}

export async function loadCustomGlbFromBuffer(arrayBuffer) {
  return new Promise((resolve) => {
    loader.parse(
      arrayBuffer,
      "",
      (gltf) => {
        cachedCustomGltf = gltf;
        cachedCustomUrl = "__uploaded__";
        resolve(gltf);
      },
      (err) => {
        console.warn("GLTFLoader parse failed", err);
        resolve(null);
      }
    );
  });
}

export function hasCustomGlb() {
  return !!cachedCustomGltf;
}

export function getLastGlbAnimationInfo() {
  if (!cachedCustomGltf) return { loaded: false, hasClips: false, hasLocomotionClip: false, clipCount: 0 };
  const clips = cachedCustomGltf.animations || [];
  const hasLocomotionClip = clips.some((c) => {
    const n = (c.name || "").toLowerCase();
    return n.includes("walk") || n.includes("run") || n.includes("sprint") || n.includes("jog") || n.includes("move") || n.includes("dash") || n.includes("step") || n.includes("locomotion");
  }) || clips.length >= 2;
  return { loaded: true, hasClips: clips.length > 0, hasLocomotionClip, clipCount: clips.length };
}

// Normalize any loaded GLB model to ~1.8m tall, grounded at y = 0, with shadows + guaranteed walk/run animation
function normalizeGltfInstance(gltf, enableShadows) {
  const wrapper = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const scene = gltf.scene.clone(true);

  scene.traverse((node) => {
    if (node.isMesh) {
      node.castShadow = enableShadows;
      node.receiveShadow = enableShadows;
      node.userData.isCharacterMesh = true;
    }
  });

  const box = new THREE.Box3().setFromObject(scene);
  const size = new THREE.Vector3();
  box.getSize(size);
  const height = Math.max(size.y, 0.01);
  const scale = 1.8 / height;
  scene.scale.setScalar(scale);

  // Recompute bounds after scale to seat feet firmly at y = 0
  const scaledBox = new THREE.Box3().setFromObject(scene);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);
  scene.position.x -= center.x;
  scene.position.z -= center.z;
  scene.position.y -= scaledBox.min.y;

  const baseSceneY = scene.position.y;
  bodyPivot.add(scene);
  wrapper.add(bodyPivot);

  // 1) Smart AnimationMixer matching for built-in GLB clips
  let mixer = null;
  const actions = {};
  let hasLocomotionClip = false;
  if (gltf.animations && gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(scene);
    gltf.animations.forEach((clip) => {
      const name = (clip.name || "").toLowerCase();
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat);
      if (!actions.idle && (name.includes("idle") || name.includes("stand") || name.includes("breath"))) {
        actions.idle = action;
      } else if (!actions.run && (name.includes("run") || name.includes("sprint") || name.includes("jog") || name.includes("dash"))) {
        actions.run = action;
        hasLocomotionClip = true;
      } else if (!actions.walk && (name.includes("walk") || name.includes("move") || name.includes("step") || name.includes("locomotion"))) {
        actions.walk = action;
        hasLocomotionClip = true;
      } else if (!actions.shoot && (name.includes("shoot") || name.includes("attack") || name.includes("fire") || name.includes("aim") || name.includes("punch"))) {
        actions.shoot = action;
      }
    });

    // Positional fallback if clips have generic names (e.g. "Animation", "Take 001")
    if (!actions.idle && gltf.animations[0]) actions.idle = mixer.clipAction(gltf.animations[0]);
    if (!actions.walk && gltf.animations.length >= 2) {
      const second = mixer.clipAction(gltf.animations[1]);
      if (second !== actions.idle) {
        actions.walk = second;
        hasLocomotionClip = true;
      }
    }
    if (!actions.run && gltf.animations.length >= 3) {
      const third = mixer.clipAction(gltf.animations[2]);
      if (third !== actions.idle && third !== actions.walk) {
        actions.run = third;
        hasLocomotionClip = true;
      }
    }
    // Reuse walk clip at higher speed for run (and vice versa) if only one locomotion clip exists
    if (!actions.run && actions.walk) actions.run = actions.walk;
    if (!actions.walk && actions.run) actions.walk = actions.run;

    if (actions.idle) actions.idle.play();
  }

  // 2) Auto-detect limb bones/meshes for procedural walk/run when GLB lacks locomotion clips
  const limbRig = {
    leftLegs: [],
    rightLegs: [],
    leftArms: [],
    rightArms: [],
    heads: [],
    spines: [],
    hasLimbs: false,
  };

  const recordLimb = (node, list) => {
    list.push({ node, baseRotX: node.rotation.x, baseRotZ: node.rotation.z });
    limbRig.hasLimbs = true;
  };

  const seenNodes = new Set();
  scene.traverse((node) => {
    if (!(node.isBone || (node.isGroup && node !== scene) || node.isMesh)) return;
    if (seenNodes.has(node)) return;
    const n = (node.name || "").toLowerCase();
    if (!n) return;

    const isLeft = n.includes("left") || /(^|[_\-.\s])l([_\-.\s]|$)/.test(n) || n.endsWith("_l") || n.endsWith(".l");
    const isRight = n.includes("right") || /(^|[_\-.\s])r([_\-.\s]|$)/.test(n) || n.endsWith("_r") || n.endsWith(".r");

    if (n.includes("head") || n.includes("neck")) {
      seenNodes.add(node);
      recordLimb(node, limbRig.heads);
    } else if (n.includes("spine") || n.includes("torso") || n.includes("chest") || n.includes("waist")) {
      seenNodes.add(node);
      recordLimb(node, limbRig.spines);
    } else if (n.includes("leg") || n.includes("thigh") || n.includes("foot") || n.includes("calf") || n.includes("shin") || n.includes("knee")) {
      seenNodes.add(node);
      if (isLeft) recordLimb(node, limbRig.leftLegs);
      else if (isRight) recordLimb(node, limbRig.rightLegs);
    } else if (n.includes("arm") || n.includes("shoulder") || n.includes("hand") || n.includes("elbow") || n.includes("forearm")) {
      seenNodes.add(node);
      if (isLeft) recordLimb(node, limbRig.leftArms);
      else if (isRight) recordLimb(node, limbRig.rightArms);
    }
  });

  // Fallback for unnamed multi-mesh Blockbench/Minecraft GLBs: split legs/arms by world-space Y/X bounds
  if (!limbRig.hasLimbs) {
    const meshes = [];
    scene.traverse((node) => {
      if (node.isMesh && node.parent) meshes.push(node);
    });
    if (meshes.length >= 4) {
      const tempBox = new THREE.Box3();
      const tempCenter = new THREE.Vector3();
      meshes.forEach((m) => {
        tempBox.setFromObject(m);
        tempBox.getCenter(tempCenter);
        if (tempCenter.y < 0.85 && Math.abs(tempCenter.x) > 0.05) {
          recordLimb(m, tempCenter.x < 0 ? limbRig.leftLegs : limbRig.rightLegs);
        } else if (tempCenter.y >= 0.85 && tempCenter.y < 1.45 && Math.abs(tempCenter.x) > 0.24) {
          recordLimb(m, tempCenter.x < 0 ? limbRig.leftArms : limbRig.rightArms);
        }
      });
    }
  }

  return {
    group: wrapper,
    bodyPivot,
    glbScene: scene,
    baseSceneY,
    mixer,
    actions,
    activeAction: actions.idle || null,
    hasLocomotionClip,
    limbRig,
    procedural: null,
  };
}

// Create articulated procedural 3D character (~1.8m tall) for instant display & fallback
function buildProceduralCharacter(charId, team, enableShadows) {
  const root = new THREE.Group();
  const teamAccent = team === "blue" ? 0x29b6f6 : 0xff5252;

  const palettes = {
    voxel: { skin: 0xd9a077, body: 0x00acc1, legs: 0x283593, armor: 0x263238, visor: 0xffb300, blocky: true },
    soldier: { skin: 0xd7a886, body: 0x455a45, legs: 0x2f3b32, armor: 0x263238, visor: 0x111111, blocky: false },
    robot: { skin: 0x546e7a, body: 0x37474f, legs: 0x263238, armor: 0x78909c, visor: 0x00e5ff, blocky: false },
    striker: { skin: 0xd79f78, body: 0x212121, legs: 0x1b2330, armor: 0xff5a36, visor: 0x00e5ff, blocky: false },
    custom_glb: { skin: 0xd9a077, body: 0x00acc1, legs: 0x283593, armor: 0xffb300, visor: 0x00e5ff, blocky: true },
  };
  const p = palettes[charId] || palettes.voxel;

  const makeMat = (color, metal = 0.15, rough = 0.72, emissive = 0x000000) =>
    new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, emissive });

  const meshify = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = enableShadows;
    m.receiveShadow = enableShadows;
    return m;
  };

  // Legs (pivot at hip y = 0.78)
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

  // Torso (y = 0.78 .. 1.38)
  const torso = meshify(
    new THREE.BoxGeometry(0.54, 0.62, 0.3),
    makeMat(p.body, charId === "robot" ? 0.6 : 0.2, charId === "robot" ? 0.35 : 0.75)
  );
  torso.position.y = 1.09;

  // Armor chest plate + team strip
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

  // Head (y = 1.40 .. 1.80)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.42, 0);
  const headGeo = p.blocky
    ? new THREE.BoxGeometry(0.38, 0.38, 0.38)
    : new THREE.BoxGeometry(0.31, 0.35, 0.31);
  const head = meshify(headGeo, makeMat(p.skin, charId === "robot" ? 0.65 : 0.1, 0.65));
  head.position.y = 0.19;
  head.userData.isHead = true;
  headPivot.add(head);

  // Helmet / hair / visor
  const helmet = meshify(
    new THREE.BoxGeometry(p.blocky ? 0.42 : 0.36, 0.16, p.blocky ? 0.42 : 0.36),
    makeMat(p.armor, 0.45, 0.4)
  );
  helmet.position.y = 0.32;
  helmet.userData.isHead = true;
  headPivot.add(helmet);

  const visor = meshify(
    new THREE.BoxGeometry(p.blocky ? 0.32 : 0.28, 0.08, 0.06),
    new THREE.MeshBasicMaterial({ color: p.visor })
  );
  visor.position.set(0, 0.21, -0.18);
  visor.userData.isHead = true;
  headPivot.add(visor);

  // Arms (pivot at shoulder y = 1.34)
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

  // Held tactical rifle attached to right arm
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

export function createCharacterRig(charId, team = "red", enableShadows = true, renderStyle = "3d", isBoss = false) {
  let rig;
  if (renderStyle === "2d") {
    rig = build2DSpriteCharacter(charId, team, isBoss);
  } else if ((charId === "custom_glb" || charId === "voxel") && cachedCustomGltf) {
    rig = normalizeGltfInstance(cachedCustomGltf, enableShadows);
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
      ctx.fillText(name.slice(0, 14), 64, 10);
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

    // 1) GLB with AnimationMixer and/or auto-detected limbs + full-body locomotion fallback
    if (rig.mixer || rig.limbRig || rig.bodyPivot) {
      if (rig.mixer) {
        const isMoving = state === "walk" || state === "run";
        let target = state === "run" ? rig.actions.run : state === "walk" ? rig.actions.walk : state === "shoot" ? rig.actions.shoot : rig.actions.idle;
        if (!target && isMoving) target = rig.actions.walk || rig.actions.run || rig.actions.idle;
        if (!target) target = rig.actions.idle;

        if (target && rig.activeAction !== target) {
          if (rig.activeAction) rig.activeAction.fadeOut(0.18);
          target.reset().fadeIn(0.18).play();
          rig.activeAction = target;
        }
        if (target) {
          const sharedClip = rig.actions.walk && rig.actions.walk === rig.actions.run;
          target.timeScale = state === "run" ? (sharedClip ? 1.45 : 1.15) : state === "walk" ? 1.0 : state === "shoot" ? 1.25 : 1.0;
        }
        rig.mixer.update(dt);
      }

      // Guaranteed visible walk/run motion when GLB has no locomotion clips
      if (!rig.hasLocomotionClip) {
        const lr = rig.limbRig;
        const bp = rig.bodyPivot;
        const smooth = Math.min(1, dt * 12);

        if (state === "walk" || state === "run") {
          const isRun = state === "run";
          const freq = isRun ? 13.5 : 8.5;
          const swing = isRun ? 0.68 : 0.42;
          const s = Math.sin(phase * freq);
          const bounce = Math.abs(Math.sin(phase * freq)) * (isRun ? 0.11 : 0.055);
          const lean = isRun ? 0.14 : 0.06;
          const sway = Math.cos(phase * freq) * (isRun ? 0.055 : 0.025);

          if (lr && lr.hasLimbs) {
            lr.leftLegs.forEach((l) => { l.node.rotation.x = l.baseRotX + s * swing; });
            lr.rightLegs.forEach((l) => { l.node.rotation.x = l.baseRotX - s * swing; });
            lr.leftArms.forEach((l) => { l.node.rotation.x = l.baseRotX - s * swing * 0.78; });
            lr.rightArms.forEach((l) => { l.node.rotation.x = l.baseRotX + s * swing * 0.78; });
            lr.spines.forEach((sp) => { sp.node.rotation.x = sp.baseRotX + lean * 0.5; });
            lr.heads.forEach((h) => { h.node.rotation.z = h.baseRotZ + sway * 0.4; });
          }
          if (bp) {
            bp.position.y += (bounce - bp.position.y) * smooth;
            bp.rotation.x += (lean - bp.rotation.x) * smooth;
            bp.rotation.z += (sway - bp.rotation.z) * smooth;
          }
        } else if (state === "shoot") {
          if (lr && lr.hasLimbs) {
            lr.leftLegs.forEach((l) => { l.node.rotation.x += (l.baseRotX - l.node.rotation.x) * smooth; });
            lr.rightLegs.forEach((l) => { l.node.rotation.x += (l.baseRotX - l.node.rotation.x) * smooth; });
            lr.rightArms.forEach((l) => { l.node.rotation.x = l.baseRotX - 1.15 + Math.sin(phase * 26) * 0.08; });
            lr.leftArms.forEach((l) => { l.node.rotation.x += (l.baseRotX - 0.35 - l.node.rotation.x) * smooth; });
          }
          if (bp) {
            const recoilBack = -0.04 + Math.sin(phase * 24) * 0.025;
            bp.position.y += (0 - bp.position.y) * smooth;
            bp.rotation.x += (recoilBack - bp.rotation.x) * smooth;
            bp.rotation.z += (0 - bp.rotation.z) * smooth;
          }
        } else {
          // Subtle idle breathing
          const breath = Math.sin(phase * 2.4) * 0.014;
          if (lr && lr.hasLimbs) {
            lr.leftLegs.forEach((l) => { l.node.rotation.x += (l.baseRotX - l.node.rotation.x) * smooth; });
            lr.rightLegs.forEach((l) => { l.node.rotation.x += (l.baseRotX - l.node.rotation.x) * smooth; });
            lr.leftArms.forEach((l) => { l.node.rotation.x += (l.baseRotX + breath * 2 - l.node.rotation.x) * smooth; });
            lr.rightArms.forEach((l) => { l.node.rotation.x += (l.baseRotX - breath * 2 - l.node.rotation.x) * smooth; });
            lr.spines.forEach((sp) => { sp.node.rotation.x += (sp.baseRotX - sp.node.rotation.x) * smooth; });
            lr.heads.forEach((h) => { h.node.rotation.z += (h.baseRotZ - h.node.rotation.z) * smooth; });
          }
          if (bp) {
            bp.position.y += (Math.max(0, breath) - bp.position.y) * smooth;
            bp.rotation.x += (0 - bp.rotation.x) * smooth;
            bp.rotation.z += (0 - bp.rotation.z) * smooth;
          }
        }
      }
      return;
    }

    const p = rig.procedural;
    if (!p) return;
    if (state === "walk" || state === "run") {
      const amp = state === "run" ? 0.65 : 0.4;
      const spd = state === "run" ? 12 : 8;
      p.leftLegPivot.rotation.x = Math.sin(phase * spd) * amp;
      p.rightLegPivot.rotation.x = -Math.sin(phase * spd) * amp;
      p.leftArmPivot.rotation.x = -Math.sin(phase * spd) * amp * 0.7;
      p.rightArmPivot.rotation.x = -0.95 + Math.sin(phase * spd) * 0.12;
    } else if (state === "shoot") {
      p.leftLegPivot.rotation.x *= 0.85;
      p.rightLegPivot.rotation.x *= 0.85;
      p.rightArmPivot.rotation.x = -1.35 + Math.sin(phase * 25) * 0.08;
    } else {
      p.leftLegPivot.rotation.x *= 0.85;
      p.rightLegPivot.rotation.x *= 0.85;
      p.leftArmPivot.rotation.x = Math.sin(phase * 2) * 0.05;
      p.rightArmPivot.rotation.x = -1.05 + Math.sin(phase * 2) * 0.03;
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

  // Scope optic for rifle/sniper or when attachment toggled
  if (weaponId === "sniper" || weaponId === "rifle" || hasSilencer) {
    const scope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.026, weaponId === "sniper" ? 0.26 : 0.12, 10),
      darkMetal
    );
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, s.body[1] * 0.78, -0.02);
    g.add(scope);
  }

  // Optional Silencer attachment
  if (hasSilencer) {
    const sil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.18, 10),
      new THREE.MeshStandardMaterial({ color: 0x0b1018, metalness: 0.9, roughness: 0.2 })
    );
    sil.rotation.x = Math.PI / 2;
    sil.position.set(0, 0.025, -s.body[2] * 0.55 - s.barrel[2] * 0.7);
    g.add(sil);
  }

  // Muzzle flash sprite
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
