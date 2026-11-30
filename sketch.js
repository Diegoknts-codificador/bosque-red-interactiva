let camara;
let fondoRef = null;
let prevGrid = null;
let calibrando = 20;

// Red neuronal fina que inicia en cero y crece con cada pulsación
let nodosRed = [];
let maxNodos = 320;
let pulsoCrecimientoRed = 0;

// Sub-grupos de nodos que insinúan aves en vuelo sin perder la red
let avesEnRed = [];
let maxAvesEnRed = 6;

// Ondas expansivas visuales al disparar notas
let ondasSonoras = [];

// Esporas / partículas flotantes de atmósfera
let esporasBosque = [];
const maxEsporas = 55;

// Historial breve de estelas para las manos
let estelaIzq = [];
let estelaDer = [];
const maxEstela = 14;

let rectOjosSuave = null;
let ultimoVideoTime = -1;

// Palabras aleatorias acordes al concepto de la obra dentro de la ventana de ojos
const PALABRAS_CONCEPTO = [
  'raíz', 'bosque', 'sinapsis', 'vuelo', 'niebla',
  'bandada', 'aliento', 'micelio', 'eco', 'savia',
  'umbral', 'viento', 'mirada', 'tejido', 'ramas'
];
let palabraOjoActual = 'raíz';
let timerPalabraOjo = 90;
let alfaPalabraOjo = 0;

// Estado de manos + puntos de marca (palma y yemas)
let manoIzq = null;
let manoDer = null;

// Posición suavizada del cuerpo
let cuerpoXSuave = 0.5;
let cuerpoYSuave = 0.5;

const VW = 160;
const VH = 120;
const UMBRAL_SILUETA = 15;
const UMBRAL_MOV = 2.0;

const ANGULO_AUREO = Math.PI * (3 - Math.sqrt(5));

// --- AUDIO AMBIENT DE BOSQUE + ARMONÍA LIDIA SUTIL EN PALMA + PULSACIÓN MÁGICA EN DEDOS (3 OCTAVAS) ---
let audioCtx = null;
let masterGain = null;
let panner = null;

let filtroViento = null;
let gainViento = null;
let gainBase = null;
let filtroAve = null;
let gainAve = null;

// Armonía mágica sutil controlada por el movimiento de las palmas
let oscArmonia1 = null;
let oscArmonia2 = null;
let filtroArmonia = null;
let gainArmonia = null;
let ultimoVoicingIdx = -1;

// Bus melódico con mucho delay y reverb para las yemas
let busPenta = null;

// Escala de Sol Lidio en 3 octavas (G - A - B - C# - D - E - F#)
const ESCALA_MAGICA_3_OCT = [
  196.00, 220.00, 246.94, 277.18, 293.66, 329.63, 369.99,
  392.00, 440.00, 493.88, 554.37, 587.33, 659.25, 739.99,
  783.99, 880.00, 987.77, 1108.73, 1174.66, 1318.51, 1479.98
];

const MOTIVOS_MAGICOS = [
  [0, 2, 4, 9, 11],
  [7, 9, 11, 13, 14],
  [14, 12, 11, 9, 7],
  [4, 9, 12, 16, 14],
  [2, 6, 9, 11, 16]
];

const VOICINGS_LIDIOS = [
  [196.00, 293.66],
  [220.00, 329.63],
  [246.94, 369.99],
  [293.66, 440.00],
  [196.00, 329.63],
  [220.00, 369.99]
];

let motivoActualIdx = 0;
let pasoMotivoIdx = 0;
let ultimaNotaIdx = 9;
let cooldownPulsacion = 0;

let audioOn = false;
let cooldownAve = 65;
let faseBosque = 0;
let tonoAtmosferaBase = 156;

function setup() {
  createCanvas(960, 720);
  pixelDensity(1);
  colorMode(HSB, 360, 100, 100, 100);
  background(0, 0, 2);

  const btnAudio = document.getElementById('btn-audio');
  const btnFondo = document.getElementById('btn-fondo');
  const btnLimpiar = document.getElementById('btn-limpiar');

  if (btnAudio) btnAudio.addEventListener('click', toggleAudio);
  if (btnFondo) btnFondo.addEventListener('click', calibrarFondo);
  if (btnLimpiar) btnLimpiar.addEventListener('click', limpiarTejido);

  camara = createCapture(VIDEO, () => {
    if (window.initVisionModels) {
      window.initVisionModels();
    }
  });
  camara.size(VW, VH);
  camara.hide();

  prevGrid = new Array(VW * VH).fill(0);
  inicializarEsporas();
}

function inicializarEsporas() {
  esporasBosque = [];
  for (let i = 0; i < maxEsporas; i++) {
    esporasBosque.push({
      x: random(width),
      y: random(height),
      tam: random(1.1, 2.7),
      fase: random(TWO_PI),
      deriva: random(0.4, 1.3),
      tonoOffset: random(-18, 22)
    });
  }
}

function draw() {
  background(0, 0, 2);

  let lista = camara && camara.elt && camara.elt.readyState >= 2;
  if (lista) {
    camara.loadPixels();
    lista = camara.pixels && camara.pixels.length >= VW * VH * 4;
  }

  if (!lista) {
    setEstado('Esperando señal de cámara...');
    return;
  }

  if (calibrando > 0) {
    capturarFondo();
    calibrando--;
    setEstado('Calibrando fondo... mantén el encuadre libre un momento');
    return;
  }

  const analisis = analizarCuadro();

  // Ciclo lento de atmósfera: verde bosque -> niebla azulada -> destello cálido
  let cicloLento = 0.5 + 0.5 * sin(frameCount * 0.0012);
  tonoAtmosferaBase = lerp(148, 198, cicloLento);
  if (sin(frameCount * 0.0007) > 0.72) {
    tonoAtmosferaBase = lerp(tonoAtmosferaBase, 52, 0.04);
  }

  if (analisis.hayCuerpo) {
    cuerpoXSuave = lerp(cuerpoXSuave, analisis.cuerpoNormX, 0.14);
    cuerpoYSuave = lerp(cuerpoYSuave, analisis.cuerpoNormY, 0.14);
  }

  // 1. Detectar ojos y manos (MediaPipe)
  procesarVisionMediaPipe(analisis);

  // 2. Esporas de fondo sensibles al viento y a la quietud
  actualizarYDibujarEsporas(analisis.energia);

  // 3. Silueta del cuerpo en negro puro (#000000)
  dibujarSiluetaNegra(analisis.silueta);

  // 4. Expandir la red desde cero a partir de cada pulsación
  expandirRedDesdePulsacion(analisis);

  // 5. Actualizar y dibujar la red abierta, figuras de aves integradas y respuesta a manos
  actualizarYDibujarRedPantalla(analisis.silueta, analisis.energia);

  // 6. Ondas expansivas al disparar notas
  actualizarYDibujarOndasSonoras();

  // 7. Puente de resonancia entre ambas manos
  dibujarPuenteEntreManos();

  // 8. Estelas, marcas y aura de las manos
  actualizarEstelasManos();
  dibujarEstelasManos();
  dibujarMarcasManos();

  // 9. Ventana de ojos + filamentos sutiles de mirada hacia la red
  if (rectOjosSuave) {
    dibujarFilamentosMirada(rectOjosSuave);
    actualizarPalabraOjo(analisis.energia);
    dibujarVentanaOjos(rectOjosSuave);
  }

  // 10. Sonido: bosque + armonía mágica sutil en palmas + notas aleatorias 3 octavas en dedos
  try {
    detectarPulsacionDedosYMelodia(analisis);
    actualizarBosqueYArmoniaPalmas(analisis.energia, cuerpoXSuave, cuerpoYSuave);
  } catch (e) {}

  let infoManos = `${manoIzq && manoIzq.activa ? 'Mano Izq ●' : 'Mano Izq ○'} · ${manoDer && manoDer.activa ? 'Mano Der ●' : 'Mano Der ○'}`;
  setEstado(
    `Red: ${nodosRed.length}/${maxNodos} · Aves: ${avesEnRed.length} · ${infoManos} · Bosque: ${audioOn ? 'ON' : 'OFF (M)'}`
  );
}

