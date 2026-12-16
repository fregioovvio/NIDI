const sheet = document.getElementById("sheet");
const auraGrid = document.getElementById("auraGrid");
const video = document.getElementById("webcam");
const valueEl = document.getElementById("value");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");

const COLS = 30;
const ROWS = 42;
const WALL_X = 1.0;
const WALL_Y = 1.18;

let detector = null;
let handDetected = false;

let targetAmount = 0;
let smoothAmount = 0;

let targetX = 0;
let targetY = 0;
let smoothX = 0;
let smoothY = 0;
let impactShock = 0;

function map(v, a, b, c, d) {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return c + t * (d - c);
}

function dist(p, q) {
  return Math.hypot(p.x - q.x, p.y - q.y);
}

// Griglia tipografica e collisione bordi
const LIGHT_CHARS = ".:-+*/()[]1iljrt";
const MID_CHARS = "2345679acdefghknopquvxyzACFJLPSTUVYZ";
const HEAVY_CHARS = "08BDGHKMNQRWX&#%$";

const cells = [];

function pickChar(pool) {
  return pool[Math.floor(Math.random() * pool.length)];
}

function initGrid() {
  auraGrid.innerHTML = "";
  cells.length = 0;

  const frag = document.createDocumentFragment();

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const el = document.createElement("span");
      el.className = "cell";
      frag.appendChild(el);

      // coordinate normalizzate (-1..1), compensate per il rapporto 7:10
      const nx = ((c + 0.5) / COLS) * 2 - 1;
      const ny = (((r + 0.5) / ROWS) * 2 - 1) * WALL_Y;

      cells.push({
        el,
        nx,
        ny,
        lightChar: pickChar(LIGHT_CHARS),
        midChar: pickChar(MID_CHARS),
        heavyChar: pickChar(HEAVY_CHARS),
        lastLevel: -1,
      });
    }
  }

  auraGrid.appendChild(frag);
  updateFontSize();
}

function updateFontSize() {
  const w = sheet.clientWidth || 300;
  const size = (w / COLS) * 1.18;
  auraGrid.style.fontSize = size.toFixed(1) + "px";
}

window.addEventListener("resize", updateFontSize);

