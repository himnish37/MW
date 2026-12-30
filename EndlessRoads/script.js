(() => {
  'use strict';

  // =========================================================================
  // CONFIGURATION & SETTINGS STATE
  // =========================================================================
  const MAX_SPEED_KMH = 300;
  const MAX_SPEED_MS = MAX_SPEED_KMH / 3.6; // ~83.33 m/s
  const REVERSE_MAX_MS = 45 / 3.6;
  const ROAD_WIDTH = 10.6;
  const SHOULDER_WIDTH = 14.0;
  const CHUNK_LEN = 80;
  const CHUNK_STEPS = 20;

  // 8-speed automatic gear ceiling speeds (km/h)
  const GEAR_MAX_KMH = [0, 52, 92, 134, 174, 212, 246, 276, 305];

  const DEFAULT_KEYS = {
    accelerate: ['KeyW', 'ArrowUp'],
    brake:      ['KeyS', 'ArrowDown'],
    left:       ['KeyA', 'ArrowLeft'],
    right:      ['KeyD', 'ArrowRight'],
    handbrake:  ['Space', ''],
    camera:     ['KeyC', ''],
    reset:      ['KeyR', '']
  };

  const ACTION_LABELS = {
    accelerate: 'Accelerate',
    brake:      'Brake / Reverse',
    left:       'Steer Left',
    right:      'Steer Right',
    handbrake:  'Handbrake',
    camera:     'Switch Camera',
    reset:      'Reset to Road'
  };

  const settings = {
    preset: 'high',
    timeOfDay: 'day',
    shadows: true,
    renderScale: 1.0,
    drawDistance: 600,
    sceneryDensity: 100,
    muted: false,
    engineVol: 0.7,
    ambientVol: 0.6,
    keys: JSON.parse(JSON.stringify(DEFAULT_KEYS))
  };

  // =========================================================================
  // DETERMINISTIC ROAD & TERRAIN MATH (-Z IS FORWARD)
  // =========================================================================
  function getRoadX(z) {
    return (
      Math.sin(z * 0.0042) * 34 +
      Math.sin(z * 0.0017 + 1.3) * 58 +
      Math.cos(z * 0.0085) * 9
    );
  }

  function getRoadY(z) {
    return (
      Math.sin(z * 0.0055) * 4.5 +
      Math.cos(z * 0.0023 + 0.7) * 7.5 +
      Math.sin(z * 0.011) * 1.2
    );
  }

  function getRoadTangent(z) {
    const eps = 0.5;
    const dx = getRoadX(z - eps) - getRoadX(z + eps);
    const dy = getRoadY(z - eps) - getRoadY(z + eps);
    const dz = -2 * eps;
    const len = Math.hypot(dx, dy, dz);
    return { x: dx / len, y: dy / len, z: dz / len };
  }

  function getTerrainY(x, z) {
    const rx = getRoadX(z);
    const ry = getRoadY(z);
    const dist = Math.abs(x - rx);

    // Strictly flat corridor under road & shoulder so terrain never clips asphalt
    const flatHalf = SHOULDER_WIDTH * 0.5 + 1.5;
    if (dist <= flatHalf) {
      return ry - 0.14;
    }

    const t = Math.min(1, (dist - flatHalf) / 26);
    const smooth = t * t * (3 - 2 * t);

    const hill =
      Math.sin(x * 0.025 + z * 0.012) * 7.5 +
      Math.cos(x * 0.014 - z * 0.019) * 10.0 +
      Math.sin(x * 0.055 + z * 0.045) * 2.2 +
      Math.min(18, (dist - flatHalf) * 0.14);

    return (ry - 0.14) + hill * smooth;
  }

  // Deterministic pseudo-random helper for chunk props
  function seededRandom(seed) {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  // =========================================================================
  // THREE.JS SCENE SETUP
  // =========================================================================
  const container = document.getElementById('canvas-container');
  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.2,
    1200
  );

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * settings.renderScale);
  renderer.shadowMap.enabled = settings.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  // Lights
  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3b5230, 0.75);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff5e4, 1.35);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 160;
  const d = 48;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // =========================================================================
  // PROCEDURAL TEXTURES (ROAD & LICENSE PLATE)
  // =========================================================================
  function createRoadTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');

    // Asphalt base
    ctx.fillStyle = '#2d3138';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle grain
    for (let i = 0; i < 6000; i++) {
      const gx = Math.random() * 512;
      const gy = Math.random() * 512;
      const v = 35 + Math.floor(Math.random() * 28);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(gx, gy, 2, 2);
    }

    // Gravel shoulders on outer edges
    ctx.fillStyle = '#4e524d';
    ctx.fillRect(0, 0, 58, 512);
    ctx.fillRect(454, 0, 58, 512);

    // Crisp white edge lines
    ctx.fillStyle = '#e8ecf0';
    ctx.fillRect(68, 0, 10, 512);
    ctx.fillRect(434, 0, 10, 512);

    // Dashed yellow center line
    ctx.fillStyle = '#eab308';
    ctx.fillRect(251, 30, 10, 190);
    ctx.fillRect(251, 286, 10, 190);

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    return tex;
  }

  function createPlateTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, 0, 32, 64);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('D', 9, 52);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 34px monospace';
    ctx.fillText('M CI 4773', 44, 45);
    const tex = new THREE.CanvasTexture(c);
    return tex;
  }

  const roadTexture = createRoadTexture();
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTexture,
    roughness: 0.88,
    metalness: 0.05
  });

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0.0
  });

  // Shared scenery geometries & materials
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.32, 2.4, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.95 });
  const foliageGeo1 = new THREE.ConeGeometry(1.7, 4.4, 7);
  const foliageGeo2 = new THREE.DodecahedronGeometry(1.6, 0);
  const foliageMatA = new THREE.MeshStandardMaterial({ color: 0x2d5a27, roughness: 0.9 });
  const foliageMatB = new THREE.MeshStandardMaterial({ color: 0x3a6b31, roughness: 0.9 });
  const bushGeo = new THREE.DodecahedronGeometry(0.9, 0);
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x457536, roughness: 0.92 });
  const rockGeo = new THREE.DodecahedronGeometry(0.85, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x73787c, roughness: 0.95 });

  // =========================================================================
  // fmw RE SERIES–INSPIRED SPORTS SEDAN (-Z FORWARD)
  // =========================================================================
  const carGroup = new THREE.Group();
  const carBody = new THREE.Group();
  carGroup.add(carBody);
  scene.add(carGroup);

  const paintMat = new THREE.MeshStandardMaterial({
    color: 0xa60f24, // Deep metallic crimson red
    metalness: 0.68,
    roughness: 0.24
  });
  const blackGlossMat = new THREE.MeshStandardMaterial({
    color: 0x111317,
    metalness: 0.5,
    roughness: 0.18
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x121821,
    metalness: 0.85,
    roughness: 0.12
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdbe2ea,
    metalness: 0.9,
    roughness: 0.15
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xeef6ff,
    emissiveIntensity: 1.4
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0x880814,
    emissive: 0xd90429,
    emissiveIntensity: 0.7
  });

  // Main lower chassis
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.52, 4.65), paintMat);
  lowerBody.position.set(0, 0.56, 0);
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  carBody.add(lowerBody);

  // Sculpted hood with slight forward slope
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.16, 1.55), paintMat);
  hood.position.set(0, 0.84, -1.42);
  hood.rotation.x = 0.06;
  hood.castShadow = true;
  carBody.add(hood);

  // Center power crease on hood
  const crease = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 1.42), paintMat);
  crease.position.set(0, 0.92, -1.4);
  crease.rotation.x = 0.06;
  carBody.add(crease);

  // Cabin greenhouse
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.54, 2.05), glassMat);
  cabin.position.set(0, 1.08, 0.15);
  cabin.castShadow = true;
  carBody.add(cabin);

  // Gloss-black roof cap
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.08, 1.65), blackGlossMat);
  roof.position.set(0, 1.36, 0.18);
  roof.castShadow = true;
  carBody.add(roof);

  // Rear trunk deck
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.22, 0.95), paintMat);
  trunk.position.set(0, 0.86, 1.78);
  trunk.castShadow = true;
  carBody.add(trunk);

  // Subtle lip spoiler
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.05, 0.14), blackGlossMat);
  spoiler.position.set(0, 0.99, 2.24);
  carBody.add(spoiler);

  // Front visor twin-kidney grille
  const visorBar = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.22, 0.08), blackGlossMat);
  visorBar.position.set(0, 0.64, -2.32);
  carBody.add(visorBar);

  [-0.28, 0.28].forEach((gx) => {
    const kidneyTrim = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.20, 0.09), chromeMat);
    kidneyTrim.position.set(gx, 0.64, -2.33);
    carBody.add(kidneyTrim);
    const kidneyInner = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.15, 0.10), blackGlossMat);
    kidneyInner.position.set(gx, 0.64, -2.335);
    carBody.add(kidneyInner);
  });

  // Lower front aero intake & splitter
  const frontIntake = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.18, 0.08), blackGlossMat);
  frontIntake.position.set(0, 0.38, -2.32);
  carBody.add(frontIntake);

  // European front license plate
  const plateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.52, 0.13),
    new THREE.MeshBasicMaterial({ map: createPlateTexture() })
  );
  plateMesh.position.set(0, 0.45, -2.37);
  plateMesh.rotation.y = Math.PI;
  carBody.add(plateMesh);

  // Angular dual-slash LED DRLs
  [-0.68, 0.68].forEach((lx) => {
    const drl1 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.06), drlMat);
    drl1.position.set(lx, 0.65, -2.34);
    drl1.rotation.z = lx < 0 ? 0.22 : -0.22;
    carBody.add(drl1);
  });

  // Wrap-around LED taillights
  [-0.64, 0.64].forEach((tx) => {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.11, 0.08), tailLightMat);
    tl.position.set(tx, 0.72, 2.33);
    carBody.add(tl);
  });

  // Rear diffuser & twin chrome exhausts
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.18, 0.1), blackGlossMat);
  diffuser.position.set(0, 0.34, 2.32);
  carBody.add(diffuser);

  [-0.56, 0.56].forEach((ex) => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.16, 12), chromeMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(ex, 0.34, 2.36);
    carBody.add(pipe);
  });

  // Gloss-black side mirrors
  [-0.98, 0.98].forEach((mx) => {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.16), blackGlossMat);
    mirror.position.set(mx, 0.94, -0.52);
    carBody.add(mirror);
  });

  // Night headlights (SpotLights)
  const headlights = [];
  [-0.68, 0.68].forEach((hx) => {
    const spot = new THREE.SpotLight(0xf0f7ff, 0, 120, Math.PI / 4.2, 0.45, 1.3);
    spot.position.set(hx, 0.68, -2.35);
    const target = new THREE.Object3D();
    target.position.set(hx * 0.6, 0.2, -32);
    carBody.add(spot);
    carBody.add(target);
    spot.target = target;
    headlights.push(spot);
  });

  // Wheels with dark aero rims & visible red brake calipers
  const wheelMeshes = [];
  const frontWheelPivots = [];
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.85 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x2c3038, metalness: 0.8, roughness: 0.25 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.4, roughness: 0.35 });

  const wheelPositions = [
    { x: -0.94, y: 0.34, z: -1.42, front: true },
    { x:  0.94, y: 0.34, z: -1.42, front: true },
    { x: -0.94, y: 0.34, z:  1.42, front: false },
    { x:  0.94, y: 0.34, z:  1.42, front: false }
  ];

  wheelPositions.forEach((wp) => {
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, wp.y, wp.z);
    carGroup.add(pivot);

    // Caliper stays fixed on pivot
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.14), caliperMat);
    caliper.position.set(wp.x < 0 ? 0.04 : -0.04, 0.04, 0.12);
    pivot.add(caliper);

    const spinGroup = new THREE.Group();
    pivot.add(spinGroup);

    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.25, 22), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    spinGroup.add(tire);

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.26, 12), rimMat);
    rim.rotation.z = Math.PI / 2;
    spinGroup.add(rim);

    // Spokes for visible rotation
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.42, 0.06), chromeMat);
    spinGroup.add(spoke);
    const spoke2 = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.06, 0.42), chromeMat);
    spinGroup.add(spoke2);

    wheelMeshes.push(spinGroup);
    if (wp.front) frontWheelPivots.push(pivot);
  });

  // =========================================================================
  // ENDLESS CHUNK SYSTEM
  // =========================================================================
  const chunks = new Map();
  let chunkPropsObstacles = []; // lightweight list for gentle deflection

  function buildChunk(chunkIndex) {
    const group = new THREE.Group();
    const zStart = -chunkIndex * CHUNK_LEN;
    const step = CHUNK_LEN / CHUNK_STEPS;

    // 1. Road mesh
    const roadPositions = [];
    const roadUvs = [];
    const roadIndices = [];
    const halfW = SHOULDER_WIDTH * 0.5;

    for (let i = 0; i <= CHUNK_STEPS; i++) {
      const z = zStart - i * step;
      const rx = getRoadX(z);
      const ry = getRoadY(z) + 0.02;
      const tang = getRoadTangent(z);
      // Right vector perpendicular to tangent in XZ plane
      const lenXZ = Math.hypot(tang.x, tang.z) || 1;
      const rightX = -tang.z / lenXZ;
      const rightZ = tang.x / lenXZ;

      roadPositions.push(
        rx - rightX * halfW, ry, z - rightZ * halfW,
        rx + rightX * halfW, ry, z + rightZ * halfW
      );
      const v = (i * step) / 14;
      roadUvs.push(0, v, 1, v);

      if (i < CHUNK_STEPS) {
        const base = i * 2;
        roadIndices.push(base, base + 1, base + 3);
        roadIndices.push(base, base + 3, base + 2);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
    roadGeo.setIndex(roadIndices);
    roadGeo.computeVertexNormals();

    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    // 2. Terrain mesh (190m wide stitched ribbon)
    const xCols = 24;
    const terrainHalfW = 95;
    const tPos = [];
    const tCol = [];
    const tIdx = [];

    for (let i = 0; i <= CHUNK_STEPS; i++) {
      const z = zStart - i * step;
      const rx = getRoadX(z);
      for (let j = 0; j <= xCols; j++) {
        const u = j / xCols;
        const x = rx + (u - 0.5) * 2 * terrainHalfW;
        const y = getTerrainY(x, z);
        tPos.push(x, y, z);

        // Subtle vertex color variation for grassy countryside
        const dist = Math.abs(x - rx);
        const shade = 0.85 + 0.15 * Math.sin(x * 0.08 + z * 0.06);
        if (dist < SHOULDER_WIDTH * 0.65) {
          tCol.push(0.32 * shade, 0.38 * shade, 0.24 * shade);
        } else {
          tCol.push(0.24 * shade, 0.45 * shade, 0.19 * shade);
        }
      }
    }

    const rowStride = xCols + 1;
    for (let i = 0; i < CHUNK_STEPS; i++) {
      for (let j = 0; j < xCols; j++) {
        const bl = i * rowStride + j;
        const br = bl + 1;
        const fl = (i + 1) * rowStride + j;
        const fr = fl + 1;
        tIdx.push(bl, br, fr);
        tIdx.push(bl, fr, fl);
      }
    }

    const terrainGeo = new THREE.BufferGeometry();
    terrainGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
    terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(tCol, 3));
    terrainGeo.setIndex(tIdx);
    terrainGeo.computeVertexNormals();

    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    group.add(terrainMesh);

    // 3. Scenery props (trees, bushes, rocks outside road shoulder)
    const propObstacles = [];
    const baseCount = Math.round(28 * (settings.sceneryDensity / 100));

    for (let p = 0; p < baseCount; p++) {
      const seed = chunkIndex * 1000 + p * 17;
      const r1 = seededRandom(seed);
      const r2 = seededRandom(seed + 1);
      const r3 = seededRandom(seed + 2);
      const r4 = seededRandom(seed + 3);

      const z = zStart - r1 * CHUNK_LEN;
      const rx = getRoadX(z);
      const side = r2 < 0.5 ? -1 : 1;
      const offset = SHOULDER_WIDTH * 0.5 + 3.5 + Math.pow(r3, 1.35) * 68;
      const x = rx + side * offset;
      const y = getTerrainY(x, z);

      if (r4 < 0.65) {
        // Tree
        const scale = 0.85 + seededRandom(seed + 4) * 0.85;
        const tree = new THREE.Group();
        const trunk = new THREE.Mesh(trunkGeo, trunkMat);
        trunk.position.y = 1.1;
        trunk.castShadow = settings.preset !== 'low';
        tree.add(trunk);

        const crown = new THREE.Mesh(
          r4 < 0.38 ? foliageGeo1 : foliageGeo2,
          r4 < 0.32 ? foliageMatA : foliageMatB
        );
        crown.position.y = r4 < 0.38 ? 3.5 : 2.9;
        crown.castShadow = settings.preset !== 'low';
        tree.add(crown);

        tree.position.set(x, y - 0.15, z);
        tree.scale.setScalar(scale);
        group.add(tree);

        if (offset < 26) {
          propObstacles.push({ x, z, r: 0.75 * scale });
        }
      } else if (r4 < 0.86) {
        // Bush
        const bush = new THREE.Mesh(bushGeo, bushMat);
        const s = 0.7 + seededRandom(seed + 5) * 0.9;
        bush.scale.set(s * 1.2, s * 0.75, s * 1.2);
        bush.position.set(x, y + 0.25 * s, z);
        group.add(bush);
      } else {
        // Rock
        const rock = new THREE.Mesh(rockGeo, rockMat);
        const s = 0.5 + seededRandom(seed + 6) * 0.8;
        rock.scale.set(s * 1.3, s * 0.8, s);
        rock.rotation.set(r1 * 3, r2 * 3, 0);
        rock.position.set(x, y + 0.2 * s, z);
        group.add(rock);
      }
    }

    scene.add(group);
    return { group, roadGeo, terrainGeo, propObstacles };
  }

  function clearAllChunks() {
    chunks.forEach((c) => {
      scene.remove(c.group);
      c.roadGeo.dispose();
      c.terrainGeo.dispose();
    });
    chunks.clear();
    chunkPropsObstacles = [];
  }

  function updateChunks(carZ) {
    const currentIdx = Math.floor(-carZ / CHUNK_LEN);
    const ahead = Math.ceil(settings.drawDistance / CHUNK_LEN) + 1;
    const behind = 2;

    const minIdx = currentIdx - behind;
    const maxIdx = currentIdx + ahead;

    // Remove out-of-range chunks
    for (const [idx, c] of chunks.entries()) {
      if (idx < minIdx || idx > maxIdx) {
        scene.remove(c.group);
        c.roadGeo.dispose();
        c.terrainGeo.dispose();
        chunks.delete(idx);
      }
    }

    // Add missing chunks
    for (let idx = minIdx; idx <= maxIdx; idx++) {
      if (!chunks.has(idx)) {
        chunks.set(idx, buildChunk(idx));
      }
    }

    // Gather nearby obstacles for gentle deflection
    chunkPropsObstacles = [];
    for (let idx = currentIdx - 1; idx <= currentIdx + 1; idx++) {
      const c = chunks.get(idx);
      if (c) chunkPropsObstacles.push(...c.propObstacles);
    }
  }

  // =========================================================================
  // ENVIRONMENT / TIME OF DAY
  // =========================================================================
  function applyEnvironment() {
    let skyColor, fogColor, sunColor, sunInt, hemiSky, hemiGround, hemiInt, hlInt;

    if (settings.timeOfDay === 'sunset') {
      skyColor = 0xd98a5f;
      fogColor = 0xd98a5f;
      sunColor = 0xffa45b;
      sunInt = 1.25;
      hemiSky = 0xffc699;
      hemiGround = 0x3b2d26;
      hemiInt = 0.65;
      hlInt = 1.2;
    } else if (settings.timeOfDay === 'night') {
      skyColor = 0x0b101d;
      fogColor = 0x0b101d;
      sunColor = 0x6b86b8;
      sunInt = 0.28;
      hemiSky = 0x1e293b;
      hemiGround = 0x0f172a;
      hemiInt = 0.35;
      hlInt = 4.2;
    } else {
      skyColor = 0x9ec5e8;
      fogColor = 0xaecde8;
      sunColor = 0xfff6e5;
      sunInt = 1.35;
      hemiSky = 0xdbeafe;
      hemiGround = 0x3b5230;
      hemiInt = 0.78;
      hlInt = 0;
    }

    scene.background = new THREE.Color(skyColor);
    scene.fog = new THREE.Fog(fogColor, settings.drawDistance * 0.32, settings.drawDistance);
    sunLight.color.setHex(sunColor);
    sunLight.intensity = sunInt;
    hemiLight.color.setHex(hemiSky);
    hemiLight.groundColor.setHex(hemiGround);
    hemiLight.intensity = hemiInt;

    headlights.forEach((h) => (h.intensity = hlInt));
    camera.far = settings.drawDistance + 250;
    camera.updateProjectionMatrix();
  }

  // =========================================================================
  // WEB AUDIO API SOUND ENGINE
  // =========================================================================
  let audioCtx = null;
  let audioReady = false;
  let osc1, osc2, oscSub, engineGain, engineFilter;
  let windGain, windFilter, gravelGain, chirpGain;

  function initAudio() {
    if (audioReady) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;

    audioCtx = new AudioContext();

    // Inline-6 synthesized engine
    osc1 = audioCtx.createOscillator();
    osc2 = audioCtx.createOscillator();
    oscSub = audioCtx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    oscSub.type = 'sine';

    engineFilter = audioCtx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 320;
    engineFilter.Q.value = 2.2;

    engineGain = audioCtx.createGain();
    engineGain.gain.value = 0.0;

    osc1.connect(engineFilter);
    osc2.connect(engineFilter);
    oscSub.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(audioCtx.destination);

    osc1.start();
    osc2.start();
    oscSub.start();

    // Shared white noise buffer for wind, gravel, and tire chirp
    const bufSize = audioCtx.sampleRate * 2;
    const noiseBuf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

    // Wind & tire hum
    const windSrc = audioCtx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    windFilter = audioCtx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 350;
    windFilter.Q.value = 0.7;
    windGain = audioCtx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(audioCtx.destination);
    windSrc.start();

    // Off-road gravel rumble
    const gravelSrc = audioCtx.createBufferSource();
    gravelSrc.buffer = noiseBuf;
    gravelSrc.loop = true;
    const gravelFilter = audioCtx.createBiquadFilter();
    gravelFilter.type = 'lowpass';
    gravelFilter.frequency.value = 180;
    gravelGain = audioCtx.createGain();
    gravelGain.gain.value = 0;
    gravelSrc.connect(gravelFilter);
    gravelFilter.connect(gravelGain);
    gravelGain.connect(audioCtx.destination);
    gravelSrc.start();

    // Subtle tire chirp
    const chirpSrc = audioCtx.createBufferSource();
    chirpSrc.buffer = noiseBuf;
    chirpSrc.loop = true;
    const chirpFilter = audioCtx.createBiquadFilter();
    chirpFilter.type = 'bandpass';
    chirpFilter.frequency.value = 1450;
    chirpFilter.Q.value = 6.0;
    chirpGain = audioCtx.createGain();
    chirpGain.gain.value = 0;
    chirpSrc.connect(chirpFilter);
    chirpFilter.connect(chirpGain);
    chirpGain.connect(audioCtx.destination);
    chirpSrc.start();

    audioReady = true;
  }

  function updateAudio(speedMs, rpmNorm, throttle, offRoad, slipIntensity) {
    if (!audioReady || !audioCtx) return;
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const now = audioCtx.currentTime;
    if (settings.muted) {
      engineGain.gain.setTargetAtTime(0, now, 0.05);
      windGain.gain.setTargetAtTime(0, now, 0.05);
      gravelGain.gain.setTargetAtTime(0, now, 0.05);
      chirpGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    const baseFreq = 44 + rpmNorm * 168;
    osc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
    osc2.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.04); // inline-6 fifth harmonic
    oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);

    engineFilter.frequency.setTargetAtTime(240 + rpmNorm * 1100 + throttle * 450, now, 0.06);
    const engLevel = (0.045 + rpmNorm * 0.075 + throttle * 0.045) * settings.engineVol;
    engineGain.gain.setTargetAtTime(engLevel, now, 0.05);

    const speedRatio = Math.min(1, Math.abs(speedMs) / MAX_SPEED_MS);
    windFilter.frequency.setTargetAtTime(220 + speedRatio * 1400, now, 0.08);
    windGain.gain.setTargetAtTime(Math.pow(speedRatio, 1.5) * 0.16 * settings.ambientVol, now, 0.08);

    const gravelLevel = offRoad ? Math.min(1, Math.abs(speedMs) / 22) * 0.18 * settings.ambientVol : 0;
    gravelGain.gain.setTargetAtTime(gravelLevel, now, 0.06);

    const chirpLevel = Math.min(1, slipIntensity) * 0.06 * settings.ambientVol;
    chirpGain.gain.setTargetAtTime(chirpLevel, now, 0.04);
  }

  // =========================================================================
  // CAR PHYSICS STATE
  // =========================================================================
  const car = {
    x: getRoadX(0),
    y: getRoadY(0),
    z: 0,
    heading: 0,
    speed: 0, // m/s
    steerAngle: 0,
    pitch: 0,
    roll: 0,
    gear: 0, // -1 = R, 0 = N, 1..8
    rpm: 0.12,
    distance: 0
  };

  function resetCarToRoad() {
    car.x = getRoadX(car.z);
    car.y = getRoadY(car.z);
    const tang = getRoadTangent(car.z);
    car.heading = Math.atan2(-tang.x, -tang.z);
    car.speed = 0;
    car.steerAngle = 0;
    car.pitch = 0;
    car.roll = 0;
  }

  resetCarToRoad();

  // =========================================================================
  // INPUT HANDLING
  // =========================================================================
  const pressedKeys = new Set();
  let listeningBind = null;

  function isActionPressed(action) {
    const pair = settings.keys[action];
    return (pair[0] && pressedKeys.has(pair[0])) || (pair[1] && pressedKeys.has(pair[1]));
  }

  window.addEventListener('keydown', (e) => {
    initAudio();

    if (listeningBind) {
      e.preventDefault();
      if (e.code !== 'Escape') {
        settings.keys[listeningBind.action][listeningBind.slot] = e.code;
      }
      listeningBind = null;
      renderKeybinds();
      return;
    }

    if (e.code === 'Escape' && !settingsOverlay.classList.contains('hidden')) {
      closeSettings();
      return;
    }

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }

    if (!pressedKeys.has(e.code)) {
      pressedKeys.add(e.code);
      if (settingsOverlay.classList.contains('hidden')) {
        if (settings.keys.camera.includes(e.code)) cycleCamera();
        if (settings.keys.reset.includes(e.code)) resetCarToRoad();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    pressedKeys.delete(e.code);
  });

  window.addEventListener('blur', () => pressedKeys.clear());
  window.addEventListener('pointerdown', initAudio, { once: true });

  // =========================================================================
  // CAMERA MODES
  // =========================================================================
  const CAM_MODES = [
    { name: 'Chase Cam', dist: 7.4, height: 2.65, lookAhead: 10 },
    { name: 'Close Chase', dist: 5.2, height: 1.95, lookAhead: 12 },
    { name: 'Hood Cam', dist: -0.35, height: 1.24, lookAhead: 24 }
  ];
  let camModeIdx = 0;
  const camCurrentPos = new THREE.Vector3(car.x, car.y + 3, car.z + 8);
  const camCurrentLook = new THREE.Vector3(car.x, car.y + 1, car.z - 10);

  function cycleCamera() {
    camModeIdx = (camModeIdx + 1) % CAM_MODES.length;
    document.getElementById('cam-mode-label').textContent = CAM_MODES[camModeIdx].name;
  }

  // =========================================================================
  // HUD & SETTINGS UI WIRING
  // =========================================================================
  const speedValueEl = document.getElementById('speed-value');
  const gearValueEl = document.getElementById('gear-value');
  const speedArcEl = document.getElementById('speed-arc');
  const rpmArcEl = document.getElementById('rpm-arc');
  const distanceEl = document.getElementById('distance-display');
  const settingsOverlay = document.getElementById('settings-overlay');

  function openSettings() {
    settingsOverlay.classList.remove('hidden');
    pressedKeys.clear();
  }

  function closeSettings() {
    listeningBind = null;
    settingsOverlay.classList.add('hidden');
  }

  document.getElementById('btn-settings').addEventListener('click', openSettings);
  document.getElementById('btn-close-settings').addEventListener('click', closeSettings);
  document.getElementById('btn-camera').addEventListener('click', cycleCamera);
  document.getElementById('btn-reset').addEventListener('click', resetCarToRoad);

  settingsOverlay.addEventListener('click', (e) => {
    if (e.target === settingsOverlay) closeSettings();
  });

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
    });
  });

  // Mute sync
  const optMute = document.getElementById('opt-mute');
  const iconVolOn = document.getElementById('icon-vol-on');
  const iconVolOff = document.getElementById('icon-vol-off');

  function syncMuteUI() {
    optMute.checked = settings.muted;
    iconVolOn.classList.toggle('hidden', settings.muted);
    iconVolOff.classList.toggle('hidden', !settings.muted);
  }

  document.getElementById('btn-mute').addEventListener('click', () => {
    initAudio();
    settings.muted = !settings.muted;
    syncMuteUI();
  });

  optMute.addEventListener('change', () => {
    settings.muted = optMute.checked;
    syncMuteUI();
  });

  // Graphics controls
  const optPreset = document.getElementById('opt-preset');
  const optTime = document.getElementById('opt-time');
  const optShadows = document.getElementById('opt-shadows');
  const optRes = document.getElementById('opt-res');
  const optDraw = document.getElementById('opt-draw');
  const optScenery = document.getElementById('opt-scenery');

  optPreset.addEventListener('change', () => {
    settings.preset = optPreset.value;
    if (settings.preset === 'low') {
      settings.shadows = false;
      settings.renderScale = 0.7;
      settings.drawDistance = 400;
      settings.sceneryDensity = 50;
    } else if (settings.preset === 'medium') {
      settings.shadows = true;
      settings.renderScale = 0.9;
      settings.drawDistance = 550;
      settings.sceneryDensity = 75;
    } else {
      settings.shadows = true;
      settings.renderScale = 1.0;
      settings.drawDistance = 650;
      settings.sceneryDensity = 100;
    }
    optShadows.checked = settings.shadows;
    optRes.value = settings.renderScale;
    optDraw.value = settings.drawDistance;
    optScenery.value = settings.sceneryDensity;
    document.getElementById('val-res').textContent = settings.renderScale.toFixed(1) + 'x';
    document.getElementById('val-draw').textContent = settings.drawDistance + 'm';
    document.getElementById('val-scenery').textContent = settings.sceneryDensity + '%';

    renderer.shadowMap.enabled = settings.shadows;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * settings.renderScale);
    applyEnvironment();
    clearAllChunks();
    updateChunks(car.z);
  });

  optTime.addEventListener('change', () => {
    settings.timeOfDay = optTime.value;
    applyEnvironment();
  });

  optShadows.addEventListener('change', () => {
    settings.shadows = optShadows.checked;
    renderer.shadowMap.enabled = settings.shadows;
    sunLight.castShadow = settings.shadows;
  });

  optRes.addEventListener('input', () => {
    settings.renderScale = parseFloat(optRes.value);
    document.getElementById('val-res').textContent = settings.renderScale.toFixed(1) + 'x';
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * settings.renderScale);
  });

  optDraw.addEventListener('input', () => {
    settings.drawDistance = parseInt(optDraw.value, 10);
    document.getElementById('val-draw').textContent = settings.drawDistance + 'm';
    applyEnvironment();
    updateChunks(car.z);
  });

  optScenery.addEventListener('change', () => {
    settings.sceneryDensity = parseInt(optScenery.value, 10);
    document.getElementById('val-scenery').textContent = settings.sceneryDensity + '%';
    clearAllChunks();
    updateChunks(car.z);
  });

  optScenery.addEventListener('input', () => {
    document.getElementById('val-scenery').textContent = optScenery.value + '%';
  });

  // Audio sliders
  const optEngVol = document.getElementById('opt-engine-vol');
  const optAmbVol = document.getElementById('opt-ambient-vol');

  optEngVol.addEventListener('input', () => {
    settings.engineVol = parseInt(optEngVol.value, 10) / 100;
    document.getElementById('val-engine-vol').textContent = optEngVol.value + '%';
  });

  optAmbVol.addEventListener('input', () => {
    settings.ambientVol = parseInt(optAmbVol.value, 10) / 100;
    document.getElementById('val-ambient-vol').textContent = optAmbVol.value + '%';
  });

  // Keybind list rendering
  function formatKeyCode(code) {
    if (!code) return '—';
    return code
      .replace(/^Key/, '')
      .replace(/^Digit/, '')
      .replace('ArrowUp', '↑')
      .replace('ArrowDown', '↓')
      .replace('ArrowLeft', '←')
      .replace('ArrowRight', '→');
  }

  function renderKeybinds() {
    const list = document.getElementById('keybind-list');
    list.innerHTML = '';
    Object.keys(ACTION_LABELS).forEach((action) => {
      const row = document.createElement('div');
      row.className = 'keybind-row';

      const label = document.createElement('span');
      label.textContent = ACTION_LABELS[action];
      row.appendChild(label);

      [0, 1].forEach((slot) => {
        const btn = document.createElement('button');
        btn.className = 'key-btn';
        const isListening =
          listeningBind && listeningBind.action === action && listeningBind.slot === slot;
        if (isListening) {
          btn.classList.add('listening');
          btn.textContent = 'Press key...';
        } else {
          btn.textContent = formatKeyCode(settings.keys[action][slot]);
        }
        btn.addEventListener('click', () => {
          listeningBind = { action, slot };
          renderKeybinds();
        });
        row.appendChild(btn);
      });

      list.appendChild(row);
    });
  }

  document.getElementById('btn-reset-keys').addEventListener('click', () => {
    settings.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS));
    listeningBind = null;
    renderKeybinds();
  });

  renderKeybinds();
  applyEnvironment();
  updateChunks(car.z);

  // =========================================================================
  // MAIN SIMULATION & RENDER LOOP
  // =========================================================================
  const clock = new THREE.Clock();

  function stepPhysics(dt) {
    const accel = isActionPressed('accelerate') ? 1 : 0;
    const brake = isActionPressed('brake') ? 1 : 0;
    const steerLeft = isActionPressed('left') ? 1 : 0;
    const steerRight = isActionPressed('right') ? 1 : 0;
    const handbrake = isActionPressed('handbrake') ? 1 : 0;

    const roadX = getRoadX(car.z);
    const distFromCenter = Math.abs(car.x - roadX);
    const offRoad = distFromCenter > ROAD_WIDTH * 0.5 + 1.0;

    // Progressive 300 km/h torque & aero drag (~5.2-5.5s 0-100 km/h)
    const speedRatio = Math.max(0, car.speed / MAX_SPEED_MS);
    const engineForce = 6.9 * (1 - 0.42 * Math.pow(speedRatio, 1.35));
    const aeroDrag = 0.0002 * car.speed * Math.abs(car.speed);
    const rollingDrag = (offRoad ? 0.55 : 0.025) * car.speed;


    let targetPitch = 0;

    if (accel) {
      if (car.speed < 0) {
        car.speed += 18 * dt;
      } else {
        car.speed += engineForce * dt;
        targetPitch = 0.028 * (1 - speedRatio * 0.6);
      }
    }

    if (brake) {
      if (car.speed > 0.6) {
        car.speed -= 24 * dt;
        targetPitch = -0.042;
      } else {
        car.speed -= 5.5 * dt;
      }
    }

    if (handbrake) {
      const sign = Math.sign(car.speed);
      car.speed -= sign * Math.min(Math.abs(car.speed), 22 * dt);
      targetPitch = -0.03;
    }

    // Apply drag
    car.speed -= (aeroDrag + rollingDrag) * dt;
    if (!accel && !brake && Math.abs(car.speed) < 0.08) car.speed = 0;

    // Clamp top speed (300 km/h) and reverse
    const maxAllowed = offRoad ? MAX_SPEED_MS * 0.55 : MAX_SPEED_MS;
    car.speed = Math.max(-REVERSE_MAX_MS, Math.min(maxAllowed, car.speed));

    // Reactive brake lights
    tailLightMat.emissiveIntensity = (brake && car.speed > 0.2) || handbrake ? 2.6 : 0.7;

    // Speed-sensitive steering for 300 km/h stability
    const steerInput = steerLeft - steerRight;
    const maxSteer = 0.48 / (1 + Math.abs(car.speed) * 0.045);
    const targetSteer = steerInput * maxSteer;
    car.steerAngle += (targetSteer - car.steerAngle) * Math.min(1, dt * 10);

    // Turn rate
    const speedFactor = Math.min(1, Math.abs(car.speed) / 4.5);
    const reverseSign = car.speed >= 0 ? 1 : -1;
    const hbBoost = handbrake ? 1.45 : 1.0;
    const turnRate = car.steerAngle * 2.5 * speedFactor * reverseSign * hbBoost;
    car.heading += turnRate * dt;

    // Advance position (-Z is forward at heading 0)
    const fx = -Math.sin(car.heading);
    const fz = -Math.cos(car.heading);
    car.x += fx * car.speed * dt;
    car.z += fz * car.speed * dt;

    // Gentle tree deflection (no crash physics)
    for (let i = 0; i < chunkPropsObstacles.length; i++) {
      const obs = chunkPropsObstacles[i];
      const dx = car.x - obs.x;
      const dz = car.z - obs.z;
      const minDist = obs.r + 1.15;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        const push = minDist - d;
        car.x += (dx / d) * push;
        car.z += (dz / d) * push;
        car.speed *= 0.88;
      }
    }

    // Keep car within soft countryside boundary
    const maxLateral = 72;
    if (car.x - roadX > maxLateral) car.x = roadX + maxLateral;
    if (car.x - roadX < -maxLateral) car.x = roadX - maxLateral;

    // Track surface elevation & slope pitch
    const groundY = offRoad ? getTerrainY(car.x, car.z) : getRoadY(car.z);
    const aheadY = offRoad
      ? getTerrainY(car.x + fx * 1.6, car.z + fz * 1.6)
      : getRoadY(car.z + fz * 1.6);
    const slopePitch = Math.atan2(aheadY - groundY, 1.6);

    car.y += (groundY - car.y) * Math.min(1, dt * 18);
    car.pitch += (slopePitch + targetPitch - car.pitch) * Math.min(1, dt * 10);

    // Body roll in corners
    const lateralG = Math.abs(car.speed) * turnRate;
    const targetRoll = THREE.MathUtils.clamp(-lateralG * 0.045, -0.08, 0.08);
    car.roll += (targetRoll - car.roll) * Math.min(1, dt * 8);

    // Distance & 8-speed automatic gear/RPM calculation
    car.distance += Math.abs(car.speed) * dt;
    const kmh = Math.abs(car.speed) * 3.6;

    if (car.speed < -0.2) {
      car.gear = -1;
      car.rpm = 0.2 + Math.min(0.75, kmh / 45);
    } else if (kmh < 1.0 && !accel) {
      car.gear = 0;
      car.rpm = 0.12;
    } else {
      let g = 1;
      for (let i = 1; i <= 8; i++) {
        if (kmh > GEAR_MAX_KMH[i] && i < 8) g = i + 1;
      }
      car.gear = g;
      const gMin = g === 1 ? 0 : GEAR_MAX_KMH[g - 1] * 0.72;
      const gMax = GEAR_MAX_KMH[g];
      const rawRpm = (kmh - gMin) / Math.max(1, gMax - gMin);
      const targetRpm = THREE.MathUtils.clamp(0.18 + rawRpm * 0.78, 0.15, 0.98);
      car.rpm += (targetRpm - car.rpm) * Math.min(1, dt * 12);
    }

    // Update car 3D transform
    carGroup.position.set(car.x, car.y, car.z);
    carGroup.rotation.set(0, car.heading, 0);
    carBody.rotation.set(car.pitch, 0, car.roll);

    // Rotate & steer wheels
    const wheelSpin = (car.speed * dt) / 0.34;
    wheelMeshes.forEach((w) => (w.rotation.x -= wheelSpin));
    frontWheelPivots.forEach((p) => (p.rotation.y = car.steerAngle * 1.4));

    // Update audio
    const slip = (handbrake && kmh > 25 ? 0.8 : 0) + Math.max(0, Math.abs(lateralG) - 9) * 0.12;
    updateAudio(car.speed, car.rpm, accel, offRoad, slip);
  }

  function updateCamera(dt) {
    const mode = CAM_MODES[camModeIdx];
    const fx = -Math.sin(car.heading);
    const fz = -Math.cos(car.heading);

    if (camModeIdx === 2) {
      // Hood cam locked tightly to car
      camera.position.set(
        car.x + fx * -mode.dist,
        car.y + mode.height,
        car.z + fz * -mode.dist
      );
      camera.lookAt(
        car.x + fx * mode.lookAhead,
        car.y + 1.0 + Math.sin(car.pitch) * mode.lookAhead,
        car.z + fz * mode.lookAhead
      );
    } else {
      const speedPull = (Math.abs(car.speed) / MAX_SPEED_MS) * 1.35;
      const desiredPos = new THREE.Vector3(
        car.x - fx * (mode.dist + speedPull),
        car.y + mode.height,
        car.z - fz * (mode.dist + speedPull)
      );
      const desiredLook = new THREE.Vector3(
        car.x + fx * mode.lookAhead,
        car.y + 1.15,
        car.z + fz * mode.lookAhead
      );

      camCurrentPos.lerp(desiredPos, Math.min(1, dt * 7.5));
      camCurrentLook.lerp(desiredLook, Math.min(1, dt * 10));

      camera.position.copy(camCurrentPos);
      camera.lookAt(camCurrentLook);
    }

    // Dynamic FOV sensation at high speeds
    const targetFov = 58 + (Math.abs(car.speed) / MAX_SPEED_MS) * 18;
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();

    // Keep directional sun shadow frustum centered on car
    sunLight.position.set(car.x + 35, car.y + 55, car.z + 25);
    sunLight.target.position.set(car.x, car.y, car.z - 15);
    sunLight.target.updateMatrixWorld();
  }

  function updateHUD() {
    const kmh = Math.round(Math.abs(car.speed) * 3.6);
    speedValueEl.textContent = kmh;
    gearValueEl.textContent = car.gear === -1 ? 'R' : car.gear === 0 ? 'N' : car.gear;
    distanceEl.textContent = (car.distance / 1000).toFixed(1) + ' km';

    // Arc lengths for 240 deg sweep
    const speedFill = (Math.min(kmh, MAX_SPEED_KMH) / MAX_SPEED_KMH) * 343.5;
    speedArcEl.setAttribute('stroke-dasharray', `${speedFill.toFixed(1)} 515.2`);

    const rpmFill = car.rpm * 284.8;
    rpmArcEl.setAttribute('stroke-dasharray', `${rpmFill.toFixed(1)} 427.3`);
  }

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());

    if (settingsOverlay.classList.contains('hidden')) {
      stepPhysics(dt);
      updateChunks(car.z);
    }
    updateCamera(dt);
    updateHUD();

    renderer.render(scene, camera);
  }

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  animate();
})();