function setEstado(txt) {
  const el = document.getElementById('estado');
  if (el && el.textContent !== txt) el.textContent = txt;
}

function calibrarFondo() {
  calibrando = 20;
  fondoRef = null;
}

function limpiarTejido() {
  nodosRed = [];
  avesEnRed = [];
  ondasSonoras = [];
  estelaIzq = [];
  estelaDer = [];
  pulsoCrecimientoRed = 0;
  background(0, 0, 2);
}

function capturarFondo() {
  if (!fondoRef) fondoRef = new Array(VW * VH).fill(0);
  for (let i = 0; i < VW * VH; i++) {
    let idx = i * 4;
    let lum = 0.299 * camara.pixels[idx] + 0.587 * camara.pixels[idx + 1] + 0.114 * camara.pixels[idx + 2];
    fondoRef[i] = lerp(fondoRef[i], lum, 0.35);
    prevGrid[i] = lum;
  }
}

function analizarCuadro() {
  let raw = new Array(VW * VH).fill(false);
  let movMag = new Array(VW * VH).fill(0);

  for (let i = 0; i < VW * VH; i++) {
    let idx = i * 4;
    let lum = 0.299 * camara.pixels[idx] + 0.587 * camara.pixels[idx + 1] + 0.114 * camara.pixels[idx + 2];
    raw[i] = abs(lum - fondoRef[i]) > UMBRAL_SILUETA;

    let diff = abs(lum - prevGrid[i]);
    movMag[i] = diff > UMBRAL_MOV ? diff : 0;
    prevGrid[i] = lum;
  }

  let silueta = new Array(VW * VH).fill(false);
  let sumX = 0, sumY = 0, minY = VH, countSil = 0;

  for (let y = 1; y < VH - 1; y++) {
    for (let x = 1; x < VW - 1; x++) {
      let i = y * VW + x;
      let vecinos = (raw[i - 1] ? 1 : 0) + (raw[i + 1] ? 1 : 0) + (raw[i - VW] ? 1 : 0) + (raw[i + VW] ? 1 : 0);
      if (raw[i] && vecinos >= 2) {
        silueta[i] = true;
        sumX += x;
        sumY += y;
        if (y < minY) minY = y;
        countSil++;
      }
    }
  }

  let contorno = [];
  for (let y = 2; y < VH - 2; y += 2) {
    for (let x = 2; x < VW - 2; x += 2) {
      let i = y * VW + x;
      if (!silueta[i] && (silueta[i - 1] || silueta[i + 1] || silueta[i - VW] || silueta[i + VW])) {
        contorno.push({
          x: map(x, VW - 1, 0, 0, width),
          y: map(y, 0, VH - 1, 0, height)
        });
      }
    }
  }

  let sumaMov = 0;
  for (let i = 0; i < VW * VH; i++) {
    sumaMov += movMag[i];
  }

  let hayCuerpo = countSil > 25;
  let cxGrid = hayCuerpo ? sumX / countSil : VW * 0.5;
  let cyGrid = hayCuerpo ? sumY / countSil : VH * 0.5;

  return {
    silueta,
    contorno,
    energia: sumaMov / (VW * VH),
    hayCuerpo,
    cuerpoNormX: 1 - cxGrid / (VW - 1),
    cuerpoNormY: cyGrid / (VH - 1),
    centroX: map(cxGrid, VW - 1, 0, 0, width),
    centroY: map(cyGrid, 0, VH - 1, 0, height),
    minY,
    cxGrid
  };
}

function extraerMarcasMano(pts) {
  const indices = [9, 4, 8, 12, 16, 20];
  let marcas = [];
  for (const idx of indices) {
    if (!pts[idx]) continue;
    marcas.push({
      x: (1 - pts[idx].x) * width,
      y: pts[idx].y * height
    });
  }
  return marcas;
}

function suavizarMano(prevMano, nuevaDeteccion) {
  if (nuevaDeteccion) {
    if (!prevMano) {
      return {
        ...nuevaDeteccion,
        vx: 0,
        vy: 0,
        prevMarcas: nuevaDeteccion.marcas.map(m => ({ ...m })),
        activa: true
      };
    }
    let nxSuave = lerp(prevMano.x, nuevaDeteccion.x, 0.36);
    let nySuave = lerp(prevMano.y, nuevaDeteccion.y, 0.36);
    let vxInst = constrain(nxSuave - prevMano.x, -36, 36);
    let vyInst = constrain(nySuave - prevMano.y, -36, 36);

    let prevMarcasCopia = (prevMano.marcas || []).map(m => ({ ...m }));
    let marcasSuaves = nuevaDeteccion.marcas.map((m, idx) => {
      let anterior = prevMano.marcas && prevMano.marcas[idx] ? prevMano.marcas[idx] : m;
      return {
        x: lerp(anterior.x, m.x, 0.4),
        y: lerp(anterior.y, m.y, 0.4)
      };
    });

    return {
      x: nxSuave,
      y: nySuave,
      vx: lerp(prevMano.vx || 0, vxInst, 0.5),
      vy: lerp(prevMano.vy || 0, vyInst, 0.5),
      normX: lerp(prevMano.normX, nuevaDeteccion.normX, 0.36),
      normY: lerp(prevMano.normY, nuevaDeteccion.normY, 0.36),
      marcas: marcasSuaves,
      prevMarcas: prevMarcasCopia,
      activa: true
    };
  }
  if (prevMano) {
    return { ...prevMano, vx: 0, vy: 0, activa: false };
  }
  return null;
}