function renderAuraGrid(simTime, beatPhase, openAmount, centerX, centerY, shock) {
  const intensityDrive = map(openAmount, 0, 1, 60, 190);
  const baseRadius = map(openAmount, 0, 1, 0.34, 1.04);

  const pulse = Math.sin(beatPhase) * map(openAmount, 0, 1, 0.016, 0.048);
  const auraRadius = baseRadius + pulse;

  const cx = centerX + Math.sin(simTime * 0.45) * 0.025;
  const cy = centerY + Math.cos(simTime * 0.38) * 0.03;

  const hitRight = Math.max(0, cx + auraRadius - WALL_X);
  const hitLeft = Math.max(0, -WALL_X - (cx - auraRadius));
  const hitBottom = Math.max(0, cy + auraRadius - WALL_Y);
  const hitTop = Math.max(0, -WALL_Y - (cy - auraRadius));

  const mutateRate = map(openAmount, 0, 1, 0.0008, 0.006);

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];

    let dx = cell.nx - cx;
    let dy = cell.ny - cy;
    let wallPress = 0;

    // schiacciamento contro i bordi dello sheet
    if (dx > 0 && hitRight > 0) {
      const avail = Math.max(0.16, WALL_X - cx);
      const ratio = Math.min(3.4, auraRadius / avail);
      dx *= Math.pow(ratio, 0.78);
      dy /= 1 + Math.min(0.42, hitRight * 0.42);
      const edgeProximity = Math.max(0, (cell.nx - (WALL_X - 0.24)) / 0.24);
      wallPress = Math.max(wallPress, Math.min(1, hitRight * 1.4) * edgeProximity);
    } else if (dx < 0 && hitLeft > 0) {
      const avail = Math.max(0.16, cx + WALL_X);
      const ratio = Math.min(3.4, auraRadius / avail);
      dx *= Math.pow(ratio, 0.78);
      dy /= 1 + Math.min(0.42, hitLeft * 0.42);
      const edgeProximity = Math.max(0, (-WALL_X + 0.24 - cell.nx) / 0.24);
      wallPress = Math.max(wallPress, Math.min(1, hitLeft * 1.4) * edgeProximity);
    }

    if (dy > 0 && hitBottom > 0) {
      const avail = Math.max(0.18, WALL_Y - cy);
      const ratio = Math.min(3.4, auraRadius / avail);
      dy *= Math.pow(ratio, 0.78);
      dx /= 1 + Math.min(0.42, hitBottom * 0.42);
      const edgeProximity = Math.max(0, (cell.ny - (WALL_Y - 0.26)) / 0.26);
      wallPress = Math.max(wallPress, Math.min(1, hitBottom * 1.4) * edgeProximity);
    } else if (dy < 0 && hitTop > 0) {
      const avail = Math.max(0.18, cy + WALL_Y);
      const ratio = Math.min(3.4, auraRadius / avail);
      dy *= Math.pow(ratio, 0.78);
      dx /= 1 + Math.min(0.42, hitTop * 0.42);
      const edgeProximity = Math.max(0, (-WALL_Y + 0.26 - cell.ny) / 0.26);
      wallPress = Math.max(wallPress, Math.min(1, hitTop * 1.4) * edgeProximity);
    }

    const d = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);

    const shockRipple =
      wallPress * (0.04 + shock * 0.08) * Math.sin(angle * 7 + simTime * 9);

    const warp =
      Math.sin(angle * 3 + simTime * 0.7 + d * 2.5) * 0.075 +
      Math.cos(angle * 2 - simTime * 0.55 + dy * 2.2) * 0.055 +
      Math.sin(dx * 4.5 + dy * 3.5 - simTime * 0.9) * 0.035 +
      shockRipple;

    const u = Math.max(0, (d + warp) / auraRadius);

    let auraProfile = 0;
    if (u < 1.25) {
      const envelope = Math.exp(-Math.pow(u * 0.95, 2.2));
      const rings =
        0.52 + 0.48 * Math.cos(u * Math.PI * 3.1 - simTime * 1.15);
      const core = Math.exp(-Math.pow(u / 0.26, 2)) * 0.55;

      const pocket =
        Math.sin(dx * 5.2 + simTime * 0.65) * Math.cos(dy * 4.8 - simTime * 0.5);
      const voidCut = pocket > 0.58 ? (pocket - 0.58) * 1.4 : 0;

      auraProfile = Math.max(
        0,
        Math.min(1, envelope * (0.35 + 0.85 * rings) + core - voidCut),
      );
    }

    let level = 0;
    if (auraProfile >= 0.08) {
      const normProfile = (auraProfile - 0.08) / 0.92;

      const ringTone = normProfile * (0.34 + openAmount * 0.42);
      const centerZone = Math.exp(-Math.pow(u / 0.42, 2));
      const coreBlackBoost = centerZone * Math.pow(openAmount, 0.85) * 0.72;
      const wallSplash = wallPress * (0.18 + openAmount * 0.26 + shock * 0.32);

      const tone = Math.min(1, ringTone + coreBlackBoost + wallSplash);
      level = Math.max(1, Math.min(28, Math.ceil(tone * 28)));
    }

    if (level !== cell.lastLevel) {
      cell.lastLevel = level;

      if (level === 0) {
        cell.el.textContent = "";
      } else {
        const t = (level - 1) / 27;
        const weight = Math.round(100 + t * 800);
        const opacity = (0.14 + t * 0.86).toFixed(2);
        const scale = (0.76 + t * 0.36).toFixed(2);

        const char =
          t <= 0.38 ? cell.lightChar : t <= 0.72 ? cell.midChar : cell.heavyChar;

        cell.el.textContent = char;
        cell.el.style.fontVariationSettings = `"ital" 0, "wdth" 0, "wght" ${weight}`;
        cell.el.style.opacity = opacity;
        cell.el.style.transform = `scale(${scale})`;
      }
    } else if (level > 0 && Math.random() < mutateRate) {
      const t = (level - 1) / 27;
      if (t <= 0.38) {
        cell.lightChar = pickChar(LIGHT_CHARS);
        cell.el.textContent = cell.lightChar;
      } else if (t <= 0.72) {
        cell.midChar = pickChar(MID_CHARS);
        cell.el.textContent = cell.midChar;
      } else {
        cell.heavyChar = pickChar(HEAVY_CHARS);
        cell.el.textContent = cell.heavyChar;
      }
    }
  }
}

// MediaPipe Hands
const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
];

const PALM_POINTS = [0, 5, 9, 13, 17];
const FINGERTIPS = [4, 8, 12, 16, 20];

function computeHandState(k) {
  let px = 0;
  let py = 0;
  for (const idx of PALM_POINTS) {
    px += k[idx].x;
    py += k[idx].y;
  }
  const palm = {
    x: px / PALM_POINTS.length,
    y: py / PALM_POINTS.length,
  };

  const handSize = dist(k[0], k[9]);
  if (handSize < 1) return { palm, openness: 0 };

  let totalDist = 0;
  for (const tipIdx of FINGERTIPS) {
    totalDist += dist(palm, k[tipIdx]);
  }
  const rawRatio = totalDist / FINGERTIPS.length / handSize;

  // pugno chiuso ≈ 0.45, mano aperta ≈ 1.18
  const openness = map(rawRatio, 0.45, 1.18, 0, 1);

  return { palm, openness };
}

