import { DEFAULT_PRODUCTS } from "./store-data.js";
import {
  createCheckoutOrder,
  fetchProducts,
  fetchPublicSettings,
  formatMoney,
  getProductUnitPrice,
  launchPaystackCheckout,
  verifyPaystackOrder
} from "./store-api.js";

const CREST_IMAGE_PATH = "assets/koutor-crest.jpg";

let GARMENTS = structuredClone(DEFAULT_PRODUCTS);

const HERO_THEMES = {
  obsidian: {
    keyColor: 0xf5e8c8,
    rimColor: 0xd4a853,
    accentColor: 0x3b4d7a,
    ringColor: 0xd4a853
  },
  bronze: {
    keyColor: 0xffd28e,
    rimColor: 0xe68a3e,
    accentColor: 0x99421f,
    ringColor: 0xe2a856
  },
  indigo: {
    keyColor: 0xdbe8ff,
    rimColor: 0x5c8aff,
    accentColor: 0x203b8c,
    ringColor: 0x89a9ff
  }
};

const state = {
  selectedGarmentIdx: 0,
  selectedSwatchIdx: 0,
  selectedSize: "M",
  currency: "NGN",
  paystackPublicKey: "",
  bag: []
};

async function loadThree() {
  try {
    return await import("three");
  } catch {
    return await import("https://unpkg.com/three@0.170.0/build/three.module.js");
  }
}

/**
 * Flood-fills outer white background pixels from the image edges to transparency
 * while preserving white markings inside the eagle, crown, flowers, and ribbon.
 */
function loadCutoutCrestImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const size = 768;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");

      const scale = Math.min(size / img.width, size / img.height);
      const drawW = Math.round(img.width * scale);
      const drawH = Math.round(img.height * scale);
      const offX = Math.floor((size - drawW) / 2);
      const offY = Math.floor((size - drawH) / 2);

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, offX, offY, drawW, drawH);

      const imageData = ctx.getImageData(0, 0, size, size);
      const data = imageData.data;
      const visited = new Uint8Array(size * size);
      const queue = new Int32Array(size * size);
      let head = 0;
      let tail = 0;

      const isBrightBg = (pixelIdx) => {
        const i = pixelIdx * 4;
        return data[i] > 228 && data[i + 1] > 228 && data[i + 2] > 228;
      };

      const pushIfBg = (x, y) => {
        if (x < 0 || x >= size || y < 0 || y >= size) return;
        const p = y * size + x;
        if (visited[p] || !isBrightBg(p)) return;
        visited[p] = 1;
        queue[tail++] = p;
      };

      for (let x = 0; x < size; x++) {
        pushIfBg(x, 0);
        pushIfBg(x, size - 1);
      }
      for (let y = 0; y < size; y++) {
        pushIfBg(0, y);
        pushIfBg(size - 1, y);
      }

      while (head < tail) {
        const p = queue[head++];
        const x = p % size;
        const y = (p - x) / size;
        data[p * 4 + 3] = 0;

        pushIfBg(x + 1, y);
        pushIfBg(x - 1, y);
        pushIfBg(x, y + 1);
        pushIfBg(x, y - 1);
      }

      // Soften edge fringe slightly
      for (let y = 1; y < size - 1; y++) {
        for (let x = 1; x < size - 1; x++) {
          const p = y * size + x;
          if (visited[p]) continue;
          const neighborsBg =
            visited[p - 1] + visited[p + 1] + visited[p - size] + visited[p + size];
          if (neighborsBg > 0) {
            const idx = p * 4;
            const lum = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
            if (lum > 185) {
              data[idx + 3] = Math.max(40, Math.round(255 * (1 - (lum - 185) / 80)));
            }
          }
        }
      }

      ctx.putImageData(imageData, 0, 0);
      resolve(canvas);
    };
    img.onerror = reject;
    img.src = src;
  });
}

/**
 * Generates Nigerian cultural textile textures procedurally for 3D garments.
 */
