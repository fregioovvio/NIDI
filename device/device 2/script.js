const video = document.getElementById("webcam");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");
const sheet = document.getElementById("sheet");
const italicEl = document.getElementById("italicValue");


const WEIGHT_LIGHT = 100;
const WEIGHT_BOLD = 900;


const LETTER_SPACING = 0.52;   
const HYSTERESIS_SHOW = 1.05;  
const HYSTERESIS_KEEP = 0.85;  


const MOUTH_CLOSED = 0.025;
const MOUTH_OPEN = 0.16;
const MOUTH_SMOOTHING = 0.25;


const BLINK_CLOSE_EAR = 0.19;
const BLINK_OPEN_EAR = 0.23;
const BLINK_COOLDOWN_MS = 220;

// Onda "sasso nell'acqua" su tutto lo #sheet (distanze in unità di altezza foglio)
const WAVE_SPEED = 0.55;
const WAVE_WIDTH = 0.055;
const WAVE_DURATION = 2.4;
const ECHO_DELAY = 0.22;
const ECHO_STRENGTH = 0.5;


const FACE_SHADE_SMALL = ".,:;'`-+*xrcsaeiouv.,:;";
const FACE_SHADE_BIG = "+*x=:oOAXESH%&?~";
const HAND_DIR_PALETTES = [
  ["-", "=", "~", "_", "-", "="],   
  ["\\", "\\", "Y", "K", "\\", "N"], 
  ["|", "|", "I", "l", "!", "|"],   
  ["/", "/", "7", "Z", "/", "X"],   
];
const HAND_TIP_ARROWS = [">", "v", "<", "^"];
const HAND_TIP_ALT = ["A", "O", "*", "@", "#"];
const HAND_SHADE_SMALL = ".,:;' -+xsrcaei";
const HAND_SHADE_BIG = "+*x:oO#AXH=";