function drawHand(k, palm) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  BONES.forEach(([a, b]) => {
    ctx.beginPath();
    ctx.moveTo(k[a].x, k[a].y);
    ctx.lineTo(k[b].x, k[b].y);
    ctx.stroke();
  });

  ctx.strokeStyle = "#0f0";
  ctx.lineWidth = 2.5;
  FINGERTIPS.forEach((tipIdx) => {
    ctx.beginPath();
    ctx.moveTo(palm.x, palm.y);
    ctx.lineTo(k[tipIdx].x, k[tipIdx].y);
    ctx.stroke();
  });

  ctx.fillStyle = "#0f0";
  ctx.beginPath();
  ctx.arc(palm.x, palm.y, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f00";
  ctx.font = "10px Helvetica, Arial, sans-serif";
  k.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(-1, 1);
    ctx.fillStyle = "#0f0";
    ctx.fillText(i, 5, -5);
    ctx.restore();
  });
}

async function detect() {
  if (video.readyState >= 2) {
    const vw = video.videoWidth || canvas.width || 480;
    const vh = video.videoHeight || canvas.height || 360;

    const hands = await detector.estimateHands(video, { flipHorizontal: false });

    if (hands.length > 0) {
      handDetected = true;
      const k = hands[0].keypoints;
      const { palm, openness } = computeHandState(k);

      targetAmount = openness;

      // X specchiata sulle dimensioni reali del flusso video
      const normX = 1 - palm.x / vw;
      const normY = palm.y / vh;

      if (Number.isFinite(normX) && Number.isFinite(normY)) {
        targetX = map(normX, 0.16, 0.84, -WALL_X, WALL_X);
        targetY = map(normY, 0.16, 0.84, -WALL_Y, WALL_Y);
      }

      drawHand(k, palm);
      valueEl.textContent = `Apertura: ${Math.round(openness * 100)}%`;
    } else {
      handDetected = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      targetAmount = 0;
      targetX = 0;
      targetY = 0;

      valueEl.textContent = "Apertura: -";
    }
  }

  requestAnimationFrame(detect);
}

// Loop animazione
let lastFrameTime = performance.now();
let simTime = 0;
let beatPhase = 0;

function animate() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  const posLerp = handDetected ? 0.16 : 0.055;
  const openLerp = handDetected ? 0.14 : 0.07;

  const prevX = smoothX;
  const prevY = smoothY;

  smoothAmount += (targetAmount - smoothAmount) * openLerp;
  smoothX += (targetX - smoothX) * posLerp;
  smoothY += (targetY - smoothY) * posLerp;

  const vx = (smoothX - prevX) / Math.max(dt, 0.001);
  const vy = (smoothY - prevY) / Math.max(dt, 0.001);
  const approxRadius = map(smoothAmount, 0, 1, 0.34, 1.04);

  const hittingWall =
    Math.abs(smoothX) + approxRadius > WALL_X ||
    Math.abs(smoothY) + approxRadius > WALL_Y;

  if (hittingWall) {
    const speedImpact = Math.min(1, Math.hypot(vx, vy) * 0.22);
    impactShock = Math.max(impactShock, speedImpact);
  }
  impactShock *= 0.88;

  const intensityDrive = map(smoothAmount, 0, 1, 60, 190);
  const speed = map(intensityDrive, 60, 190, 0.45, 2.2);
  simTime += dt * speed;
  beatPhase += dt * (intensityDrive / 60) * Math.PI * 2;

  renderAuraGrid(simTime, beatPhase, smoothAmount, smoothX, smoothY, impactShock);

  requestAnimationFrame(animate);
}

async function init() {
  initGrid();
  animate();

  try {
    await tf.setBackend("webgl");
    await tf.ready();

    detector = await handPoseDetection.createDetector(
      handPoseDetection.SupportedModels.MediaPipeHands,
      {
        runtime: "mediapipe",
        solutionPath: "https://cdn.jsdelivr.net/npm/@mediapipe/hands",
        modelType: "full",
        maxHands: 1,
      },
    );

    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 480 }, height: { ideal: 360 }, facingMode: "user" },
    });

    video.addEventListener("loadeddata", () => {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      detect();
    });
  } catch (e) {
    valueEl.textContent = "Error: " + e.message;
  }
}

init();