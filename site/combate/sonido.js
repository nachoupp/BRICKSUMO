// Sonido del Dojo: todo se genera con Web Audio (sin archivos), así que no hay nada que descargar.
// Música: bucle de taiko con tambor agudo y melodía de koto en escala japonesa (miyako-bushi).
// Efectos: golpe, intento, vuelco (gong), choque, punto, cuenta atrás, Hajime, fin, hackeo listo.

let ctx = null;
let salida = null;
let gMusica = null;
let gEfectos = null;
let ruido = null;
let musicaOn = true;
let efectosOn = true;
let sonando = false;
let temporizador = null;
let paso = 0;
let proximo = 0;

const BPM = 96;
const PASO_S = 60 / BPM / 2; // corchea
const D = 146.83;
const NOTA = { d: D, eb: 155.56, g: 196, a: 220, bb: 233.08 };
// Escala D Eb G A Bb: [grado, octava]
const f = (n, oct = 1) => NOTA[n] * oct;
const TAIKO = [1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 1, 0, 0];
const SHIME = [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 1];
const MELODIA = [
    f('d', 2), 0, 0, f('eb', 2), 0, f('g', 2), 0, 0,
    f('a', 2), 0, f('g', 2), 0, f('eb', 2), 0, f('d', 2), 0,
    f('bb', 1), 0, 0, f('d', 2), 0, f('eb', 2), 0, 0,
    f('g', 2), 0, f('a', 2), f('bb', 2), 0, f('a', 2), f('g', 2), 0,
];

function crearRuido() {
    const largo = ctx.sampleRate;
    const buf = ctx.createBuffer(1, largo, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < largo; i += 1) d[i] = Math.random() * 2 - 1;
    return buf;
}

// Hay que llamarlo desde un gesto del usuario (un clic): los navegadores no dejan sonar antes.
export function activar() {
    if (ctx === null) {
        const Ctor = window.AudioContext ?? window.webkitAudioContext;
        if (Ctor === undefined) return false;
        ctx = new Ctor();
        salida = ctx.createGain();
        salida.gain.value = 0.9;
        const comp = ctx.createDynamicsCompressor();
        salida.connect(comp).connect(ctx.destination);
        gMusica = ctx.createGain();
        gMusica.gain.value = musicaOn ? 0.5 : 0;
        gMusica.connect(salida);
        gEfectos = ctx.createGain();
        gEfectos.gain.value = efectosOn ? 1 : 0;
        gEfectos.connect(salida);
        ruido = crearRuido();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return true;
}

function ahora() {
    return ctx.currentTime;
}

function envolvente(g, t, ataque, caida, pico) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(pico, t + ataque);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ataque + caida);
}

function tambor(destino, t, grave, caida, fuerza) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(grave * 2.6, t);
    o.frequency.exponentialRampToValueAtTime(grave, t + 0.09);
    envolvente(g, t, 0.004, caida, fuerza);
    o.connect(g).connect(destino);
    o.start(t);
    o.stop(t + caida + 0.1);
    // el "cuero": un golpe corto de ruido
    const n = ctx.createBufferSource();
    const gn = ctx.createGain();
    const filtro = ctx.createBiquadFilter();
    n.buffer = ruido;
    filtro.type = 'bandpass';
    filtro.frequency.value = 900;
    envolvente(gn, t, 0.002, 0.06, fuerza * 0.5);
    n.connect(filtro).connect(gn).connect(destino);
    n.start(t);
    n.stop(t + 0.12);
}

function chasquido(destino, t, fuerza) {
    const n = ctx.createBufferSource();
    const g = ctx.createGain();
    const filtro = ctx.createBiquadFilter();
    n.buffer = ruido;
    filtro.type = 'highpass';
    filtro.frequency.value = 5000;
    envolvente(g, t, 0.001, 0.05, fuerza);
    n.connect(filtro).connect(g).connect(destino);
    n.start(t);
    n.stop(t + 0.1);
}

function pulsar(destino, t, frecuencia, fuerza) {
    // cuerda pulsada (koto): onda triangular con caída rápida
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = frecuencia;
    envolvente(g, t, 0.004, 0.7, fuerza);
    o.connect(g).connect(destino);
    o.start(t);
    o.stop(t + 0.8);
}