const FACE_PRIORITY_GROUPS = [

  [10, 152, 234, 454, 103, 332, 172, 397, 54, 284, 136, 365, 33, 133, 159, 145, 362, 263, 386, 374, 1, 168, 6, 98, 327, 61, 291, 0, 17],
  
  [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
  
  [70, 63, 105, 66, 107, 336, 296, 334, 293, 300, 33, 160, 158, 133, 153, 144, 362, 385, 387, 263, 373, 380, 168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 98, 327, 61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146],
];


const FINGERS = [
  { indices: [1, 2, 3, 4], radii: [0.135, 0.115, 0.098, 0.085] },
  { indices: [5, 6, 7, 8], radii: [0.105, 0.092, 0.08, 0.07] },
  { indices: [9, 10, 11, 12], radii: [0.108, 0.095, 0.082, 0.072] },
  { indices: [13, 14, 15, 16], radii: [0.1, 0.088, 0.076, 0.066] },
  { indices: [17, 18, 19, 20], radii: [0.088, 0.076, 0.066, 0.058] },
];


const HAND_PRIORITY_GROUPS = (() => {
  const anchors = [13, 31, 49, 67, 85, 90, 93, 97, 99, 101, 103, 104, 105];
  const fingerContours = [];
  const fingerAxes = [];
  for (let f = 0; f < 5; f++) {
    const base = f * 18;
    fingerContours.push(base + 12, base + 14);
    for (let k = 0; k < 12; k++) fingerContours.push(base + k);
    fingerAxes.push(base + 15, base + 16, base + 17);
  }
  const palmContour = [];
  for (let i = 90; i <= 105; i++) palmContour.push(i);
  const palmInterior = [];
  for (let i = 106; i <= 122; i++) palmInterior.push(i);
  return [anchors, fingerContours, palmContour, fingerAxes, palmInterior];
})();


const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

let faceDetector;
let handLandmarker;
let lastHandTimestamp = -1;

let faceLayer = null;
let faceGlyphs = [];
const handLayers = [null, null];

let smallFontPx = 11;
let bigFontPx = 19;
let lastMeasuredSheetH = 0;

let smoothMouth = 0;
let eyesClosed = false;
let lastBlinkTime = 0;
let ripples = [];


function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function lerp(a, b, t) {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

function normalize(dx, dy, fallbackX = 0, fallbackY = -1) {
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return { x: fallbackX, y: fallbackY };
  return { x: dx / len, y: dy / len };
}


function directionalChar(dxVideo, dyVideo, variantIndex) {
  const angle = Math.atan2(dyVideo, -dxVideo);
  const sector = ((Math.round(angle / (Math.PI / 4)) % 4) + 4) % 4;
  const palette = HAND_DIR_PALETTES[sector];
  return palette[variantIndex % palette.length];
}


function directionalTipChar(dxVideo, dyVideo, fingerIndex) {
  if (fingerIndex % 2 === 1) {
    return HAND_TIP_ALT[fingerIndex % HAND_TIP_ALT.length];
  }
  const angle = Math.atan2(dyVideo, -dxVideo);
  const dir4 = ((Math.round(angle / (Math.PI / 2)) % 4) + 4) % 4;
  return HAND_TIP_ARROWS[dir4];
}


function buildFaceGlyphs(count) {
  const glyphs = new Array(count);

 
  for (let i = 0; i < count; i++) {
    const isBig = (i + 1) % 3 === 0;
    const pool = isBig ? FACE_SHADE_BIG : FACE_SHADE_SMALL;
    glyphs[i] = pool[(i * 7) % pool.length];
  }

  const assign = (indices, chars) => {
    for (let k = 0; k < indices.length; k++) {
      const idx = indices[k];
      if (idx < count) {
        glyphs[idx] = chars[k % chars.length];
      }
    }
  };

 
  assign([10], "^");
  assign([109, 338], ["~", "="]);
  assign([297, 332, 284, 251], ["/", "(", "/", "C"]);         
  assign([389, 356, 454, 323, 361, 288], ["|", "(", "[", "I", "(", "|"]); 
  assign([397, 365, 379, 378, 400, 377], ["\\", "L", "\\", "_", "\\", "_"]); 
  assign([152], "V");                                          
  assign([148, 176, 149, 150, 136, 172], ["_", "/", "_", "/", "J", "/"]); 
  assign([58, 132, 93, 234, 127, 162], ["|", ")", "]", "I", ")", "|"]);   
  assign([21, 54, 103, 67], ["\\", ")", "\\", "7"]);           

  
  assign([70, 63, 105, 66, 107], ["~", "=", "^", "M", "~"]);
  assign([46, 53, 52, 65, 55], ["-", "=", "~", "-", "W"]);
  assign([336, 296, 334, 293, 300], ["~", "M", "^", "=", "~"]);
  assign([285, 295, 282, 283, 276], ["W", "-", "~", "=", "-"]);

  
  assign([246, 161, 160, 159, 158, 157, 173], ["/", "~", "o", "O", "o", "~", "\\"]);
  assign([7, 163, 144, 145, 153, 154, 155], ["\\", "_", "c", "@", "0", "_", "/"]);
  assign([466, 388, 387, 386, 385, 384, 398], ["\\", "~", "o", "O", "o", "~", "/"]);
  assign([249, 390, 373, 374, 380, 381, 382], ["/", "_", "c", "@", "0", "_", "\\"]);
  assign([263, 133], "<"); 
  assign([362, 33], ">");  


  for (let i = 468; i < count; i++) {
    glyphs[i] = i % 2 === 0 ? "@" : "*";
  }

 
  assign([168, 6, 197, 195, 5, 4], ["|", "I", ":", "!", "|", "l"]);
  assign([1, 19, 94, 2], ["V", "^", "A", "o"]);
  assign([98, 48, 115, 220, 45, 49, 64, 102, 129], [")", "o", ")", "/", "c", ")", "u", ";", ")"]);
  assign([327, 278, 344, 440, 275, 279, 294, 331, 358], ["(", "o", "(", "\\", "c", "(", "u", ";", "("]);

  
  assign([291, 308], ["{", "<"]); 
  assign([61, 78], ["}", ">"]);  
  assign([0, 13], ["M", "~"]);    
  assign([17, 14], ["U", "_"]);   
  assign([185, 40, 39, 37, 267, 269, 270, 409], ["~", "=", "-", "^", "^", "-", "=", "~"]);
  assign([191, 80, 81, 82, 312, 311, 310, 415], ["-", "=", "~", "w", "w", "~", "=", "-"]);
  assign([146, 91, 181, 84, 314, 405, 321, 375], ["_", "~", "W", "=", "=", "W", "~", "_"]);
  assign([95, 88, 178, 87, 317, 402, 318, 324], ["-", "_", "v", "=", "=", "v", "_", "-"]);

  return glyphs;
}


function buildPriorityOrder(count, priorityGroups) {
  const seen = new Uint8Array(count);
  const order = [];

  for (const group of priorityGroups) {
    for (const idx of group) {
      if (idx >= 0 && idx < count && !seen[idx]) {
        seen[idx] = 1;
        order.push(idx);
      }
    }
  }

  const step = 173;
  for (let k = 0; k < count; k++) {
    const idx = (k * step) % count;
    if (!seen[idx]) {
      seen[idx] = 1;
      order.push(idx);
    }
  }

  if (order.length < count) {
    for (let i = 0; i < count; i++) {
      if (!seen[i]) {
        seen[i] = 1;
        order.push(i);
      }
    }
  }

  return order;
}


function measureFontSizes(layer) {
  if (!layer || layer.elements.length < 3) return;
  const s = parseFloat(getComputedStyle(layer.elements[0]).fontSize);
  const b = parseFloat(getComputedStyle(layer.elements[2]).fontSize);
  if (Number.isFinite(s) && s > 0) smallFontPx = s;
  if (Number.isFinite(b) && b > 0) bigFontPx = b;
}


function createLetterLayer(count, priorityGroups, initialChars = null) {
  const container = document.createElement("div");
  container.style.position = "absolute";
  container.style.inset = "0";
  container.style.pointerEvents = "none";
  container.style.display = "none";

  const fragment = document.createDocumentFragment();
  const elements = [];
  const lastWeights = new Int16Array(count);
  const lastChars = new Array(count);
  const pointVisible = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    const span = document.createElement("span");
    span.className = "face-letter";
    const ch = initialChars ? initialChars[i] : ".";
    span.textContent = ch;
    span.style.opacity = "0";
    fragment.appendChild(span);
    elements.push(span);
    lastWeights[i] = WEIGHT_LIGHT;
    lastChars[i] = ch;
  }

  container.appendChild(fragment);
  sheet.appendChild(container);

  const layer = {
    container,
    elements,
    lastWeights,
    lastChars,
    pointVisible,
    priorityOrder: buildPriorityOrder(count, priorityGroups),
    xs: new Float32Array(count),
    ys: new Float32Array(count),
    visible: false,
  };

  measureFontSizes(layer);
  return layer;
}

function setLayerVisibility(layer, visible) {
  if (!layer || layer.visible === visible) return;
  layer.visible = visible;
  layer.container.style.display = visible ? "block" : "none";
}


function buildHandPoints(kp) {
  if (!kp || kp.length < 21 || !Number.isFinite(kp[0].x)) return null;

  const points = [];
  const palmLen = dist(kp[0], kp[9]);
  const palmWidth = dist(kp[5], kp[17]);
  const unit = Math.max((palmLen + palmWidth) / 2, 10);


  for (let f = 0; f < FINGERS.length; f++) {
    const { indices, radii } = FINGERS[f];
    let prevT = normalize(
      kp[indices[0]].x - kp[0].x,
      kp[indices[0]].y - kp[0].y,
    );

    for (let s = 0; s < 3; s++) {
      const a = kp[indices[s]];
      const b = kp[indices[s + 1]];
      const t = normalize(b.x - a.x, b.y - a.y, prevT.x, prevT.y);
      const n = { x: -t.y, y: t.x };
      const ra = radii[s] * unit;
      const rb = radii[s + 1] * unit;

      for (let ui = 0; ui < 2; ui++) {
        const u = ui === 0 ? 0.25 : 0.75;
        const p = lerp(a, b, u);
        const r = ra + (rb - ra) * u;
        const chA = directionalChar(t.x, t.y, f * 3 + s + ui);
        const chB = directionalChar(t.x, t.y, f * 3 + s + ui + 1);
        points.push({ x: p.x + n.x * r, y: p.y + n.y * r, char: chA });
        points.push({ x: p.x - n.x * r, y: p.y - n.y * r, char: chB });
      }
      prevT = t;
    }

   
    const tip = kp[indices[3]];
    const tipN = { x: -prevT.y, y: prevT.x };
    const rTip = radii[3] * unit;
    points.push({
      x: tip.x + (prevT.x * 0.574 + tipN.x * 0.819) * rTip,
      y: tip.y + (prevT.y * 0.574 + tipN.y * 0.819) * rTip,
      char: f % 2 === 0 ? "(" : "o",
    });
    points.push({
      x: tip.x + prevT.x * rTip,
      y: tip.y + prevT.y * rTip,
      char: directionalTipChar(prevT.x, prevT.y, f),
    });
    points.push({
      x: tip.x + (prevT.x * 0.574 - tipN.x * 0.819) * rTip,
      y: tip.y + (prevT.y * 0.574 - tipN.y * 0.819) * rTip,
      char: f % 2 === 0 ? ")" : "c",
    });

   
    const axis0 = lerp(kp[indices[0]], kp[indices[1]], 0.5);
    points.push({ x: axis0.x, y: axis0.y, char: ":" });
    points.push({ x: kp[indices[1]].x, y: kp[indices[1]].y, char: "+" });
    points.push({ x: kp[indices[2]].x, y: kp[indices[2]].y, char: "x" });
  }

 
  const across = normalize(kp[17].x - kp[5].x, kp[17].y - kp[5].y, 1, 0);
  const wristPinky = {
    x: kp[0].x + across.x * 0.28 * unit,
    y: kp[0].y + across.y * 0.28 * unit,
  };
  const wristThumb = {
    x: kp[0].x - across.x * 0.28 * unit,
    y: kp[0].y - across.y * 0.28 * unit,
  };
  const pinkyOut = {
    x: kp[17].x + across.x * 0.11 * unit,
    y: kp[17].y + across.y * 0.11 * unit,
  };
  const thumbHeelOut = {
    x: kp[1].x - across.x * 0.16 * unit,
    y: kp[1].y - across.y * 0.16 * unit,
  };

  
  const wristChars = ["=", "H", "_", "#"];
  [0, 0.333, 0.667, 1].forEach((t, idx) => {
    const p = lerp(wristThumb, wristPinky, t);
    points.push({ x: p.x, y: p.y, char: wristChars[idx] });
  });

  const pinkyEdgeDir = normalize(
    pinkyOut.x - wristPinky.x,
    pinkyOut.y - wristPinky.y,
  );
  [0.25, 0.5, 0.75, 1].forEach((t, idx) => {
    const p = lerp(wristPinky, pinkyOut, t);
    points.push({
      x: p.x,
      y: p.y,
      char: directionalChar(pinkyEdgeDir.x, pinkyEdgeDir.y, idx),
    });
  });

 
  const thumbEdgeDir = normalize(
    thumbHeelOut.x - wristThumb.x,
    thumbHeelOut.y - wristThumb.y,
  );
  const thumbMid = lerp(wristThumb, thumbHeelOut, 0.5);
  const thumbUpper = lerp(thumbHeelOut, kp[2], 0.5);
  points.push({
    x: thumbMid.x,
    y: thumbMid.y,
    char: directionalChar(thumbEdgeDir.x, thumbEdgeDir.y, 0),
  });
  points.push({
    x: thumbHeelOut.x,
    y: thumbHeelOut.y,
    char: directionalChar(thumbEdgeDir.x, thumbEdgeDir.y, 2),
  });
  points.push({
    x: thumbUpper.x,
    y: thumbUpper.y,
    char: directionalChar(kp[2].x - thumbHeelOut.x, kp[2].y - thumbHeelOut.y, 1),
  });

  
  const webPoints = [
    lerp(kp[2], kp[5], 0.35),
    lerp(kp[2], kp[5], 0.7),
    lerp(kp[5], kp[9], 0.5),
    lerp(kp[9], kp[13], 0.5),
    lerp(kp[13], kp[17], 0.5),
  ];
  const webChars = ["u", "Y", "V", "v", "U"];
  webPoints.forEach((p, idx) => {
    points.push({ x: p.x, y: p.y, char: webChars[idx] });
  });

 
  const knuckles = [kp[5], kp[9], kp[13], kp[17]];
  const knuckleChars = ["o", "O", "*", "#"];
  knuckles.forEach((k, idx) => {
    points.push({ x: k.x, y: k.y, char: knuckleChars[idx] });

    const pLow = lerp(kp[0], k, 0.35);
    const pHigh = lerp(kp[0], k, 0.68);
    const idxLow = points.length;
    const isBigLow = (idxLow + 1) % 3 === 0;
    points.push({
      x: pLow.x,
      y: pLow.y,
      char: isBigLow
        ? HAND_SHADE_BIG[idx % HAND_SHADE_BIG.length]
        : HAND_SHADE_SMALL[(idx * 3) % HAND_SHADE_SMALL.length],
    });

    const idxHigh = points.length;
    const isBigHigh = (idxHigh + 1) % 3 === 0;
    points.push({
      x: pHigh.x,
      y: pHigh.y,
      char: isBigHigh
        ? HAND_SHADE_BIG[(idx + 2) % HAND_SHADE_BIG.length]
        : HAND_SHADE_SMALL[(idx * 3 + 1) % HAND_SHADE_SMALL.length],
    });
  });

  const innerPalm = [
    lerp(lerp(kp[0], kp[5], 0.5), lerp(kp[0], kp[9], 0.5), 0.5),
    lerp(lerp(kp[0], kp[9], 0.5), lerp(kp[0], kp[13], 0.5), 0.5),
    lerp(lerp(kp[0], kp[13], 0.5), lerp(kp[0], kp[17], 0.5), 0.5),
    lerp(kp[1], kp[5], 0.5),
    {
      x: (kp[0].x + kp[1].x + kp[2].x + kp[5].x) / 4,
      y: (kp[0].y + kp[1].y + kp[2].y + kp[5].y) / 4,
    },
  ];
  innerPalm.forEach((p, idx) => {
    const slotIdx = points.length;
    const isBig = (slotIdx + 1) % 3 === 0;
    const pool = isBig ? HAND_SHADE_BIG : HAND_SHADE_SMALL;
    points.push({ x: p.x, y: p.y, char: pool[(idx * 5 + 2) % pool.length] });
  });

  return points;
}


function getAverageEAR(points) {
  const v1a = dist(points[160], points[144]);
  const v1b = dist(points[158], points[153]);
  const h1 = dist(points[33], points[133]);
  const ear1 = h1 > 0 ? (v1a + v1b) / (2 * h1) : 0.3;

  const v2a = dist(points[385], points[380]);
  const v2b = dist(points[387], points[373]);
  const h2 = dist(points[362], points[263]);
  const ear2 = h2 > 0 ? (v2a + v2b) / (2 * h2) : 0.3;

  return (ear1 + ear2) / 2;
}

function computeRippleIntensity(x, y, now, sheetH) {
  if (ripples.length === 0 || sheetH < 1) return 0;

  let intensity = 0;
  for (const ripple of ripples) {
    const elapsed = (now - ripple.startTime) / 1000;
    const progress = elapsed / WAVE_DURATION;
    if (progress < 0 || progress >= 1) continue;

    const d =
      Math.min(
        Math.hypot(x - ripple.left.x, y - ripple.left.y),
        Math.hypot(x - ripple.right.x, y - ripple.right.y),
      ) / sheetH;

    const fade = Math.max(0, 1 - Math.pow(progress, 2.2));
    const r1 = elapsed * WAVE_SPEED;
    const primary = Math.exp(-Math.pow((d - r1) / WAVE_WIDTH, 2));

    let echo = 0;
    if (elapsed > ECHO_DELAY) {
      const r2 = (elapsed - ECHO_DELAY) * WAVE_SPEED;
      echo =
        ECHO_STRENGTH *
        Math.exp(-Math.pow((d - r2) / (WAVE_WIDTH * 1.15), 2));
    }

    const wave = Math.max(primary, echo) * fade;
    if (wave > intensity) intensity = wave;
  }

  return intensity;
}


function updateLayerPoints(layer, points, now, proj, staticChars = null) {
  setLayerVisibility(layer, true);
  const { videoW, scale, offsetX, offsetY, sheetW, sheetH } = proj;
  const count = points.length;

  if (sheetH !== lastMeasuredSheetH) {
    measureFontSizes(layer);
    lastMeasuredSheetH = sheetH;
  }

  const xs = layer.xs;
  const ys = layer.ys;
  for (let i = 0; i < count; i++) {
    xs[i] = (videoW - points[i].x) * scale + offsetX;
    ys[i] = points[i].y * scale + offsetY;
  }

  const keptIndices = [];
  const keptRadii = [];
  const priority = layer.priorityOrder;
  const margin = bigFontPx;

  for (let pIdx = 0; pIdx < count; pIdx++) {
    const i = priority[pIdx];
    const x = xs[i];
    const y = ys[i];

    if (x < -margin || x > sheetW + margin || y < -margin || y > sheetH + margin) {
      if (layer.pointVisible[i]) {
        layer.pointVisible[i] = 0;
        layer.elements[i].style.opacity = "0";
      }
      continue;
    }

    const isBig = (i + 1) % 3 === 0;
    const r = (isBig ? bigFontPx : smallFontPx) * LETTER_SPACING;
    const factor = layer.pointVisible[i] ? HYSTERESIS_KEEP : HYSTERESIS_SHOW;

    let tooClose = false;
    for (let k = 0; k < keptIndices.length; k++) {
      const j = keptIndices[k];
      const dx = x - xs[j];
      const dy = y - ys[j];
      const minD = (r + keptRadii[k]) * factor;
      if (dx * dx + dy * dy < minD * minD) {
        tooClose = true;
        break;
      }
    }

    if (!tooClose) {
      keptIndices.push(i);
      keptRadii.push(r);

      const el = layer.elements[i];
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;

      const ch = staticChars ? staticChars[i] : points[i].char;
      if (ch && ch !== layer.lastChars[i]) {
        el.textContent = ch;
        layer.lastChars[i] = ch;
      }

      const rippleIntensity = computeRippleIntensity(x, y, now, sheetH);
      const combined = Math.min(
        1,
        smoothMouth + rippleIntensity * (1 - smoothMouth),
      );
      const weight =
        Math.round((WEIGHT_LIGHT + combined * (WEIGHT_BOLD - WEIGHT_LIGHT)) / 5) *
        5;

      if (weight !== layer.lastWeights[i]) {
        el.style.fontVariationSettings = `"ital" 0, "wdth" 0, "wght" ${weight}`;
        layer.lastWeights[i] = weight;
      }

      if (!layer.pointVisible[i]) {
        layer.pointVisible[i] = 1;
        el.style.opacity = "1";
      }
    } else if (layer.pointVisible[i]) {
      layer.pointVisible[i] = 0;
      layer.elements[i].style.opacity = "0";
    }
  }
}


function detectHands(videoW, videoH) {
  if (!handLandmarker || video.readyState < 2) return [];

  const ts = Math.max(Math.floor(performance.now()), lastHandTimestamp + 1);
  lastHandTimestamp = ts;

  const result = handLandmarker.detectForVideo(video, ts);
  if (!result || !result.landmarks || result.landmarks.length === 0) return [];

  const handedList = result.handedness || result.handednesses || [];

  return result.landmarks.map((landmarks, idx) => ({
    handedness:
      handedList[idx]?.[0]?.categoryName || (idx === 0 ? "Left" : "Right"),
    keypoints: landmarks.map((lm) => ({
      x: lm.x * videoW,
      y: lm.y * videoH,
    })),
  }));
}


function drawFace(points) {
  for (const [i, p] of points.entries()) {
    ctx.fillStyle = "red";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "white";
    ctx.font = "10px Helvetica";
    ctx.fillText(i, p.x + 5, p.y - 5);
  }

  ctx.fillStyle = "lime";
  ctx.beginPath();
  ctx.arc(points[1].x, points[1].y, 10, 0, Math.PI * 2);
  ctx.fill();
}

function drawHands(hands) {
  for (const hand of hands) {
    const kp = hand.keypoints;
    if (!kp || kp.length < 21 || !Number.isFinite(kp[0].x)) continue;

    const color = hand.handedness === "Right" ? "#ffe600" : "#00f0ff";

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(kp[a].x, kp[a].y);
      ctx.lineTo(kp[b].x, kp[b].y);
    }
    ctx.stroke();

    ctx.fillStyle = color;
    for (const p of kp) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

async function detect() {
  const faces = await faceDetector.estimateFaces(video, {
    flipHorizontal: false,
  });
  const now = performance.now();

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const sheetW = sheet.clientWidth;
  const sheetH = sheet.clientHeight;
  const videoW = canvas.width;
  const videoH = canvas.height;
  const scale = Math.max(sheetW / videoW, sheetH / videoH);
  const proj = {
    videoW,
    sheetW,
    sheetH,
    scale,
    offsetX: (sheetW - videoW * scale) / 2,
    offsetY: (sheetH - videoH * scale) / 2,
  };

  // 1. Viso
  if (faces.length > 0) {
    const facePoints = faces[0].keypoints;
    const faceHeight = dist(facePoints[10], facePoints[152]);

    if (faceHeight > 1) {
      const mouthGap = dist(facePoints[13], facePoints[14]) / faceHeight;
      const rawMouth = Math.min(
        Math.max((mouthGap - MOUTH_CLOSED) / (MOUTH_OPEN - MOUTH_CLOSED), 0),
        1,
      );
      smoothMouth += (rawMouth - smoothMouth) * MOUTH_SMOOTHING;

      const ear = getAverageEAR(facePoints);
      if (!eyesClosed && ear < BLINK_CLOSE_EAR) {
        eyesClosed = true;
        if (now - lastBlinkTime > BLINK_COOLDOWN_MS) {
          const leftVideo = {
            x: (facePoints[33].x + facePoints[133].x) / 2,
            y: (facePoints[33].y + facePoints[133].y) / 2,
          };
          const rightVideo = {
            x: (facePoints[362].x + facePoints[263].x) / 2,
            y: (facePoints[362].y + facePoints[263].y) / 2,
          };

          ripples.push({
            startTime: now,
            left: {
              x: (videoW - leftVideo.x) * proj.scale + proj.offsetX,
              y: leftVideo.y * proj.scale + proj.offsetY,
            },
            right: {
              x: (videoW - rightVideo.x) * proj.scale + proj.offsetX,
              y: rightVideo.y * proj.scale + proj.offsetY,
            },
          });
          lastBlinkTime = now;
        }
      } else if (eyesClosed && ear > BLINK_OPEN_EAR) {
        eyesClosed = false;
      }
    }

    if (!faceLayer || faceLayer.elements.length !== facePoints.length) {
      if (faceLayer) faceLayer.container.remove();
      faceGlyphs = buildFaceGlyphs(facePoints.length);
      faceLayer = createLetterLayer(
        facePoints.length,
        FACE_PRIORITY_GROUPS,
        faceGlyphs,
      );
    }

    ripples = ripples.filter((r) => (now - r.startTime) / 1000 < WAVE_DURATION);
    updateLayerPoints(faceLayer, facePoints, now, proj, faceGlyphs);
    drawFace(facePoints);
  } else {
    smoothMouth *= 0.85;
    ripples = ripples.filter((r) => (now - r.startTime) / 1000 < WAVE_DURATION);
    setLayerVisibility(faceLayer, false);
  }

  // 2. Mani
  const hands = detectHands(videoW, videoH);
  const assignedHands = [null, null];
  for (const hand of hands) {
    const preferred = hand.handedness === "Right" ? 1 : 0;
    if (!assignedHands[preferred]) {
      assignedHands[preferred] = hand;
    } else if (!assignedHands[1 - preferred]) {
      assignedHands[1 - preferred] = hand;
    }
  }

  for (let slot = 0; slot < 2; slot++) {
    const hand = assignedHands[slot];
    if (!hand) {
      setLayerVisibility(handLayers[slot], false);
      continue;
    }

    const handPoints = buildHandPoints(hand.keypoints);
    if (!handPoints) {
      setLayerVisibility(handLayers[slot], false);
      continue;
    }

    if (
      !handLayers[slot] ||
      handLayers[slot].elements.length !== handPoints.length
    ) {
      if (handLayers[slot]) handLayers[slot].container.remove();
      handLayers[slot] = createLetterLayer(
        handPoints.length,
        HAND_PRIORITY_GROUPS,
      );
    }

    updateLayerPoints(handLayers[slot], handPoints, now, proj);
  }

  drawHands(hands);
  requestAnimationFrame(detect);
}

async function initHandLandmarker() {
  const { FilesetResolver, HandLandmarker } = await import(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/vision_bundle.mjs"
  );
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm",
  );

  const modelUrl =
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

  try {
    return await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate: "GPU" },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.4,
      minHandPresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
  } catch (gpuError) {
    console.warn("HandLandmarker GPU non disponibile, passo a CPU:", gpuError);
    return await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate: "CPU" },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.4,
      minHandPresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
  }
}

async function start() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    video.srcObject = stream;

    await new Promise((resolve) => {
      if (video.readyState >= 2) {
        resolve();
      } else {
        video.addEventListener("loadeddata", resolve, { once: true });
      }
    });
    await video.play();

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    await tf.setBackend("webgl");
    await tf.ready();

    faceDetector = await faceLandmarksDetection.createDetector(
      faceLandmarksDetection.SupportedModels.MediaPipeFaceMesh,
      {
        runtime: "mediapipe",
        solutionPath:
          "https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh@0.4.1633559619",
        maxFaces: 1,
      },
    );

    try {
      handLandmarker = await initHandLandmarker();
    } catch (handError) {
      console.error("Errore caricamento mani:", handError);
    }

    detect();
  } catch (error) {
    console.error("Errore avvio:", error);
    italicEl.textContent = "Error: " + error.message;
  }
}

start();