function procesarVisionMediaPipe(analisis) {
  const videoEl = camara.elt;
  const tiempoNuevo = videoEl.currentTime !== ultimoVideoTime;
  if (tiempoNuevo) ultimoVideoTime = videoEl.currentTime;

  let objOjos = null;
  if (window.faceLandmarker && tiempoNuevo) {
    try {
      const resFace = window.faceLandmarker.detectForVideo(videoEl, performance.now());
      if (resFace && resFace.faceLandmarks && resFace.faceLandmarks.length > 0) {
        const lm = resFace.faceLandmarks[0];
        const idxOjos = [33, 133, 159, 145, 362, 263, 386, 374];
        let minX = 1, maxX = 0, minY = 1, maxY = 0;
        for (const k of idxOjos) {
          const p = lm[k];
          if (!p) continue;
          const mx = 1 - p.x;
          if (mx < minX) minX = mx;
          if (mx > maxX) maxX = mx;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        const ancho = max(0.06, maxX - minX);
        const alto = max(0.02, maxY - minY);
        objOjos = {
          x: ((minX + maxX) * 0.5) * width,
          y: ((minY + maxY) * 0.5) * height,
          w: constrain(ancho * width * 1.55, 125, 290),
          h: constrain(alto * height * 3.1, 48, 98)
        };
      }
    } catch (e) {}
  }

  if (!objOjos && analisis.hayCuerpo) {
    objOjos = {
      x: map(analisis.cxGrid, VW - 1, 0, 0, width),
      y: map(analisis.minY + 12, 0, VH - 1, 0, height),
      w: 165,
      h: 54
    };
  }

  if (objOjos) {
    if (!rectOjosSuave) {
      rectOjosSuave = { ...objOjos };
    } else {
      rectOjosSuave.x = lerp(rectOjosSuave.x, objOjos.x, 0.25);
      rectOjosSuave.y = lerp(rectOjosSuave.y, objOjos.y, 0.25);
      rectOjosSuave.w = lerp(rectOjosSuave.w, objOjos.w, 0.2);
      rectOjosSuave.h = lerp(rectOjosSuave.h, objOjos.h, 0.2);
    }
  } else {
    rectOjosSuave = null;
  }

  if (window.handLandmarker && tiempoNuevo) {
    try {
      const resHands = window.handLandmarker.detectForVideo(videoEl, performance.now());
      let detectadaIzq = null;
      let detectadaDer = null;

      if (resHands && resHands.landmarks && resHands.landmarks.length > 0) {
        for (let h = 0; h < resHands.landmarks.length; h++) {
          const pts = resHands.landmarks[h];
          const mx = 1 - (pts[0].x + pts[9].x) * 0.5;
          const my = (pts[0].y + pts[9].y) * 0.5;
          const px = mx * width;
          const py = my * height;
          const marcas = extraerMarcasMano(pts);

          if (mx < 0.5) {
            detectadaIzq = { x: px, y: py, normX: mx, normY: my, marcas };
          } else {
            detectadaDer = { x: px, y: py, normX: mx, normY: my, marcas };
          }
        }
      }

      manoIzq = suavizarMano(manoIzq, detectadaIzq);
      manoDer = suavizarMano(manoDer, detectadaDer);
    } catch (e) {}
  }
}

function actualizarYDibujarEsporas(energia) {
  let quietud = 1 - constrain(energia / 2.5, 0, 1);
  let vientoX = cos(frameCount * 0.008) * (0.35 + constrain(energia * 0.15, 0, 0.9));

  for (let i = 0; i < esporasBosque.length; i++) {
    let sp = esporasBosque[i];
    sp.fase += 0.018;
    sp.x += vientoX * sp.deriva + sin(sp.fase) * 0.25;
    sp.y += cos(sp.fase * 0.8) * 0.22 - 0.12;

    if (sp.x < -10) sp.x = width + 10;
    if (sp.x > width + 10) sp.x = -10;
    if (sp.y < -10) sp.y = height + 10;
    if (sp.y > height + 10) sp.y = -10;

    let alfa = lerp(14, 34, quietud) * (0.6 + 0.4 * sin(sp.fase * 1.6));
    let tono = (tonoAtmosferaBase + sp.tonoOffset + 360) % 360;
    noStroke();
    fill(tono, 42, 96, alfa);
    ellipse(sp.x, sp.y, sp.tam, sp.tam);
  }
}

function dibujarSiluetaNegra(silueta) {
  let cw = width / VW;
  let ch = height / VH;
  noStroke();
  fill(0, 0, 0, 100);
  for (let y = 0; y < VH; y += 2) {
    let sy = map(y, 0, VH - 1, 0, height);
    for (let x = 0; x < VW; x += 2) {
      if (silueta[y * VW + x]) {
        let sx = map(x, VW - 1, 0, 0, width);
        rect(sx - cw, sy - ch, cw * 2.1, ch * 2.1);
      }
    }
  }
}

function crearOndaSonora(x, y, tono, intensidad) {
  ondasSonoras.push({
    x,
    y,
    radio: 8,
    radioMax: map(intensidad, 9, 28, 85, 175),
    tono,
    alfa: 58
  });
  if (ondasSonoras.length > 24) ondasSonoras.shift();
}

function actualizarYDibujarOndasSonoras() {
  for (let i = ondasSonoras.length - 1; i >= 0; i--) {
    let o = ondasSonoras[i];
    o.radio = lerp(o.radio, o.radioMax, 0.085);
    o.alfa *= 0.935;

    noFill();
    stroke(o.tono, 55, 98, o.alfa);
    strokeWeight(0.85);
    ellipse(o.x, o.y, o.radio * 2, o.radio * 2);

    if (o.alfa < 1.5 || o.radio >= o.radioMax - 1) {
      ondasSonoras.splice(i, 1);
    }
  }
}

function actualizarEstelasManos() {
  if (manoIzq && manoIzq.activa) {
    estelaIzq.push({ x: manoIzq.x, y: manoIzq.y, tono: 162 });
    if (estelaIzq.length > maxEstela) estelaIzq.shift();
  } else if (estelaIzq.length > 0) {
    estelaIzq.shift();
  }

  if (manoDer && manoDer.activa) {
    estelaDer.push({ x: manoDer.x, y: manoDer.y, tono: 48 });
    if (estelaDer.length > maxEstela) estelaDer.shift();
  } else if (estelaDer.length > 0) {
    estelaDer.shift();
  }
}

function dibujarEstelasManos() {
  const estelas = [estelaIzq, estelaDer];
  for (const arr of estelas) {
    if (arr.length < 2) continue;
    noFill();
    for (let i = 1; i < arr.length; i++) {
      let p0 = arr[i - 1];
      let p1 = arr[i];
      let progreso = i / arr.length;
      stroke(p1.tono, 55, 98, progreso * 34);
      strokeWeight(progreso * 1.4);
      line(p0.x, p0.y, p1.x, p1.y);
    }
  }
}

function dibujarPuenteEntreManos() {
  if (!manoIzq || !manoIzq.activa || !manoDer || !manoDer.activa) return;

  let d = dist(manoIzq.x, manoIzq.y, manoDer.x, manoDer.y);
  if (d > 560) return;

  let tension = map(d, 60, 560, 26, 72);
  let mx = (manoIzq.x + manoDer.x) * 0.5;
  let my = (manoIzq.y + manoDer.y) * 0.5 - sin(frameCount * 0.04) * tension;
  let alfa = map(d, 60, 560, 48, 12);

  noFill();
  stroke(tonoAtmosferaBase, 48, 98, alfa);
  strokeWeight(0.8);
  beginShape();
  curveVertex(manoIzq.x, manoIzq.y);
  curveVertex(manoIzq.x, manoIzq.y);
  curveVertex(mx, my);
  curveVertex(manoDer.x, manoDer.y);
  curveVertex(manoDer.x, manoDer.y);
  endShape();

  // Segundo hilo más fino con leve desfase
  let my2 = (manoIzq.y + manoDer.y) * 0.5 + cos(frameCount * 0.032) * (tension * 0.65);
  stroke(48, 52, 100, alfa * 0.65);
  strokeWeight(0.45);
  beginShape();
  curveVertex(manoIzq.x, manoIzq.y);
  curveVertex(manoIzq.x, manoIzq.y);
  curveVertex(mx, my2);
  curveVertex(manoDer.x, manoDer.y);
  curveVertex(manoDer.x, manoDer.y);
  endShape();
}

function dibujarFilamentosMirada(r) {
  let conectados = 0;
  for (let i = 0; i < nodosRed.length && conectados < 4; i++) {
    let nd = nodosRed[i];
    let d = dist(r.x, r.y, nd.pos.x, nd.pos.y);
    if (d < 270) {
      let alfa = map(d, 0, 270, 24, 3);
      noFill();
      stroke(tonoAtmosferaBase, 45, 96, alfa);
      strokeWeight(0.45);
      let cx = (r.x + nd.pos.x) * 0.5 + sin(frameCount * 0.02 + i) * 14;
      let cy = (r.y + nd.pos.y) * 0.5 + cos(frameCount * 0.02 + i) * 14;
      beginShape();
      curveVertex(r.x, r.y);
      curveVertex(r.x, r.y);
      curveVertex(cx, cy);
      curveVertex(nd.pos.x, nd.pos.y);
      curveVertex(nd.pos.x, nd.pos.y);
      endShape();
      conectados++;
    }
  }
}

function actualizarPalabraOjo(energia) {
  timerPalabraOjo -= 1 + constrain(energia * 0.4, 0, 1.5);
  if (timerPalabraOjo <= 0) {
    let candidatas = PALABRAS_CONCEPTO.filter(p => p !== palabraOjoActual);
    palabraOjoActual = random(candidatas);
    timerPalabraOjo = floor(random(80, 150));
    alfaPalabraOjo = 0;
  }
  alfaPalabraOjo = lerp(alfaPalabraOjo, 96, 0.1);
}

function dibujarVentanaOjos(r) {
  let cols = 30;
  let rows = 10;
  let dw = r.w / cols;
  let dh = r.h / rows;

  push();
  translate(r.x, r.y);
  noFill();
  stroke(148, 55, 96, 85);
  strokeWeight(1.1);
  rectMode(CENTER);
  rect(0, 0, r.w + 4, r.h + 4);

  noStroke();
  for (let iy = 0; iy < rows; iy++) {
    let ly = -r.h * 0.5 + (iy + 0.5) * dh;
    let vy = constrain(floor(map(r.y + ly, 0, height, 0, VH - 1)), 0, VH - 1);
    for (let ix = 0; ix < cols; ix++) {
      let lx = -r.w * 0.5 + (ix + 0.5) * dw;
      let vx = constrain(floor(map(r.x + lx, 0, width, VW - 1, 0)), 0, VW - 1);
      let idx = (vy * VW + vx) * 4;
      fill(camara.pixels[idx], camara.pixels[idx + 1], camara.pixels[idx + 2], 245);
      rect(lx, ly, dw * 1.05, dh * 1.05);
    }
  }

  let tamLetra = constrain(r.h * 0.54, 18, 30);
  let yPalabra = r.h * 0.14;

  noStroke();
  fill(0, 0, 0, 62);
  rect(0, yPalabra, r.w * 0.96, tamLetra * 1.25, 6);

  textAlign(CENTER, CENTER);
  textStyle(BOLD);
  textSize(tamLetra);

  fill(0, 0, 0, alfaPalabraOjo * 0.9);
  text(palabraOjoActual, 1.5, yPalabra + 1.5);

  fill(52, 24, 100, alfaPalabraOjo);
  text(palabraOjoActual, 0, yPalabra);
  textStyle(NORMAL);
  pop();
}

function dibujarMarcasManos() {
  const manos = [
    { m: manoIzq, tono: 162 },
    { m: manoDer, tono: 48 }
  ];

  for (const item of manos) {
    const m = item.m;
    if (!m || !m.activa) continue;

    let velMano = dist(0, 0, m.vx || 0, m.vy || 0);
    let radioAura = map(m.normY, 1, 0, 24, 64) + constrain(velMano * 1.4, 0, 26);
    noFill();
    stroke(item.tono, 60, 96, 45);
    strokeWeight(0.85);
    ellipse(m.x, m.y, radioAura * 2, radioAura * 2);

    if (m.marcas && m.marcas.length > 0) {
      let palma = m.marcas[0];
      for (let i = 1; i < m.marcas.length; i++) {
        let yema = m.marcas[i];
        stroke(item.tono, 55, 95, 42);
        strokeWeight(0.6);
        line(palma.x, palma.y, yema.x, yema.y);
      }
      for (let i = 0; i < m.marcas.length; i++) {
        let pt = m.marcas[i];
        noFill();
        stroke(item.tono, 65, 100, 85);
        strokeWeight(1.0);
        ellipse(pt.x, pt.y, i === 0 ? 10 : 7, i === 0 ? 10 : 7);

        noStroke();
        fill(item.tono, 40, 100, 95);
        ellipse(pt.x, pt.y, 2.6, 2.6);
      }
    }
  }
}

function estaEnSilueta(x, y, silueta) {
  let gx = constrain(floor(map(x, 0, width, VW - 1, 0)), 0, VW - 1);
  let gy = constrain(floor(map(y, 0, height, 0, VH - 1)), 0, VH - 1);
  return silueta[gy * VW + gx];
}

function activarCrecimientoRedPorPulsacion(x, y, intensidad, tono) {
  pulsoCrecimientoRed = min(14, pulsoCrecimientoRed + constrain(map(intensidad, 9, 28, 3.5, 7.5), 3.5, 7.5));

  let brotes = floor(constrain(map(intensidad, 9, 28, 3, 6), 3, 6));
  for (let b = 0; b < brotes; b++) {
    if (nodosRed.length >= maxNodos) break;

    let padreIdx = -1;
    let origenX = x;
    let origenY = y;

    if (nodosRed.length > 0) {
      let mejorD = Infinity;
      for (let i = 0; i < nodosRed.length; i++) {
        let d = dist(x, y, nodosRed[i].pos.x, nodosRed[i].pos.y);
        if (d < mejorD) {
          mejorD = d;
          padreIdx = i;
        }
      }
      if (padreIdx >= 0 && mejorD < 220) {
        origenX = nodosRed[padreIdx].pos.x;
        origenY = nodosRed[padreIdx].pos.y;
      } else {
        padreIdx = -1;
      }
    }

    let ang = atan2(y - height * 0.5, x - width * 0.5) + b * ANGULO_AUREO + random(-0.6, 0.6);
    let paso = random(48, 98);
    let nx = constrain(origenX + cos(ang) * paso, 24, width - 24);
    let ny = constrain(origenY + sin(ang) * paso, 24, height - 24);

    nodosRed.push({
      pos: createVector(nx, ny),
      vel: createVector(cos(ang) * 1.1, sin(ang) * 1.1),
      padreIdx,
      edad: 0,
      vidaMax: floor(random(620, 960)),
      tono,
      semilla: random(1000)
    });
  }
}

function expandirRedDesdePulsacion(analisis) {
  if (pulsoCrecimientoRed <= 0) return;

  let cantidad = pulsoCrecimientoRed > 5 ? 3 : 2;
  pulsoCrecimientoRed = max(0, pulsoCrecimientoRed - 0.65);

  let tieneManoIzq = manoIzq && manoIzq.activa;
  let tieneManoDer = manoDer && manoDer.activa;

  for (let n = 0; n < cantidad; n++) {
    if (nodosRed.length >= maxNodos) break;

    let padreIdx = nodosRed.length > 0 ? floor(random(nodosRed.length)) : -1;
    let candX = 0;
    let candY = 0;
    let tono = (tonoAtmosferaBase + random(-14, 16) + 360) % 360;

    if (padreIdx >= 0) {
      let padre = nodosRed[padreIdx];
      let ang = atan2(padre.pos.y - height * 0.5, padre.pos.x - width * 0.5);
      ang += (nodosRed.length % 2 === 0 ? 1 : -1) * ANGULO_AUREO + random(-0.75, 0.75);
      let paso = random(56, 118);

      candX = padre.pos.x + cos(ang) * paso;
      candY = padre.pos.y + sin(ang) * paso;

      if ((tieneManoIzq || tieneManoDer) && random() < 0.35) {
        let mObj = tieneManoDer && (!tieneManoIzq || random() < 0.5) ? manoDer : manoIzq;
        let angMano = atan2(mObj.y - padre.pos.y, mObj.x - padre.pos.x) + random(-0.6, 0.6);
        candX = padre.pos.x + cos(angMano) * random(52, 96);
        candY = padre.pos.y + sin(angMano) * random(52, 96);
        tono = mObj === manoDer ? 48 : 162;
      } else {
        tono = lerp(padre.tono, tonoAtmosferaBase + random(-12, 12), 0.25);
      }

      if (candX < 24 || candX > width - 24) candX = random(36, width - 36);
      if (candY < 24 || candY > height - 24) candY = random(36, height - 36);
    } else {
      candX = random(60, width - 60);
      candY = random(60, height - 60);
    }

    if (!estaEnSilueta(candX, candY, analisis.silueta)) {
      let angVel = random(TWO_PI);
      nodosRed.push({
        pos: createVector(candX, candY),
        vel: createVector(cos(angVel) * 0.9, sin(angVel) * 0.9),
        padreIdx,
        edad: 0,
        vidaMax: floor(random(620, 960)),
        tono,
        semilla: random(1000)
      });
    }
  }
}

function actualizarGruposAvesEnRed(energia) {
  if (nodosRed.length < 18) return;

  if (avesEnRed.length < maxAvesEnRed && frameCount % 45 === 0) {
    let idxCentro = floor(random(nodosRed.length));
    let centro = nodosRed[idxCentro];
    let ang = atan2(centro.vel.y, centro.vel.x) || random(TWO_PI);

    avesEnRed.push({
      pos: centro.pos.copy(),
      vel: createVector(cos(ang) * 1.4, sin(ang) * 1.4),
      angulo: ang,
      faseAleteo: random(TWO_PI),
      envergadura: random(38, 62),
      tono: centro.tono,
      edad: 0,
      vidaMax: floor(random(340, 620))
    });
  }

  for (let i = avesEnRed.length - 1; i >= 0; i--) {
    let av = avesEnRed[i];
    av.edad++;

    let angCampo = noise(av.pos.x * 0.003, av.pos.y * 0.003, frameCount * 0.005 + i) * TWO_PI * 2.0;
    let dx = cos(angCampo) * 0.5;
    let dy = sin(angCampo) * 0.5;

    for (const mObj of [manoIzq, manoDer]) {
      if (!mObj || !mObj.activa) continue;
      let dmx = mObj.x - av.pos.x;
      let dmy = mObj.y - av.pos.y;
      let dm = sqrt(dmx * dmx + dmy * dmy);
      if (dm > 1 && dm < 340) {
        let peso = 1 - dm / 340;
        dx += (dmx / dm) * peso * 0.35 + (mObj.vx || 0) * peso * 0.08;
        dy += (dmy / dm) * peso * 0.35 + (mObj.vy || 0) * peso * 0.08;
        av.envergadura = lerp(av.envergadura, 58 + peso * 18, 0.08);
      }
    }

    av.vel.x = lerp(av.vel.x, dx * (1.4 + constrain(energia * 0.35, 0, 1.3)), 0.08);
    av.vel.y = lerp(av.vel.y, dy * (1.4 + constrain(energia * 0.35, 0, 1.3)), 0.08);

    if (av.vel.mag() > 0.1) {
      let targetAng = atan2(av.vel.y, av.vel.x);
      let diff = atan2(sin(targetAng - av.angulo), cos(targetAng - av.angulo));
      av.angulo += diff * 0.12;
    }

    av.pos.x = constrain(av.pos.x + av.vel.x, 36, width - 36);
    av.pos.y = constrain(av.pos.y + av.vel.y, 36, height - 36);
    av.faseAleteo += 0.11 + constrain(energia * 0.02, 0, 0.05);

    let cosA = cos(av.angulo);
    let sinA = sin(av.angulo);
    let batido = sin(av.faseAleteo) * 9;

    let puntosAve = [
      createVector(av.pos.x + cosA * 18, av.pos.y + sinA * 18),
      createVector(
        av.pos.x - sinA * av.envergadura - cosA * 4,
        av.pos.y + cosA * av.envergadura - sinA * 4 + batido
      ),
      createVector(
        av.pos.x + sinA * av.envergadura - cosA * 4,
        av.pos.y - cosA * av.envergadura - sinA * 4 - batido
      ),
      createVector(av.pos.x - cosA * 22, av.pos.y - sinA * 22)
    ];

    for (let pIdx = 0; pIdx < puntosAve.length; pIdx++) {
      let pa = puntosAve[pIdx];
      let mejorNodo = null;
      let mejorD = 125;

      for (let nIdx = 0; nIdx < nodosRed.length; nIdx++) {
        let nd = nodosRed[nIdx];
        let d = dist(pa.x, pa.y, nd.pos.x, nd.pos.y);
        if (d < mejorD) {
          mejorD = d;
          mejorNodo = nd;
        }
      }

      if (mejorNodo) {
        mejorNodo.vel.x += (pa.x - mejorNodo.pos.x) * 0.022;
        mejorNodo.vel.y += (pa.y - mejorNodo.pos.y) * 0.022;
        mejorNodo.tono = lerp(mejorNodo.tono, av.tono, 0.08);
      }
    }

    let alfaAve = av.edad > av.vidaMax * 0.8 ? map(av.edad, av.vidaMax * 0.8, av.vidaMax, 38, 0) : 38;
    noFill();
    stroke(av.tono, 52, 96, alfaAve);
    strokeWeight(0.65);
    beginShape();
    vertex(puntosAve[1].x, puntosAve[1].y);
    vertex(puntosAve[0].x, puntosAve[0].y);
    vertex(puntosAve[2].x, puntosAve[2].y);
    endShape();

    line(puntosAve[0].x, puntosAve[0].y, puntosAve[3].x, puntosAve[3].y);

    if (av.edad >= av.vidaMax) {
      avesEnRed.splice(i, 1);
    }
  }
}

function actualizarYDibujarRedPantalla(silueta, energia) {
  actualizarGruposAvesEnRed(energia);

  const radioSinapsis = 185;
  const distMinRepulsion = 62;
  const distIdeal = 122;

  for (let i = 0; i < nodosRed.length; i++) {
    let a = nodosRed[i];
    a.edad++;

    let t = frameCount * 0.015 + a.semilla;

    let angCampo = noise(a.pos.x * 0.0025, a.pos.y * 0.0025, frameCount * 0.004) * TWO_PI * 2.0;
    a.vel.x += cos(angCampo) * 0.22;
    a.vel.y += sin(angCampo) * 0.22;

    let excitacionMano = 0;
    for (const mObj of [manoIzq, manoDer]) {
      if (!mObj || !mObj.activa) continue;
      let dxm = mObj.x - a.pos.x;
      let dym = mObj.y - a.pos.y;
      let dm = sqrt(dxm * dxm + dym * dym);

      if (dm > 1 && dm < 360) {
        let peso = pow(1 - dm / 360, 1.15);
        let nxm = dxm / dm;
        let nym = dym / dm;

        let vxMano = mObj.vx || 0;
        let vyMano = mObj.vy || 0;
        a.vel.x += vxMano * peso * 0.16;
        a.vel.y += vyMano * peso * 0.16;

        a.vel.x += (-nym) * peso * 0.42 - nxm * peso * 0.28;
        a.vel.y += nxm * peso * 0.42 - nym * peso * 0.28;

        excitacionMano = max(excitacionMano, peso * (0.4 + min(1.5, dist(0, 0, vxMano, vyMano) * 0.08)));

        let tonoMano = mObj === manoDer ? 48 : 162;
        a.tono = lerp(a.tono, tonoMano, peso * 0.05);
      }
    }

    if (a.padreIdx >= 0 && a.padreIdx < nodosRed.length) {
      let padre = nodosRed[a.padreIdx];
      let dxp = padre.pos.x - a.pos.x;
      let dyp = padre.pos.y - a.pos.y;
      let dp = sqrt(dxp * dxp + dyp * dyp);
      if (dp > 1 && dp < 230) {
        let curva = sin(t * 1.3 + i) * 11;
        let mx = (a.pos.x + padre.pos.x) * 0.5 - (dyp / dp) * curva;
        let my = (a.pos.y + padre.pos.y) * 0.5 + (dxp / dp) * curva;

        noFill();
        stroke(a.tono, 54, 96, 30 + excitacionMano * 24);
        strokeWeight(0.6 + excitacionMano * 0.45);
        beginShape();
        curveVertex(a.pos.x, a.pos.y);
        curveVertex(a.pos.x, a.pos.y);
        curveVertex(mx, my);
        curveVertex(padre.pos.x, padre.pos.y);
        curveVertex(padre.pos.x, padre.pos.y);
        endShape();
      }
    }

    let vecinosCercanos = 0;
    for (let j = i + 1; j < nodosRed.length; j++) {
      let b = nodosRed[j];
      let dx = b.pos.x - a.pos.x;
      let dy = b.pos.y - a.pos.y;
      let dSq = dx * dx + dy * dy;

      if (dSq > 1 && dSq < radioSinapsis * radioSinapsis) {
        let d = sqrt(dSq);
        vecinosCercanos++;

        let fuerza = 0;
        if (d < distMinRepulsion) {
          fuerza = -(distMinRepulsion - d) * 0.0055;
        } else {
          fuerza = (d - distIdeal) * 0.00025;
        }

        let fx = (dx / d) * fuerza;
        let fy = (dy / d) * fuerza;
        a.vel.x += fx;
        a.vel.y += fy;
        b.vel.x -= fx;
        b.vel.y -= fy;

        if (vecinosCercanos <= 3) {
          let midX = (a.pos.x + b.pos.x) * 0.5 + sin(t + j) * 12;
          let midY = (a.pos.y + b.pos.y) * 0.5 + cos(t + i) * 12;
          let alfa = map(d, 0, radioSinapsis, 28, 4) + constrain(energia * 2, 0, 8) + excitacionMano * 18;

          noFill();
          stroke(a.tono, 50, 95, alfa);
          strokeWeight(0.38 + excitacionMano * 0.35);
          beginShape();
          curveVertex(a.pos.x, a.pos.y);
          curveVertex(a.pos.x, a.pos.y);
          curveVertex(midX, midY);
          curveVertex(b.pos.x, b.pos.y);
          curveVertex(b.pos.x, b.pos.y);
          endShape();
        }
      }
    }

    let velMax = 3.6 + excitacionMano * 2.4 + constrain(energia * 0.4, 0, 1.5);
    if (a.vel.mag() > velMax) {
      a.vel.setMag(velMax);
    }
    a.vel.mult(0.91);

    let candX = a.pos.x + a.vel.x;
    let candY = a.pos.y + a.vel.y;

    if (candX < 18) {
      candX = 18;
      a.vel.x = abs(a.vel.x) * 0.8;
    } else if (candX > width - 18) {
      candX = width - 18;
      a.vel.x = -abs(a.vel.x) * 0.8;
    }

    if (candY < 18) {
      candY = 18;
      a.vel.y = abs(a.vel.y) * 0.8;
    } else if (candY > height - 18) {
      candY = height - 18;
      a.vel.y = -abs(a.vel.y) * 0.8;
    }

    if (!estaEnSilueta(candX, candY, silueta)) {
      a.pos.x = candX;
      a.pos.y = candY;
    } else {
      a.vel.rotate(PI * 0.35);
    }

    let alfaNodo = a.edad > a.vidaMax * 0.8 ? map(a.edad, a.vidaMax * 0.8, a.vidaMax, 75, 0) : 75;
    noStroke();
    fill(a.tono, 46, 98, alfaNodo);
    ellipse(a.pos.x, a.pos.y, 1.9 + excitacionMano * 1.4, 1.9 + excitacionMano * 1.4);

    if (a.edad >= a.vidaMax || (a.edad > 110 && vecinosCercanos === 0 && nodosRed.length > 35)) {
      nodosRed.splice(i, 1);
    }
  }
}

function crearImpulsoReverb(ctx, dur, dec) {
  let len = Math.floor(ctx.sampleRate * dur);
  let buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    let ch = buf.getChannelData(c);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, dec);
    }
  }
  return buf;
}

