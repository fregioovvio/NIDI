const video = document.getElementById("webcam");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");
const sheet = document.getElementById("sheet");
const testo = document.getElementById("testo");
const mouthEl = document.getElementById("mouthValue");
const noseEl = document.getElementById("noseValue");
const italicEl = document.getElementById("italicValue");
const weightEl = document.getElementById("weightValue");

let faceDetector;
let handDetector;

// scorrimento del testo
const VELOCITA = 0.5; // fogli al secondo; con il meno davanti scorre verso l'alto
const SOGLIA_BOCCA = 0.3; // più è bassa, meno serve aprire la bocca
let boccaAperta = false;
let velocita = 0;
let posizione = 0;
let ultimoTempo = performance.now();

// peso: da Thin (100) a Extra Bold (800) in base alla distanza tra i due pollici
const PESO_MIN = 100;
const PESO_MAX = 800;
const POLLICI_VICINI = 0.6; // distanza (in "palmi") a cui il peso è massimo
const POLLICI_LONTANI = 5; // distanza (in "palmi") a cui il peso è minimo
let pesoLiscio = PESO_MIN;
let italico = 0;

// tocco del naso
const SOGLIA_NASO = 0.6; // distanza dito-naso, in rapporto alla distanza tra gli occhi
const TENUTA_NASO = 150; // ms: evita che il colore sfarfalli se il tracking salta un frame
let ultimoTocco = -Infinity;

const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
];
const PUNTE_DITA = [4, 8, 12, 16, 20];

// la seconda copia della poesia serve per il giro infinito
testo.appendChild(testo.firstElementChild.cloneNode(true));

function scorri(tempo) {
  const secondi = Math.min(Math.max(tempo - ultimoTempo, 0) / 1000, 0.1);
  ultimoTempo = tempo;

  // parte e si ferma in modo morbido
  const obiettivo = boccaAperta ? VELOCITA : 0;
  velocita += (obiettivo - velocita) * 0.08;

  // posizione va da 0 a 1 e poi ricomincia: le copie sono identiche, il salto non si vede
  posizione = (posizione + velocita * secondi + 1) % 1;
  testo.style.transform = `translateY(${(posizione - 1) * sheet.clientHeight}px)`;

  requestAnimationFrame(scorri);
}

// trasforma un numero da un intervallo (a, b) a un altro (c, d), restando dentro c-d
function map(value, a, b, c, d) {
  const t = Math.min(Math.max((value - a) / (b - a), 0), 1);
  return c + t * (d - c);
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// disegna tutti i punti del viso in rosso e la punta del naso in verde
function drawFace(points) {
  ctx.fillStyle = "red";
  for (const p of points) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "lime";
  ctx.beginPath();
  // punta del naso (1) in verde
  ctx.arc(points[1].x, points[1].y, 10, 0, Math.PI * 2);
  ctx.fill();
}

// disegna la mano: ossa bianche, punti rossi, pollice (4) evidenziato in verde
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

  ctx.fillStyle = "red";
  for (const p of points) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "lime";
  ctx.beginPath();
  ctx.arc(points[4].x, points[4].y, 7, 0, Math.PI * 2);
  ctx.fill();
}

// la dimensione della mano (lunghezza del palmo): serve per rendere le distanze indipendenti dalla vicinanza
function handScale(points) {
  return Math.max(distance(points[0], points[9]), distance(points[5], points[17]) * 1.15);
}

async function detect() {
  const faces = await faceDetector.estimateFaces(video, { flipHorizontal: false });
  const hands = await handDetector.estimateHands(video, { flipHorizontal: false });
  const now = performance.now();

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  italicEl.textContent = "Italic: no face";
  mouthEl.textContent = "Bocca: no face";
  noseEl.textContent = "Naso: no face";
  boccaAperta = false;

  // ---- viso: italic (posizione orizzontale) e bocca (scorrimento) ----
  let nose = null;
  let eyeDistance = 0;

  for (const face of faces) {
    const points = face.keypoints;

    // la posizione orizzontale del viso: usiamo la punta del naso (1)
    nose = points[1];
    eyeDistance = distance(points[33], points[263]);

    // da 0 (a sinistra) a 1 (a destra) nel video; il video è specchiato,
    // quindi giriamo il valore per far coincidere sinistra e destra con quelle che vedi
    italico = map(nose.x, 0, canvas.width, 1, 0);

    // la bocca: distanza tra labbro superiore (13) e inferiore (14),
    // divisa per la larghezza della bocca (61 e 291), così non dipende dalla vicinanza
    const height = distance(points[13], points[14]);
    const width = distance(points[61], points[291]);
    boccaAperta = height / width > SOGLIA_BOCCA;
    mouthEl.textContent = "Bocca: " + (boccaAperta ? "aperta" : "chiusa") + " (" + (height / width).toFixed(2) + ")";
    italicEl.textContent = "Italic: " + italico.toFixed(2);

    drawFace(points);
  }

  // ---- mani: tocco del naso e distanza tra i pollici ----
  for (const hand of hands) {
    drawHand(hand.keypoints);

    // se una punta di dito è vicina alla punta del naso, inverti i colori
    if (nose) {
      for (const i of PUNTE_DITA) {
        if (distance(hand.keypoints[i], nose) < eyeDistance * SOGLIA_NASO) {
          ultimoTocco = now;
        }
      }
    }
  }

  const invertito = now - ultimoTocco < TENUTA_NASO;
  sheet.classList.toggle("invertito", invertito);
  if (nose) noseEl.textContent = "Naso: " + (invertito ? "toccato" : "libero");

  // più i due pollici (4) si avvicinano, più il testo è bold
  if (hands.length >= 2) {
    const a = hands[0].keypoints;
    const b = hands[1].keypoints;
    // distanza tra i pollici divisa per la dimensione media delle mani
    const ratio = distance(a[4], b[4]) / ((handScale(a) + handScale(b)) / 2);
    const target = map(ratio, POLLICI_VICINI, POLLICI_LONTANI, PESO_MAX, PESO_MIN);
    pesoLiscio += (target - pesoLiscio) * 0.3;
    weightEl.textContent = "Weight: " + Math.round(pesoLiscio) + " (" + ratio.toFixed(2) + ")";
  } else {
    weightEl.textContent = "Weight: " + Math.round(pesoLiscio) + " (servono due mani)";
  }

  testo.style.fontVariationSettings = `"ital" ${italico}, "wdth" 62, "wght" ${pesoLiscio}`;

  requestAnimationFrame(detect);
}

async function start() {
  try {
    await tf.setBackend("webgl");
    await tf.ready();

    faceDetector = await faceLandmarksDetection.createDetector(
      faceLandmarksDetection.SupportedModels.MediaPipeFaceMesh,
      {
        runtime: "mediapipe",
        solutionPath: "https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh",
        maxFaces: 1,
      },
    );

    handDetector = await handPoseDetection.createDetector(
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
    italicEl.textContent = "Error: " + error.message;
    console.error(error);
  }
}

requestAnimationFrame(scorri);
start();