function createTextileTexture(THREE, swatch, crestCanvas) {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = swatch.primary;
  ctx.fillRect(0, 0, size, size);

  // Subtle woven fabric noise
  ctx.globalAlpha = 0.08;
  for (let y = 0; y < size; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? "#ffffff" : "#000000";
    ctx.fillRect(0, y, size, 1);
  }
  ctx.globalAlpha = 1;

  ctx.strokeStyle = swatch.secondary;
  ctx.fillStyle = swatch.secondary;

  if (swatch.pattern === "uli") {
    ctx.globalAlpha = 0.16;
    ctx.lineWidth = 3;
    for (let x = 0; x < size; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 32, size);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.28;
    for (let y = 32; y < size; y += 64) {
      for (let x = 32; x < size; x += 64) {
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (swatch.pattern === "adire") {
    ctx.globalAlpha = 0.24;
    for (let y = 20; y < size; y += 40) {
      for (let x = 20; x < size; x += 40) {
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + 20, y + 20, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (swatch.pattern === "benin") {
    ctx.globalAlpha = 0.2;
    ctx.lineWidth = 4;
    for (let y = 24; y < size; y += 56) {
      ctx.beginPath();
      for (let x = 0; x <= size; x += 28) {
        const peak = (x / 28) % 2 === 0 ? -12 : 12;
        if (x === 0) ctx.moveTo(x, y + peak);
        else ctx.lineTo(x, y + peak);
      }
      ctx.stroke();
    }
  } else if (swatch.pattern === "asooke") {
    ctx.globalAlpha = 0.34;
    for (let x = 40; x < size; x += 96) {
      ctx.fillRect(x, 0, 10, size);
      ctx.fillRect(x + 16, 0, 3, size);
    }
  } else if (swatch.pattern === "hausa") {
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 2.5;
    for (let y = 0; y < size; y += 48) {
      for (let x = 0; x < size; x += 48) {
        ctx.strokeRect(x + 8, y + 8, 32, 32);
      }
    }
  }

  ctx.globalAlpha = 1;

  // Stamp KOUTOR Eagle Crest cleanly onto the center front area of the texture
  if (crestCanvas) {
    const crestSize = 185;
    const cx = (size - crestSize) / 2;
    const cy = 115;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 12;
    ctx.drawImage(crestCanvas, cx, cy, crestSize, crestSize);
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function setupDragOrbit(canvas, targetState, options = {}) {
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener("pointermove", (e) => {
    const rect = canvas.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    targetState.hoverX = nx;
    targetState.hoverY = ny;

    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    targetState.velY += dx * 0.0085;
    targetState.velX += dy * 0.0055;
  });

  const endDrag = (e) => {
    dragging = false;
    if (e.pointerId !== undefined && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
  };

  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  if (options.enableZoom) {
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        targetState.zoom = Math.min(
          options.maxZoom ?? 5.6,
          Math.max(options.minZoom ?? 2.8, targetState.zoom + e.deltaY * 0.0025)
        );
      },
      { passive: false }
    );
  }
}

async function initHeroScene(THREE, crestCanvas) {
  const canvas = document.getElementById("hero-canvas");
  if (!canvas) return null;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance"
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(0, 0, 6.2);

  const ambient = new THREE.AmbientLight(0xffffff, 1.35);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(HERO_THEMES.obsidian.keyColor, 2.2);
  keyLight.position.set(3, 4, 5);
  scene.add(keyLight);

  const rimLight = new THREE.PointLight(HERO_THEMES.obsidian.rimColor, 6, 16);
  rimLight.position.set(-3, 1.5, 2.5);
  scene.add(rimLight);

  const accentLight = new THREE.PointLight(HERO_THEMES.obsidian.accentColor, 4, 16);
  accentLight.position.set(3, -2, -2);
  scene.add(accentLight);

  // Main sculptural crest rig
  const rig = new THREE.Group();
  scene.add(rig);

  const crestTexture = new THREE.CanvasTexture(crestCanvas);
  crestTexture.colorSpace = THREE.SRGBColorSpace;
  crestTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // Medallion backing disc (dark obsidian with subtle bronze rim)
  const discGeo = new THREE.CylinderGeometry(1.72, 1.72, 0.1, 64);
  const discMat = new THREE.MeshStandardMaterial({
    color: 0x0d0d12,
    roughness: 0.36,
    metalness: 0.72
  });
  const backingDisc = new THREE.Mesh(discGeo, discMat);
  backingDisc.rotation.x = Math.PI / 2;
  backingDisc.position.z = -0.09;
  rig.add(backingDisc);

  // Inner luminous medallion plate so the dark eagle reads sharply against obsidian
  const plateGeo = new THREE.CircleGeometry(1.62, 64);
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0xf4efe4,
    roughness: 0.55,
    metalness: 0.08
  });
  const frontPlate = new THREE.Mesh(plateGeo, plateMat);
  frontPlate.position.z = -0.032;
  rig.add(frontPlate);

  const backPlate = new THREE.Mesh(plateGeo, plateMat);
  backPlate.position.z = -0.148;
  backPlate.rotation.y = Math.PI;
  rig.add(backPlate);

  // Front & back floating KOUTOR Eagle Crest layers
  const crestGeo = new THREE.PlaneGeometry(2.85, 2.85);
  const crestMat = new THREE.MeshStandardMaterial({
    map: crestTexture,
    transparent: true,
    alphaTest: 0.08,
    roughness: 0.35,
    metalness: 0.15
  });

  const frontCrest = new THREE.Mesh(crestGeo, crestMat);
  frontCrest.position.z = 0.08;
  rig.add(frontCrest);

  const backCrest = new THREE.Mesh(crestGeo, crestMat);
  backCrest.position.z = -0.26;
  backCrest.rotation.y = Math.PI;
  rig.add(backCrest);

  // Sacred Benin-Bronze / Adire Orbital Rings
  const ringMat = new THREE.MeshStandardMaterial({
    color: HERO_THEMES.obsidian.ringColor,
    roughness: 0.25,
    metalness: 0.88
  });

  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.86, 0.045, 20, 96), ringMat);
  rig.add(outerRing);

  const haloRingA = new THREE.Mesh(new THREE.TorusGeometry(2.22, 0.018, 16, 96), ringMat);
  haloRingA.rotation.x = Math.PI * 0.38;
  haloRingA.rotation.y = Math.PI * 0.15;
  rig.add(haloRingA);

  const haloRingB = new THREE.Mesh(new THREE.TorusGeometry(2.44, 0.014, 16, 96), ringMat);
  haloRingB.rotation.x = -Math.PI * 0.32;
  haloRingB.rotation.y = -Math.PI * 0.22;
  rig.add(haloRingB);

  // Orbiting Nigerian geometric monolith beads
  const beadGeo = new THREE.OctahedronGeometry(0.085, 0);
  const beads = [];
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const bead = new THREE.Mesh(beadGeo, ringMat);
    bead.position.set(Math.cos(angle) * 2.08, Math.sin(angle) * 2.08, 0.04);
    rig.add(bead);
    beads.push(bead);
  }

  // Drifting golden dust particles
  const particleCount = 150;
  const positions = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 10;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 7;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 5 - 1;
  }
  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const particleMat = new THREE.PointsMaterial({
    color: 0xe6be6a,
    size: 0.036,
    transparent: true,
    opacity: 0.65
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  scene.add(particles);

  const orbit = {
    rotX: 0.06,
    rotY: -0.22,
    velX: 0,
    velY: 0,
    hoverX: 0,
    hoverY: 0
  };
  setupDragOrbit(canvas, orbit);

  const resize = () => {
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    if (width >= 1020) {
      rig.position.set(1.55, 0.06, 0);
      rig.scale.setScalar(0.95);
    } else {
      rig.position.set(0, 1.15, -0.5);
      rig.scale.setScalar(0.68);
    }
  };
  resize();
  window.addEventListener("resize", resize);

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const t = clock.getElapsedTime();

    orbit.rotY += orbit.velY + 0.0028;
    orbit.rotX += orbit.velX;
    orbit.velX *= 0.92;
    orbit.velY *= 0.92;
    orbit.rotX = Math.max(-0.55, Math.min(0.55, orbit.rotX * 0.97));

    rig.rotation.y = orbit.rotY + orbit.hoverX * 0.16;
    rig.rotation.x = orbit.rotX - orbit.hoverY * 0.12;
    rig.position.y += Math.sin(t * 1.4) * 0.0012;

    haloRingA.rotation.z = t * 0.3;
    haloRingB.rotation.z = -t * 0.22;
    beads.forEach((b, idx) => {
      b.rotation.y = t * 1.4 + idx;
      b.rotation.x = t * 0.9 + idx;
    });
    particles.rotation.y = t * 0.03;

    renderer.render(scene, camera);
  }
  animate();

  return {
    setTheme(themeKey) {
      const theme = HERO_THEMES[themeKey] || HERO_THEMES.obsidian;
      keyLight.color.setHex(theme.keyColor);
      rimLight.color.setHex(theme.rimColor);
      accentLight.color.setHex(theme.accentColor);
      ringMat.color.setHex(theme.ringColor);
      particleMat.color.setHex(theme.ringColor);
    },
    pulseSpin() {
      orbit.velY += 0.24;
    }
  };
}

/**
 * Builds a recognizable stylized 3D streetwear silhouette mesh group.
 */
function buildGarmentMesh(THREE, type, fabricMat, accentMat) {
  const group = new THREE.Group();

  if (type === "tee") {
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.42, 1.65, 0.44), fabricMat);
    group.add(torso);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 16, 48), accentMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.84, 0.02);
    group.add(collar);

    const sleeveGeo = new THREE.CylinderGeometry(0.25, 0.27, 0.72, 24);
    const leftSleeve = new THREE.Mesh(sleeveGeo, fabricMat);
    leftSleeve.position.set(-0.92, 0.46, 0);
    leftSleeve.rotation.z = Math.PI * 0.28;
    group.add(leftSleeve);

    const rightSleeve = new THREE.Mesh(sleeveGeo, fabricMat);
    rightSleeve.position.set(0.92, 0.46, 0);
    rightSleeve.rotation.z = -Math.PI * 0.28;
    group.add(rightSleeve);
  } else if (type === "varsity") {
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.38, 1.62, 0.5), fabricMat);
    group.add(torso);

    const hemBand = new THREE.Mesh(new THREE.BoxGeometry(1.41, 0.16, 0.52), accentMat);
    hemBand.position.y = -0.76;
    group.add(hemBand);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.075, 16, 48), accentMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.84, 0);
    group.add(collar);

    const sleeveGeo = new THREE.CylinderGeometry(0.22, 0.19, 1.32, 24);
    const leftSleeve = new THREE.Mesh(sleeveGeo, accentMat);
    leftSleeve.position.set(-0.88, 0.15, 0);
    leftSleeve.rotation.z = Math.PI * 0.12;
    group.add(leftSleeve);

    const rightSleeve = new THREE.Mesh(sleeveGeo, accentMat);
    rightSleeve.position.set(0.88, 0.15, 0);
    rightSleeve.rotation.z = -Math.PI * 0.12;
    group.add(rightSleeve);

    // Metallic Benin bronze snap buttons down the center front
    for (let i = 0; i < 5; i++) {
      const snap = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.04, 16), accentMat);
      snap.rotation.x = Math.PI / 2;
      snap.position.set(0, 0.52 - i * 0.28, 0.26);
      group.add(snap);
    }
  } else if (type === "hoodie") {
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.44, 1.66, 0.54), fabricMat);
    group.add(torso);

    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.44, 0.12), fabricMat);
    pocket.position.set(0, -0.34, 0.27);
    group.add(pocket);

    const hood = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.65),
      fabricMat
    );
    hood.position.set(0, 0.85, -0.1);
    hood.rotation.x = -0.35;
    group.add(hood);

    const sleeveGeo = new THREE.CylinderGeometry(0.23, 0.2, 1.35, 24);
    const leftSleeve = new THREE.Mesh(sleeveGeo, fabricMat);
    leftSleeve.position.set(-0.92, 0.14, 0);
    leftSleeve.rotation.z = Math.PI * 0.12;
    group.add(leftSleeve);

    const rightSleeve = new THREE.Mesh(sleeveGeo, fabricMat);
    rightSleeve.position.set(0.92, 0.14, 0);
    rightSleeve.rotation.z = -Math.PI * 0.12;
    group.add(rightSleeve);

    const cordGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.42, 10);
    const cordL = new THREE.Mesh(cordGeo, accentMat);
    cordL.position.set(-0.1, 0.56, 0.28);
    group.add(cordL);
    const cordR = new THREE.Mesh(cordGeo, accentMat);
    cordR.position.set(0.1, 0.56, 0.28);
    group.add(cordR);
  } else {
    // Aso-Oke structured trench coat
    const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.86, 2.2, 32), fabricMat);
    coat.scale.set(1.06, 1, 0.48);
    coat.position.y = -0.15;
    group.add(coat);

    const belt = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.12, 0.72), accentMat);
    belt.position.set(0, 0.05, 0);
    group.add(belt);

    const panelGeo = new THREE.BoxGeometry(0.16, 2.15, 0.06);
    const stripL = new THREE.Mesh(panelGeo, accentMat);
    stripL.position.set(-0.24, -0.15, 0.34);
    group.add(stripL);
    const stripR = new THREE.Mesh(panelGeo, accentMat);
    stripR.position.set(0.24, -0.15, 0.34);
    group.add(stripR);

    const sleeveGeo = new THREE.CylinderGeometry(0.21, 0.19, 1.38, 24);
    const leftSleeve = new THREE.Mesh(sleeveGeo, fabricMat);
    leftSleeve.position.set(-0.88, 0.25, 0);
    leftSleeve.rotation.z = Math.PI * 0.1;
    group.add(leftSleeve);

    const rightSleeve = new THREE.Mesh(sleeveGeo, fabricMat);
    rightSleeve.position.set(0.88, 0.25, 0);
    rightSleeve.rotation.z = -Math.PI * 0.1;
    group.add(rightSleeve);
  }

  return group;
}