function dispararNotaMagica(freq, intensidad, panPos) {
  if (!audioOn || !audioCtx || audioCtx.state !== 'running' || !busPenta) return;
  const now = audioCtx.currentTime;

  const osc = audioCtx.createOscillator();
  const arm = audioCtx.createOscillator();
  const gainArm = audioCtx.createGain();
  const filtro = audioCtx.createBiquadFilter();
  const env = audioCtx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);

  arm.type = 'sine';
  arm.frequency.setValueAtTime(freq > 700 ? freq * 1.5 : freq * 2, now);
  gainArm.gain.setValueAtTime(0.13, now);

  filtro.type = 'lowpass';
  filtro.frequency.setValueAtTime(min(4200, freq * 3.6), now);
  filtro.Q.value = 0.9;

  let atenuacionAguda = freq > 900 ? 0.72 : 1.0;
  let pico = constrain(map(intensidad, 9.2, 26, 0.13, 0.28), 0.13, 0.29) * atenuacionAguda;
  let duracion = freq > 900 ? 1.25 : 1.65;

  env.gain.setValueAtTime(0.0001, now);
  env.gain.linearRampToValueAtTime(pico, now + 0.03);
  env.gain.exponentialRampToValueAtTime(0.0001, now + duracion);

  osc.connect(filtro);
  arm.connect(gainArm);
  gainArm.connect(filtro);
  filtro.connect(env);

  if (audioCtx.createStereoPanner) {
    const pNode = audioCtx.createStereoPanner();
    pNode.pan.setValueAtTime(constrain(panPos, -0.85, 0.85), now);
    env.connect(pNode);
    pNode.connect(busPenta);
  } else {
    env.connect(busPenta);
  }

  osc.start(now);
  arm.start(now);
  osc.stop(now + duracion + 0.08);
  arm.stop(now + duracion + 0.08);
}