function gong(destino, t, base, caida, fuerza) {
    for (const [razon, peso] of [[1, 1], [1.51, 0.7], [2.0, 0.5], [2.74, 0.4], [3.76, 0.25]]) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = base * razon;
        envolvente(g, t, 0.01, caida / razon, fuerza * peso);
        o.connect(g).connect(destino);
        o.start(t);
        o.stop(t + caida + 0.2);
    }
}

function barrido(destino, t, desde, hasta, duracion, fuerza) {
    const n = ctx.createBufferSource();
    const g = ctx.createGain();
    const filtro = ctx.createBiquadFilter();
    n.buffer = ruido;
    filtro.type = 'bandpass';
    filtro.Q.value = 1.5;
    filtro.frequency.setValueAtTime(desde, t);
    filtro.frequency.exponentialRampToValueAtTime(hasta, t + duracion);
    envolvente(g, t, duracion * 0.3, duracion * 0.7, fuerza);
    n.connect(filtro).connect(g).connect(destino);
    n.start(t);
    n.stop(t + duracion + 0.1);
}

// ---------- Música ----------
function programar() {
    while (proximo < ahora() + 0.25) {
        const i = paso % 16;
        const t = proximo;
        if (TAIKO[i] === 1) tambor(gMusica, t, i === 0 || i === 8 ? 62 : 80, 0.45, i === 0 || i === 8 ? 0.9 : 0.6);
        if (SHIME[i] === 1) chasquido(gMusica, t, 0.18);
        const nota = MELODIA[paso % MELODIA.length];
        if (nota !== 0) pulsar(gMusica, t, nota, 0.16);
        if (paso % 32 === 0) pulsar(gMusica, t, D / 2, 0.22); // bordón grave al inicio de cada vuelta
        paso += 1;
        proximo += PASO_S;
    }
}

export function musica(encender) {
    if (ctx === null) return;
    if (encender && !sonando) {
        sonando = true;
        paso = 0;
        proximo = ahora() + 0.1;
        temporizador = window.setInterval(programar, 60);
        programar();
    } else if (!encender && sonando) {
        sonando = false;
        window.clearInterval(temporizador);
        temporizador = null;
    }
}

export function sonandoMusica() {
    return sonando;
}

export function ponerMusica(on) {
    musicaOn = on;
    if (gMusica !== null) gMusica.gain.setTargetAtTime(on ? 0.5 : 0, ahora(), 0.05);
}

export function ponerEfectos(on) {
    efectosOn = on;
    if (gEfectos !== null) gEfectos.gain.setTargetAtTime(on ? 1 : 0, ahora(), 0.05);
}

// ---------- Efectos ----------
const EFECTOS = {
    golpe(t) {
        tambor(gEfectos, t, 70, 0.5, 1);
        chasquido(gEfectos, t, 0.5);
    },
    intento(t) {
        barrido(gEfectos, t, 500, 2600, 0.28, 0.45);
    },
    vuelco(t) {
        gong(gEfectos, t, 120, 2.4, 0.7);
        tambor(gEfectos, t, 55, 0.7, 1);
    },
    choque(t) {
        tambor(gEfectos, t, 48, 0.25, 0.8);
    },
    punto(t) {
        pulsar(gEfectos, t, f('a', 4), 0.5);
        pulsar(gEfectos, t + 0.09, f('d', 4) * 2, 0.45);
        tambor(gEfectos, t, 70, 0.4, 0.8);
    },
    tic(t) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'square';
        o.frequency.value = 1100;
        envolvente(g, t, 0.002, 0.07, 0.25);
        o.connect(g).connect(gEfectos);
        o.start(t);
        o.stop(t + 0.12);
    },
    hajime(t) {
        tambor(gEfectos, t, 58, 0.8, 1);
        tambor(gEfectos, t + 0.22, 58, 0.8, 1);
        gong(gEfectos, t + 0.22, 110, 2.5, 0.6);
    },
    fin(t) {
        gong(gEfectos, t, 98, 3.5, 0.8);
        tambor(gEfectos, t, 50, 0.9, 1);
    },
    listo(t) {
        pulsar(gEfectos, t, f('d', 2), 0.4);
        pulsar(gEfectos, t + 0.12, f('g', 2), 0.4);
        pulsar(gEfectos, t + 0.24, f('a', 2) * 2, 0.45);
        barrido(gEfectos, t, 800, 4000, 0.5, 0.3);
    },
};

export function efecto(nombre) {
    if (ctx === null || !efectosOn || EFECTOS[nombre] === undefined) return;
    if (ctx.state === 'suspended') void ctx.resume();
    EFECTOS[nombre](ahora());
}
