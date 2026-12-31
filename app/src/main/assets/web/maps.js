import * as THREE from "three";

// Procedural Canvas textures (zero broken external URLs, works offline!)
function makeGridTexture(bg, line, repeat = 12, accent = null) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle surface noise
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }

  ctx.strokeStyle = line;
  ctx.lineWidth = 3;
  ctx.strokeRect(1, 1, 254, 254);
  ctx.beginPath();
  ctx.moveTo(128, 0); ctx.lineTo(128, 256);
  ctx.moveTo(0, 128); ctx.lineTo(256, 128);
  ctx.stroke();

  if (accent) {
    ctx.fillStyle = accent;
    ctx.fillRect(24, 24, 16, 4);
    ctx.fillRect(200, 224, 28, 4);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

function makeBuildingTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#162238";
  ctx.fillRect(0, 0, 128, 256);
  for (let y = 14; y < 245; y += 26) {
    for (let x = 12; x < 118; x += 26) {
      const lit = Math.random() > 0.38;
      ctx.fillStyle = lit ? (Math.random() > 0.72 ? "#ff7043" : "#00e5ff") : "#0c1524";
      ctx.globalAlpha = lit ? 0.68 : 1;
      ctx.fillRect(x, y, 16, 14);
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function buildMap(scene, mapId = "city", quality = "medium") {
  const group = new THREE.Group();
  const colliders = []; // Array of THREE.Box3
  const enableShadows = quality !== "low";
  const arenaHalf = 34;

  const isUltra = quality === "ultra";
  const isHighOrUltra = quality === "high" || isUltra;

  // Clear previous sky/fog settings per map
  if (mapId === "desert") {
    scene.background = new THREE.Color(0xdcb47e);
    scene.fog = new THREE.FogExp2(0xd9b37c, isUltra ? 0.009 : quality === "low" ? 0.022 : 0.014);
  } else if (mapId === "factory") {
    scene.background = new THREE.Color(0x19202c);
    scene.fog = new THREE.FogExp2(0x19202c, isUltra ? 0.01 : quality === "low" ? 0.024 : 0.016);
  } else {
    scene.background = new THREE.Color(0x0b1528);
    scene.fog = new THREE.FogExp2(0x0d1930, isUltra ? 0.009 : quality === "low" ? 0.023 : 0.015);
  }

  // Lighting rig
  const hemi = new THREE.HemisphereLight(
    mapId === "desert" ? 0xffe0b2 : mapId === "factory" ? 0xcfd8dc : 0x64b5f6,
    mapId === "desert" ? 0x8d6e63 : 0x101828,
    isUltra ? 1.05 : mapId === "desert" ? 0.9 : 0.75
  );
  group.add(hemi);

  const dir = new THREE.DirectionalLight(
    mapId === "desert" ? 0xfff3e0 : mapId === "factory" ? 0xffe082 : 0xb3e5fc,
    isUltra ? 1.45 : mapId === "desert" ? 1.25 : 1.05
  );
  dir.position.set(22, 34, 18);
  if (enableShadows) {
    dir.castShadow = true;
    const mapSize = isHighOrUltra ? 2048 : 1024;
    dir.shadow.mapSize.set(mapSize, mapSize);
    dir.shadow.camera.near = 2;
    dir.shadow.camera.far = 95;
    dir.shadow.camera.left = -38;
    dir.shadow.camera.right = 38;
    dir.shadow.camera.top = 38;
    dir.shadow.camera.bottom = -38;
  }
  group.add(dir);

  // Extra atmospheric accent lights on High/Ultra
  if (isHighOrUltra) {
    const p1 = new THREE.PointLight(mapId === "desert" ? 0xffb74d : 0x00e5ff, isUltra ? 1.4 : 0.85, 36);
    p1.position.set(-16, 6, -12);
    const p2 = new THREE.PointLight(mapId === "factory" ? 0xffca28 : 0xff5a36, isUltra ? 1.4 : 0.85, 36);
    p2.position.set(16, 6, 12);
    group.add(p1, p2);
  }

  // Floor
  const floorTex =
    mapId === "desert"
      ? makeGridTexture("#c89f65", "rgba(120,82,42,0.18)", 16)
      : mapId === "factory"
      ? makeGridTexture("#374151", "rgba(255,193,7,0.16)", 14, "#ffb300")
      : makeGridTexture("#182130", "rgba(0,229,255,0.18)", 16, "#00e5ff");

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(arenaHalf * 2 + 8, arenaHalf * 2 + 8),
    new THREE.MeshStandardMaterial({
      map: quality === "low" ? null : floorTex,
      color: mapId === "desert" ? 0xd2a86e : mapId === "factory" ? 0x3b4656 : 0x1b2638,
      roughness: isUltra ? (mapId === "desert" ? 0.85 : 0.34) : mapId === "desert" ? 0.95 : 0.72,
      metalness: isUltra ? (mapId === "desert" ? 0.12 : 0.52) : mapId === "factory" ? 0.35 : 0.1,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = enableShadows;
  group.add(floor);

  const addBox = (x, y, z, w, h, d, mat, registerCollider = true) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = enableShadows;
    mesh.receiveShadow = enableShadows;
    group.add(mesh);
    if (registerCollider) {
      colliders.push(new THREE.Box3().setFromObject(mesh));
    }
    return mesh;
  };

  // Perimeter walls
  const wallMat = new THREE.MeshStandardMaterial({
    color: mapId === "desert" ? 0x9f7a4c : mapId === "factory" ? 0x2c3545 : 0x1a263a,
    roughness: 0.85,
  });
  const wH = mapId === "factory" ? 9 : 4.5;
  addBox(0, 0, -arenaHalf, arenaHalf * 2, wH, 1.6, wallMat);
  addBox(0, 0, arenaHalf, arenaHalf * 2, wH, 1.6, wallMat);
  addBox(-arenaHalf, 0, 0, 1.6, wH, arenaHalf * 2, wallMat);
  addBox(arenaHalf, 0, 0, 1.6, wH, arenaHalf * 2, wallMat);

  if (mapId === "city") {
    const bTex = quality === "low" ? null : makeBuildingTexture();
    const bMat = new THREE.MeshStandardMaterial({ map: bTex, color: 0xffffff, roughness: 0.65, metalness: 0.25 });
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0x37474f, roughness: 0.8 });
    const carBlueMat = new THREE.MeshStandardMaterial({ color: 0x0288d1, metalness: 0.65, roughness: 0.35 });
    const carRedMat = new THREE.MeshStandardMaterial({ color: 0xe64a19, metalness: 0.65, roughness: 0.35 });

    // Central plaza cover
    addBox(0, 0, 0, 5, 2.2, 5, barrierMat);
    addBox(-10, 0, -4, 3.2, 1.5, 1.2, barrierMat);
    addBox(10, 0, 4, 3.2, 1.5, 1.2, barrierMat);
    addBox(-4, 0, 11, 1.2, 1.5, 3.5, barrierMat);
    addBox(4, 0, -11, 1.2, 1.5, 3.5, barrierMat);

    // City towers / cover blocks
    addBox(-16, 0, 10, 6, 10, 6, bMat);
    addBox(16, 0, -10, 6, 12, 6, bMat);
    addBox(-20, 0, -2, 4.5, 7, 4.5, bMat);
    addBox(20, 0, 2, 4.5, 8.5, 4.5, bMat);

    // Futuristic parked vehicles
    addBox(-7, 0, -14, 2.2, 1.3, 4.2, carBlueMat);
    addBox(7, 0, 14, 2.2, 1.3, 4.2, carRedMat);

    // Neon skyline silhouettes outside perimeter
    const skyPositions = [[-44, -22, 14, 30], [-36, 26, 12, 26], [42, -18, 13, 34], [38, 28, 14, 28], [0, -46, 18, 36], [0, 46, 18, 32]];
    skyPositions.forEach(([sx, sz, sw, sh]) => {
      addBox(sx, 0, sz, sw, sh, sw, bMat, false);
    });
  } else if (mapId === "desert") {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xa67c52, roughness: 0.96 });
    const bunkerMat = new THREE.MeshStandardMaterial({ color: 0x8d8272, roughness: 0.9 });
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x6d4c41, roughness: 0.88 });

    addBox(0, 0, 0, 6.5, 2.6, 2.2, bunkerMat);
    addBox(-11, 0, 6, 4.2, 2.4, 3.8, rockMat);
    addBox(11, 0, -6, 4.2, 2.4, 3.8, rockMat);
    addBox(-15, 0, -10, 5, 3.4, 2, bunkerMat);
    addBox(15, 0, 10, 5, 3.4, 2, bunkerMat);
    addBox(-5, 0, -15, 2.6, 1.4, 2.6, crateMat);
    addBox(5, 0, 15, 2.6, 1.4, 2.6, crateMat);
    addBox(-21, 0, 18, 5, 4.2, 5, rockMat);
    addBox(21, 0, -18, 5, 4.2, 5, rockMat);

    // Dunes outside walls
    const duneMat = new THREE.MeshStandardMaterial({ color: 0xcf9f63, roughness: 1.0 });
    const duneGeo = new THREE.SphereGeometry(12, 16, 10);
    [[-30, -40], [28, -42], [-44, 10], [44, -8], [0, 44]].forEach(([dx, dz]) => {
      const m = new THREE.Mesh(duneGeo, duneMat);
      m.position.set(dx, -6.5, dz);
      m.scale.set(1.6, 0.75, 1.2);
      group.add(m);
    });
  } else {
    // Factory interior
    const containerBlue = new THREE.MeshStandardMaterial({ color: 0x1565c0, metalness: 0.45, roughness: 0.55 });
    const containerRed = new THREE.MeshStandardMaterial({ color: 0xc62828, metalness: 0.45, roughness: 0.55 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0xffb300, metalness: 0.6, roughness: 0.38 });
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x8d6e63, roughness: 0.85 });

    // Overhead pipes & rafters
    for (let z = -22; z <= 22; z += 14) {
      addBox(0, 8.2, z, arenaHalf * 2, 0.6, 0.8, new THREE.MeshStandardMaterial({ color: 0x263238 }), false);
    }
    const pipeGeo = new THREE.CylinderGeometry(0.55, 0.55, arenaHalf * 2, 10);
    [-16, 16].forEach((px) => {
      const pipe = new THREE.Mesh(pipeGeo, pipeMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(px, 6.2, 0);
      group.add(pipe);
    });

    // Shipping containers & crate stacks
    addBox(0, 0, -4, 7.5, 2.8, 2.6, containerBlue);
    addBox(0, 0, 8, 7.5, 2.8, 2.6, containerRed);
    addBox(-13, 0, -6, 2.8, 2.6, 7.2, containerRed);
    addBox(13, 0, 6, 2.8, 2.6, 7.2, containerBlue);
    addBox(-10, 0, 14, 2.2, 1.8, 2.2, crateMat);
    addBox(-10, 1.8, 14, 1.8, 1.6, 1.8, crateMat, false);
    addBox(10, 0, -14, 2.2, 1.8, 2.2, crateMat);
    addBox(19, 0, 0, 3.5, 3.6, 3.5, crateMat);
    addBox(-19, 0, 0, 3.5, 3.6, 3.5, crateMat);
  }

  // Flag stands for Capture the Flag & Bomb site markers for Defuse
  const blueFlag = new THREE.Group();
  const poleB = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2), new THREE.MeshStandardMaterial({ color: 0xcfd8dc }));
  poleB.position.y = 1.6;
  const clothB = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, 0.08), new THREE.MeshBasicMaterial({ color: 0x29b6f6 }));
  clothB.position.set(0.55, 2.75, 0);
  blueFlag.add(poleB, clothB);
  blueFlag.position.set(-22, 0, -22);
  group.add(blueFlag);

  const redFlag = new THREE.Group();
  const poleR = poleB.clone();
  const clothR = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, 0.08), new THREE.MeshBasicMaterial({ color: 0xff5252 }));
  clothR.position.set(0.55, 2.75, 0);
  redFlag.add(poleR, clothR);
  redFlag.position.set(22, 0, 22);
  group.add(redFlag);

  const bombSite = new THREE.Mesh(
    new THREE.RingGeometry(1.8, 2.2, 24),
    new THREE.MeshBasicMaterial({ color: 0xffb300, side: THREE.DoubleSide })
  );
  bombSite.rotation.x = -Math.PI / 2;
  bombSite.position.set(0, 0.04, 15);
  group.add(bombSite);

  // Ambient floating dust / spark particles (scaled by graphics quality)
  let particles = null;
  if (quality !== "low") {
    const count = isUltra ? 260 : quality === "high" ? 140 : 60;
    const pGeo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * arenaHalf * 2;
      pos[i * 3 + 1] = 0.6 + Math.random() * 8.5;
      pos[i * 3 + 2] = (Math.random() - 0.5) * arenaHalf * 2;
    }
    pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const pMat = new THREE.PointsMaterial({
      color: mapId === "desert" ? 0xffe0b2 : mapId === "factory" ? 0xffb300 : 0x00e5ff,
      size: isUltra ? 0.18 : 0.13,
      transparent: true,
      opacity: isUltra ? 0.78 : 0.55,
    });
    particles = new THREE.Points(pGeo, pMat);
    group.add(particles);
  }

  scene.add(group);

  const blueSpawns = [
    new THREE.Vector3(-22, 0, -22),
    new THREE.Vector3(-18, 0, -24),
    new THREE.Vector3(-24, 0, -16),
    new THREE.Vector3(-14, 0, -22),
    new THREE.Vector3(-22, 0, -12),
  ];
  const redSpawns = [
    new THREE.Vector3(22, 0, 22),
    new THREE.Vector3(18, 0, 24),
    new THREE.Vector3(24, 0, 16),
    new THREE.Vector3(14, 0, 22),
    new THREE.Vector3(22, 0, 12),
  ];

  return { group, colliders, blueSpawns, redSpawns, blueFlag, redFlag, bombSite, arenaHalf, particles };
}