function elegirSiguienteNotaMagica3Octavas() {
  if (random() < 0.62) {
    let motivo = MOTIVOS_MAGICOS[motivoActualIdx];
    let idx = motivo[pasoMotivoIdx % motivo.length];
    pasoMotivoIdx++;
    if (pasoMotivoIdx >= motivo.length) {
      pasoMotivoIdx = 0;
      if (random() < 0.65) {
        motivoActualIdx = (motivoActualIdx + 1) % MOTIVOS_MAGICOS.length;
      } else {
        motivoActualIdx = floor(random(MOTIVOS_MAGICOS.length));
      }
    }
    ultimaNotaIdx = idx;
    return ESCALA_MAGICA_3_OCT[idx];
  }

  let idxLibre;
  if (random() < 0.55) {
    let saltoAmplio = random([-7, -5, -4, 4, 5, 7]);
    idxLibre = ultimaNotaIdx + saltoAmplio;
    if (idxLibre < 0 || idxLibre >= ESCALA_MAGICA_3_OCT.length) {
      idxLibre = floor(random(ESCALA_MAGICA_3_OCT.length));
    }
  } else {
    let saltoCorto = random([-2, -1, 1, 2]);
    idxLibre = constrain(ultimaNotaIdx + saltoCorto, 0, ESCALA_MAGICA_3_OCT.length - 1);
  }

  ultimaNotaIdx = idxLibre;
  return ESCALA_MAGICA_3_OCT[idxLibre];
}