async function initAtelierScene(THREE, crestCanvas) {
  const canvas = document.getElementById("atelier-canvas");
  if (!canvas) return null;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  camera.position.set(0, 0.2, 4.1);

  scene.add(new THREE.AmbientLight(0xffffff, 1.25));
  const frontLight = new THREE.DirectionalLight(0xfff1d6, 2.0);
  frontLight.position.set(2.5, 3.5, 4);
  scene.add(frontLight);

  const backRim = new THREE.PointLight(0xd4a853, 5, 12);
  backRim.position.set(-2.5, 1.5, -2.5);
  scene.add(backRim);

  // Illuminated showroom plinth
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(1.3, 1.45, 0.14, 48),
    new THREE.MeshStandardMaterial({ color: 0x15151c, metalness: 0.7, roughness: 0.32 })
  );
  plinth.position.y = -1.48;
  scene.add(plinth);

  const plinthRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.32, 0.022, 14, 72),
    new THREE.MeshStandardMaterial({ color: 0xd4a853, metalness: 0.9, roughness: 0.2 })
  );
  plinthRing.rotation.x = Math.PI / 2;
  plinthRing.position.y = -1.41;
  scene.add(plinthRing);

  const garmentContainer = new THREE.Group();
  scene.add(garmentContainer);

  let currentTexture = null;

  const renderGarment = (garment, swatch) => {
    while (garmentContainer.children.length > 0) {
      const child = garmentContainer.children[0];
      garmentContainer.remove(child);
    }
    if (currentTexture) currentTexture.dispose();

    currentTexture = createTextileTexture(THREE, swatch, crestCanvas);
    const fabricMat = new THREE.MeshStandardMaterial({
      map: currentTexture,
      roughness: 0.72,
      metalness: 0.08
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(swatch.secondary),
      roughness: 0.42,
      metalness: 0.45
    });

    const mesh = buildGarmentMesh(THREE, garment.silhouette, fabricMat, accentMat);
    garmentContainer.add(mesh);
  };

  const orbit = {
    rotX: 0.08,
    rotY: 0.35,
    velX: 0,
    velY: 0,
    hoverX: 0,
    hoverY: 0,
    zoom: 4.1
  };
  setupDragOrbit(canvas, orbit, { enableZoom: true, minZoom: 2.9, maxZoom: 5.5 });

  const resize = () => {
    const parent = canvas.parentElement;
    const width = parent ? parent.clientWidth : 600;
    const height = parent ? parent.clientHeight : 520;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener("resize", resize);

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const t = clock.getElapsedTime();

    orbit.rotY += orbit.velY + 0.0032;
    orbit.rotX += orbit.velX;
    orbit.velX *= 0.9;
    orbit.velY *= 0.9;
    orbit.rotX = Math.max(-0.42, Math.min(0.42, orbit.rotX));

    garmentContainer.rotation.y = orbit.rotY;
    garmentContainer.rotation.x = orbit.rotX;
    garmentContainer.position.y = Math.sin(t * 1.5) * 0.04;
    camera.position.z += (orbit.zoom - camera.position.z) * 0.12;

    renderer.render(scene, camera);
  }
  animate();

  return {
    updateGarment: renderGarment,
    resetCamera() {
      orbit.rotX = 0.08;
      orbit.rotY = 0.35;
      orbit.velX = 0;
      orbit.velY = 0;
      orbit.zoom = 4.1;
    }
  };
}

