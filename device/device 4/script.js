const video = document.getElementById("webcam");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");
const spreadEl = document.getElementById("spreadValue");
const weightEl = document.getElementById("weightValue");

const sheet = document.getElementById("sheet");
let stack = document.getElementById("typo-stack");
if (!stack && sheet) {
  sheet.innerHTML = "";
  stack = document.createElement("div");
  stack.id = "typo-stack";
  sheet.appendChild(stack);
}

const PHRASE = "CIP-CIOP IN THE ISIA LAND";
const SPREAD_HAND = "Right";
const WEIGHT_HAND = "Left";

const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
];

let detector;
const rows = [];
let maxOffset = 10;
let lastAmount = 0;
let smoothSpread = 0;
let smoothWeight = 100; 

function buildGrid() {
  if (!stack || !sheet) return;

  const sheetW = sheet.clientWidth;
  const sheetH = sheet.clientHeight;
  if (!sheetW || !sheetH) return;

  const usableW = sheetW * 0.94;
  const fontSize = Math.max(8, (usableW / PHRASE.length) * 1.48);
  stack.style.fontSize = `${fontSize}px`;
  stack.style.fontVariationSettings = `"ital" 0, "wdth" 0, "wght" ${smoothWeight}`;

  const rowHeight = fontSize * 0.88;
  const usableH = sheetH * 0.96;
  maxOffset = Math.max(1, Math.floor((usableH / rowHeight - 1) / 2));

  stack.innerHTML = "";
  rows.length = 0;

  for (let r = -maxOffset; r <= maxOffset; r++) {
    const lineEl = document.createElement("div");
    lineEl.className = "line";

    for (const letter of PHRASE) {
      const span = document.createElement("span");
      span.className = "char";
      span.textContent = letter;
      lineEl.appendChild(span);
    }

    stack.appendChild(lineEl);
    rows.push({
      distanceFromCenter: Math.abs(r),
      lineEl,
    });
  }

  updateTypographyEffect(lastAmount);
}

function updateTypographyEffect(amount) {
  lastAmount = amount;
  const visibleOffset = Math.round(amount * maxOffset);

  for (const row of rows) {
    row.lineEl.style.visibility = row.distanceFromCenter <= visibleOffset ? "visible" : "hidden";
  }
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function map(value, a, b, c, d) {
  const t = Math.min(Math.max((value - a) / (b - a), 0), 1);
  return c + t * (d - c);
}

function getPinchOpenness(points) {
  const palmLength = distance(points[0], points[9]);
  const palmWidth = distance(points[5], points[17]);
  const handScale = Math.max(palmLength, palmWidth * 1.15);

  const indexTipToWrist = distance(points[8], points[0]);
  const indexPipToWrist = distance(points[6], points[0]);
  if (indexTipToWrist < indexPipToWrist * 1.05) {
    return 0;
  }

  return distance(points[4], points[8]) / handScale;
}

function drawHand(points) {
  ctx.strokeStyle = "white";
  ctx.lineWidth = 2;
  for (const bone of BONES) {
    const start = points[bone[0]];
    const end = points[bone[1]];
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  }

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    ctx.fillStyle = "red";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(-1, 1);
    ctx.fillStyle = "lime";
    ctx.font = "10px Helvetica";
    ctx.fillText(i, 5, -5);
    ctx.restore();
  }

  ctx.strokeStyle = "lime";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(points[4].x, points[4].y);
  ctx.lineTo(points[8].x, points[8].y);
  ctx.stroke();
}

async function detect() {
  const hands = await detector.estimateHands(video, { flipHorizontal: false });

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (spreadEl) spreadEl.textContent = "Spread: -";
  if (weightEl) weightEl.textContent = "Weight: -";

  for (const hand of hands) {
    const points = hand.keypoints;
    const open = getPinchOpenness(points);

    if (hand.handedness === SPREAD_HAND) {
      const targetAmount = map(open, 0.35, 1.35, 0, 1);
      smoothSpread += (targetAmount - smoothSpread) * 0.35;
      if (smoothSpread < 0.02) smoothSpread = 0;

      updateTypographyEffect(smoothSpread);
      if (spreadEl) spreadEl.textContent = "Spread: " + Math.round(smoothSpread * 100) + "% (" + open.toFixed(2) + ")";
    }

    if (hand.handedness === WEIGHT_HAND) {
      const targetWeight = map(open, 0.35, 1.35, 100, 900);
      smoothWeight += (targetWeight - smoothWeight) * 0.35;
      if (smoothWeight < 105) smoothWeight = 100;
      if (smoothWeight > 895) smoothWeight = 900;

      if (stack) {
        stack.style.fontVariationSettings = `"ital" 0, "wdth" 0, "wght" ${smoothWeight}`;
        stack.style.fontWeight = Math.round(smoothWeight);
      }
      if (weightEl) weightEl.textContent = "Weight: " + Math.round(smoothWeight) + " (" + open.toFixed(2) + ")";
    }

    drawHand(points);
  }

  requestAnimationFrame(detect);
}

async function start() {
  buildGrid();

  if (window.ResizeObserver && sheet) {
    new ResizeObserver(() => buildGrid()).observe(sheet);
  } else {
    window.addEventListener("resize", buildGrid);
  }

  try {
    await tf.setBackend("webgl");
    await tf.ready();

    detector = await handPoseDetection.createDetector(
      handPoseDetection.SupportedModels.MediaPipeHands,
      {
        runtime: "mediapipe",
        solutionPath: "https://cdn.jsdelivr.net/npm/@mediapipe/hands",
        modelType: "full",
        maxHands: 2,
      },
    );

    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: true });
    video.addEventListener("loadeddata", () => {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      detect();
    });
  } catch (error) {
    if (spreadEl) spreadEl.textContent = "Error: " + error.message;
    console.error(error);
  }
}

start();