function detectarPulsacionDedosYMelodia(analisis) {
  if (cooldownPulsacion > 0) {
    cooldownPulsacion--;
    return;
  }

  const umbralGolpe = 9.2;

  for (const mObj of [manoIzq, manoDer]) {
    if (!mObj || !mObj.activa || !mObj.marcas || !mObj.prevMarcas) continue;

    let mejorGolpe = 0;
    let yemaActiva = null;

    for (let i = 1; i < mObj.marcas.length; i++) {
      let cur = mObj.marcas[i];
      let prev = mObj.prevMarcas[i];
      if (!cur || !prev) continue;
      let velYema = dist(cur.x, cur.y, prev.x, prev.y);
      if (velYema > umbralGolpe && velYema > mejorGolpe) {
        mejorGolpe = velYema;
        yemaActiva = cur;
      }
    }

    if (yemaActiva && mejorGolpe > umbralGolpe) {
      let freq = elegirSiguienteNotaMagica3Octavas();
      let panPos = map(yemaActiva.x / width, 0, 1, -0.85, 0.85);
      let tonoPulso = mObj === manoDer ? 48 : 162;

      crearOndaSonora(yemaActiva.x, yemaActiva.y, tonoPulso, mejorGolpe);
      activarCrecimientoRedPorPulsacion(yemaActiva.x, yemaActiva.y, mejorGolpe, tonoPulso);
      dispararNotaMagica(freq, mejorGolpe, panPos);
      cooldownPulsacion = 11;
      break;
    }
  }
}