function initUI(atelierController, heroController) {
  const tabsEl = document.getElementById("garment-tabs");
  const swatchRow = document.getElementById("swatch-row");
  const cultureTag = document.getElementById("garment-culture-tag");
  const codeEl = document.getElementById("garment-code");
  const nameEl = document.getElementById("garment-name");
  const priceEl = document.getElementById("garment-price");
  const ctaPriceEl = document.getElementById("cta-price");
  const storyEl = document.getElementById("garment-story");
  const fabricEl = document.getElementById("garment-fabric");
  const motifEl = document.getElementById("garment-motif");
  const currencyBtn = document.getElementById("currency-toggle");

  const updateCurrencyBtn = () => {
    if (currencyBtn) {
      currencyBtn.textContent = state.currency === "USD" ? "$ USD" : "₦ NGN";
    }
  };

  const renderGarmentSelection = () => {
    if (!GARMENTS.length) return;
    if (state.selectedGarmentIdx >= GARMENTS.length) state.selectedGarmentIdx = 0;
    const garment = GARMENTS[state.selectedGarmentIdx];
    const swatches =
      garment.swatches && garment.swatches.length
        ? garment.swatches
        : [{ name: "Signature Edition", primary: "#141418", secondary: "#d4a853", pattern: "uli" }];
    const swatch = swatches[state.selectedSwatchIdx] || swatches[0];
    const unitPrice = getProductUnitPrice(garment, state.currency);

    cultureTag.textContent = garment.cultureTag || "KOUTOR HERITAGE";
    codeEl.textContent = garment.code || "KT-DROP";
    nameEl.textContent = garment.name;
    priceEl.textContent = formatMoney(unitPrice, state.currency);
    ctaPriceEl.textContent = formatMoney(unitPrice, state.currency);
    storyEl.textContent = garment.story || "";
    fabricEl.textContent = garment.fabric || "320 GSM Nigerian Cotton";
    motifEl.textContent = garment.motif || "KOUTOR Crowned Eagle";

    tabsEl.innerHTML = "";
    GARMENTS.forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `garment-tab${idx === state.selectedGarmentIdx ? " active" : ""}`;
      const p = formatMoney(getProductUnitPrice(item, state.currency), state.currency);
      btn.innerHTML = `<strong>${item.shortName || item.name}</strong><span>${item.subtitle || "KOUTOR"} • ${p}</span>`;
      btn.addEventListener("click", () => {
        state.selectedGarmentIdx = idx;
        state.selectedSwatchIdx = 0;
        renderGarmentSelection();
      });
      tabsEl.appendChild(btn);
    });

    swatchRow.innerHTML = "";
    swatches.forEach((sw, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `swatch-btn${idx === state.selectedSwatchIdx ? " active" : ""}`;
      btn.title = sw.name;
      btn.setAttribute("aria-label", sw.name);
      btn.style.background = `linear-gradient(135deg, ${sw.primary} 55%, ${sw.secondary} 55%)`;
      btn.addEventListener("click", () => {
        state.selectedSwatchIdx = idx;
        renderGarmentSelection();
      });
      swatchRow.appendChild(btn);
    });

    if (atelierController) {
      atelierController.updateGarment(garment, swatch);
    }
  };

  updateCurrencyBtn();
  renderGarmentSelection();

  // Size selection
  document.querySelectorAll(".size-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".size-pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      state.selectedSize = pill.dataset.size || "M";
    });
  });

  // Reset 3D garment view
  document.getElementById("reset-garment-cam")?.addEventListener("click", () => {
    atelierController?.resetCamera();
  });

  // Hero lighting switcher & spin button
  document.querySelectorAll(".light-pill[data-theme]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".light-pill[data-theme]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      heroController?.setTheme(btn.dataset.theme);
    });
  });
  document.getElementById("spin-crest-btn")?.addEventListener("click", () => {
    heroController?.pulseSpin();
  });

  // Crest Anatomy Hotspots
  const activateAnatomyPart = (part) => {
    document.querySelectorAll(".hotspot").forEach((el) => {
      el.classList.toggle("active", el.dataset.part === part);
    });
    document.querySelectorAll(".anatomy-item").forEach((el) => {
      el.classList.toggle("active", el.dataset.part === part);
    });
  };
  document.querySelectorAll(".hotspot, .anatomy-item").forEach((el) => {
    el.addEventListener("click", () => activateAnatomyPart(el.dataset.part));
  });

  // Bag Drawer & Paystack Checkout logic
  const bagDrawer = document.getElementById("bag-drawer");
  const bagCountEl = document.getElementById("bag-count");
  const bagItemsEl = document.getElementById("bag-items");
  const bagTotalEl = document.getElementById("bag-total");
  const checkoutStatus = document.getElementById("checkout-status");
  const demoOrderBtn = document.getElementById("demo-order-btn");

  const openBag = () => {
    bagDrawer.classList.add("open");
    bagDrawer.setAttribute("aria-hidden", "false");
    if (demoOrderBtn) {
      demoOrderBtn.hidden = Boolean(state.paystackPublicKey);
    }
  };
  const closeBag = () => {
    bagDrawer.classList.remove("open");
    bagDrawer.setAttribute("aria-hidden", "true");
  };

  const getBagItemPrice = (item) => {
    const product = GARMENTS.find((g) => g.id === item.id);
    return product ? getProductUnitPrice(product, state.currency) : item.price;
  };

  const renderBag = () => {
    const totalCount = state.bag.reduce((sum, item) => sum + item.qty, 0);
    const totalPrice = state.bag.reduce((sum, item) => sum + getBagItemPrice(item) * item.qty, 0);
    bagCountEl.textContent = String(totalCount);
    bagTotalEl.textContent = formatMoney(totalPrice, state.currency);

    if (state.bag.length === 0) {
      bagItemsEl.innerHTML =
        '<p class="bag-empty">Your KOUTOR bag is empty. Select a piece from Drop 01 to check out.</p>';
      return;
    }

    bagItemsEl.innerHTML = "";
    state.bag.forEach((item, index) => {
      const unit = getBagItemPrice(item);
      const row = document.createElement("div");
      row.className = "bag-item";
      row.innerHTML = `
        <div>
          <strong>${item.name}</strong>
          <span>${item.swatchName} • Size ${item.size} • ${formatMoney(unit, state.currency)}</span>
        </div>
        <div class="bag-item-actions">
          <button type="button" class="qty-btn" data-act="dec" aria-label="Decrease quantity">-</button>
          <span>${item.qty}</span>
          <button type="button" class="qty-btn" data-act="inc" aria-label="Increase quantity">+</button>
        </div>
      `;
      row.querySelector('[data-act="dec"]').addEventListener("click", () => {
        if (item.qty > 1) item.qty -= 1;
        else state.bag.splice(index, 1);
        renderBag();
      });
      row.querySelector('[data-act="inc"]').addEventListener("click", () => {
        item.qty += 1;
        renderBag();
      });
      bagItemsEl.appendChild(row);
    });
  };
  renderBag();

  currencyBtn?.addEventListener("click", () => {
    state.currency = state.currency === "NGN" ? "USD" : "NGN";
    updateCurrencyBtn();
    renderGarmentSelection();
    renderBag();
  });

  document.getElementById("open-bag-btn")?.addEventListener("click", openBag);
  document.getElementById("close-bag-btn")?.addEventListener("click", closeBag);
  document.getElementById("bag-backdrop")?.addEventListener("click", closeBag);

  document.getElementById("add-to-bag-btn")?.addEventListener("click", () => {
    const garment = GARMENTS[state.selectedGarmentIdx];
    const swatch = garment.swatches?.[state.selectedSwatchIdx] || garment.swatches?.[0] || { name: "Signature" };
    const existing = state.bag.find(
      (i) => i.id === garment.id && i.size === state.selectedSize && i.swatchName === swatch.name
    );

    if (existing) {
      existing.qty += 1;
    } else {
      state.bag.push({
        id: garment.id,
        name: garment.name,
        swatchName: swatch.name,
        size: state.selectedSize,
        price: getProductUnitPrice(garment, state.currency),
        qty: 1
      });
    }
    checkoutStatus.textContent = "";
    renderBag();
    openBag();
  });

  const getCustomerFromForm = () => ({
    name: document.getElementById("cust-name")?.value.trim() || "",
    email: document.getElementById("cust-email")?.value.trim() || "",
    phone: document.getElementById("cust-phone")?.value.trim() || "",
    city: document.getElementById("cust-city")?.value.trim() || "",
    address: document.getElementById("cust-address")?.value.trim() || ""
  });

  const runCheckout = async (useDemoFallback = false) => {
    if (state.bag.length === 0) {
      checkoutStatus.textContent = "Add a KOUTOR piece first to checkout.";
      return;
    }
    const customer = getCustomerFromForm();
    if (!customer.email || !customer.name) {
      checkoutStatus.textContent = "Please fill in your name and email address.";
      return;
    }

    const itemsWithPrices = state.bag.map((item) => ({
      ...item,
      price: getBagItemPrice(item)
    }));
    const total = itemsWithPrices.reduce((sum, i) => sum + i.price * i.qty, 0);

    try {
      checkoutStatus.textContent = "Creating KOUTOR order...";
      const order = await createCheckoutOrder({
        customer,
        items: itemsWithPrices,
        currency: state.currency
      });

      if (useDemoFallback) {
        await verifyPaystackOrder(order.reference, true);
        checkoutStatus.textContent = `Test order ${order.reference} recorded! View it in Admin → Orders.`;
        state.bag = [];
        renderBag();
        return;
      }

      if (!state.paystackPublicKey) {
        checkoutStatus.textContent =
          "Paystack Public Key not set yet. Add your pk_test_... key in Admin → Paystack & Backend, or click Test Order below.";
        if (demoOrderBtn) demoOrderBtn.hidden = false;
        return;
      }

      checkoutStatus.textContent = "Opening Paystack secure checkout...";
      await launchPaystackCheckout({
        publicKey: state.paystackPublicKey,
        email: customer.email,
        amount: total,
        currency: state.currency,
        reference: order.reference,
        customerName: customer.name,
        async onSuccess(response) {
          checkoutStatus.textContent = "Verifying Paystack payment...";
          try {
            await verifyPaystackOrder(response.reference || order.reference, false);
            checkoutStatus.textContent = `Payment confirmed! Ref: ${response.reference || order.reference}. Culture to the Streets.`;
            state.bag = [];
            renderBag();
          } catch (verifyErr) {
            checkoutStatus.textContent = `Payment received (${response.reference}), verification note: ${verifyErr.message}`;
          }
        },
        onCancel() {
          checkoutStatus.textContent = "Paystack checkout cancelled. Your bag is still saved.";
        }
      });
    } catch (err) {
      checkoutStatus.textContent = err.message || "Checkout failed.";
    }
  };

  document.getElementById("checkout-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    runCheckout(false);
  });

  demoOrderBtn?.addEventListener("click", () => runCheckout(true));

  // Waitlist form
  document.getElementById("waitlist-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const emailInput = document.getElementById("waitlist-email");
    const status = document.getElementById("waitlist-status");
    if (!emailInput.value.trim()) return;
    status.textContent = `Welcome to KOUTOR, ${emailInput.value.trim()}. Drop 01 early access locked in.`;
    emailInput.value = "";
  });

  // Mobile Menu
  const menuBtn = document.getElementById("mobile-menu-btn");
  const drawer = document.getElementById("mobile-drawer");
  menuBtn?.addEventListener("click", () => {
    const open = drawer.classList.toggle("open");
    menuBtn.setAttribute("aria-expanded", String(open));
  });
  document.querySelectorAll(".mobile-link").forEach((link) => {
    link.addEventListener("click", () => {
      drawer.classList.remove("open");
      menuBtn?.setAttribute("aria-expanded", "false");
    });
  });

  const yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
}

async function bootstrap() {
  try {
    const [settings, remoteProducts] = await Promise.all([
      fetchPublicSettings(),
      fetchProducts()
    ]);
    if (settings.currency) state.currency = settings.currency;
    if (settings.paystackPublicKey) state.paystackPublicKey = settings.paystackPublicKey;
    if (Array.isArray(remoteProducts) && remoteProducts.length) {
      GARMENTS = remoteProducts;
    }
  } catch (err) {
    console.warn("Using default KOUTOR catalog:", err);
  }

  let heroController = null;
  let atelierController = null;

  try {
    const [THREE, crestCanvas] = await Promise.all([
      loadThree(),
      loadCutoutCrestImage(CREST_IMAGE_PATH)
    ]);
    heroController = await initHeroScene(THREE, crestCanvas);
    atelierController = await initAtelierScene(THREE, crestCanvas);
  } catch (err) {
    console.warn("3D scene initialization fell back to 2D showcase:", err);
    const fallback = document.getElementById("hero-fallback");
    if (fallback) fallback.hidden = false;
  }

  initUI(atelierController, heroController);
}

bootstrap();