async function toggleAudio() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;

  if (!audioCtx) {
    audioCtx = new AudioCtx();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.0001;

    panner = audioCtx.createStereoPanner ? audioCtx.createStereoPanner() : null;

    let reverb = audioCtx.createConvolver();
    reverb.buffer = crearImpulsoReverb(audioCtx, 3.8, 1.9);
    let wetRev = audioCtx.createGain();
    wetRev.gain.value = 0.55;

    let delay = audioCtx.createDelay(2.0);
    delay.delayTime.value = 0.58;
    let fb = audioCtx.createGain();
    fb.gain.value = 0.48;
    let filtroDelay = audioCtx.createBiquadFilter();
    filtroDelay.type = 'lowpass';
    filtroDelay.frequency.value = 2200;
    delay.connect(filtroDelay);
    filtroDelay.connect(fb);
    fb.connect(delay);

    let busEspacial = audioCtx.createGain();
    busEspacial.gain.value = 0.85;
    busEspacial.connect(delay);
    busEspacial.connect(reverb);
    reverb.connect(wetRev);

    busPenta = audioCtx.createGain();
    busPenta.gain.value = 0.96;

    let delayPenta = audioCtx.createDelay(3.0);
    delayPenta.delayTime.value = 0.74;
    let fbPenta = audioCtx.createGain();
    fbPenta.gain.value = 0.66;
    let filtroDelayPenta = audioCtx.createBiquadFilter();
    filtroDelayPenta.type = 'lowpass';
    filtroDelayPenta.frequency.value = 2600;
    delayPenta.connect(filtroDelayPenta);
    filtroDelayPenta.connect(fbPenta);
    fbPenta.connect(delayPenta);

    let wetPenta = audioCtx.createGain();
    wetPenta.gain.value = 0.85;

    busPenta.connect(delayPenta);
    busPenta.connect(reverb);
    filtroDelayPenta.connect(reverb);
    filtroDelayPenta.connect(wetPenta);

    if (panner) {
      busEspacial.connect(panner);
      filtroDelay.connect(panner);
      wetRev.connect(panner);
      busPenta.connect(panner);
      wetPenta.connect(panner);
      panner.connect(masterGain);
    } else {
      busEspacial.connect(masterGain);
      filtroDelay.connect(masterGain);
      wetRev.connect(masterGain);
      busPenta.connect(masterGain);
      wetPenta.connect(masterGain);
    }

    let len = audioCtx.sampleRate * 3;
    let buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    let d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      let w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.0990460;
      b1 = 0.96300 * b1 + w * 0.2965164;
      b2 = 0.57000 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.15;
    }

    let srcViento = audioCtx.createBufferSource();
    srcViento.buffer = buf;
    srcViento.loop = true;
    filtroViento = audioCtx.createBiquadFilter();
    filtroViento.type = 'bandpass';
    filtroViento.frequency.value = 580;
    filtroViento.Q.value = 0.85;
    gainViento = audioCtx.createGain();
    gainViento.gain.value = 0.2;
    srcViento.connect(filtroViento);
    filtroViento.connect(gainViento);
    gainViento.connect(masterGain);
    srcViento.start();

    let srcBase = audioCtx.createBufferSource();
    srcBase.buffer = buf;
    srcBase.loop = true;
    let filtroBase = audioCtx.createBiquadFilter();
    filtroBase.type = 'lowpass';
    filtroBase.frequency.value = 175;
    gainBase = audioCtx.createGain();
    gainBase.gain.value = 0.22;
    srcBase.connect(filtroBase);
    filtroBase.connect(gainBase);
    gainBase.connect(masterGain);
    srcBase.start();

    let srcAve = audioCtx.createBufferSource();
    srcAve.buffer = buf;
    srcAve.loop = true;
    filtroAve = audioCtx.createBiquadFilter();
    filtroAve.type = 'bandpass';
    filtroAve.frequency.value = 1650;
    filtroAve.Q.value = 14;
    gainAve = audioCtx.createGain();
    gainAve.gain.value = 0.0001;
    srcAve.connect(filtroAve);
    filtroAve.connect(gainAve);
    gainAve.connect(busEspacial);
    srcAve.start();

    filtroArmonia = audioCtx.createBiquadFilter();
    filtroArmonia.type = 'lowpass';
    filtroArmonia.frequency.value = 640;
    filtroArmonia.Q.value = 0.65;

    gainArmonia = audioCtx.createGain();
    gainArmonia.gain.value = 0.0001;

    oscArmonia1 = audioCtx.createOscillator();
    oscArmonia1.type = 'sine';
    oscArmonia1.frequency.value = 196.00;
    oscArmonia1.connect(filtroArmonia);
    oscArmonia1.start();

    oscArmonia2 = audioCtx.createOscillator();
    oscArmonia2.type = 'sine';
    oscArmonia2.frequency.value = 293.66;
    let g2 = audioCtx.createGain();
    g2.gain.value = 0.35;
    oscArmonia2.connect(g2);
    g2.connect(filtroArmonia);
    oscArmonia2.start();

    filtroArmonia.connect(gainArmonia);
    gainArmonia.connect(busEspacial);

    masterGain.connect(audioCtx.destination);
  }

  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }

  audioOn = !audioOn;
  const btn = document.getElementById('btn-audio');
  if (btn) {
    btn.textContent = audioOn ? 'Bosque ON (M)' : 'Activar Bosque (M)';
    btn.classList.toggle('activo', audioOn);
  }

  let now = audioCtx.currentTime;
  masterGain.gain.setTargetAtTime(audioOn ? 0.44 : 0.0001, now, 0.25);
}

function actualizarBosqueYArmoniaPalmas(energia, cuerpoNormX, cuerpoNormY) {
  if (!audioOn || !audioCtx || audioCtx.state !== 'running') return;
  let now = audioCtx.currentTime;
  let e = constrain(pow(energia / 2.2, 0.6), 0, 1);

  faseBosque += 0.0035 + e * 0.007;

  const hayManoIzq = manoIzq && manoIzq.activa;
  const hayManoDer = manoDer && manoDer.activa;

  let xRef = cuerpoNormX;
  if (hayManoDer && hayManoIzq) xRef = (manoIzq.normX + manoDer.normX) * 0.5;
  else if (hayManoDer) xRef = manoDer.normX;
  else if (hayManoIzq) xRef = manoIzq.normX;

  if (panner) {
    panner.pan.setTargetAtTime(constrain(map(xRef, 0, 1, -0.85, 0.85), -0.85, 0.85), now, 0.18);
  }

  let brisa = 0.5 + 0.5 * sin(faseBosque);
  filtroViento.frequency.setTargetAtTime(lerp(420, 1250, brisa * 0.6 + e * 0.4), now, 0.35);
  gainViento.gain.setTargetAtTime(lerp(0.16, 0.28, brisa * 0.5 + e * 0.5), now, 0.35);
  gainBase.gain.setTargetAtTime(lerp(0.18, 0.25, brisa), now, 0.4);

  if (cooldownAve > 0) {
    cooldownAve--;
  } else if (random() < lerp(0.015, 0.045, e)) {
    let f1 = lerp(1200, 2350, random());
    let f2 = f1 * random(0.86, 1.18);
    filtroAve.frequency.cancelScheduledValues(now);
    filtroAve.frequency.setValueAtTime(f1, now);
    filtroAve.frequency.linearRampToValueAtTime(f2, now + 0.16);
    gainAve.gain.cancelScheduledValues(now);
    gainAve.gain.setTargetAtTime(0.24, now, 0.04);
    gainAve.gain.setTargetAtTime(0.0001, now + 0.18, 0.15);
    cooldownAve = floor(lerp(140, 65, e) + random(-15, 25));
  }

  if (hayManoIzq || hayManoDer) {
    let velPalmas = 0;
    let alturaPromedio = 0;
    let conteo = 0;

    if (hayManoIzq) {
      velPalmas += dist(0, 0, manoIzq.vx || 0, manoIzq.vy || 0);
      alturaPromedio += constrain(1 - manoIzq.normY, 0, 1);
      conteo++;
    }
    if (hayManoDer) {
      velPalmas += dist(0, 0, manoDer.vx || 0, manoDer.vy || 0);
      alturaPromedio += constrain(1 - manoDer.normY, 0, 1);
      conteo++;
    }

    alturaPromedio /= max(1, conteo);
    let impusoMov = constrain(velPalmas / 18, 0, 1);

    let idxVoicing = floor(constrain(alturaPromedio * 4 + xRef * 2, 0, VOICINGS_LIDIOS.length - 1));
    let [f1, f2] = VOICINGS_LIDIOS[idxVoicing];

    let tc = idxVoicing !== ultimoVoicingIdx ? 0.14 : 0.25;
    ultimoVoicingIdx = idxVoicing;

    oscArmonia1.frequency.setTargetAtTime(f1, now, tc);
    oscArmonia2.frequency.setTargetAtTime(f2, now, tc);

    let nivelSutil = lerp(0.025, 0.085, constrain(impusoMov * 0.7 + alturaPromedio * 0.3, 0, 1));
    filtroArmonia.frequency.setTargetAtTime(lerp(420, 980, constrain(alturaPromedio * 0.6 + impusoMov * 0.4, 0, 1)), now, 0.22);
    gainArmonia.gain.setTargetAtTime(nivelSutil, now, 0.22);
  } else {
    gainArmonia.gain.setTargetAtTime(0.0001, now, 0.4);
  }
}

function keyPressed() {
  if (key === 'm' || key === 'M') toggleAudio();
  if (key === 'b' || key === 'B') calibrarFondo();
  if (key === 'c' || key === 'C') limpiarTejido();
}