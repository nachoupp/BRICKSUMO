// App BRICKSUMO: una sola página con dos vistas, TALLER y DOJO.
// Conecta dos hubs Pybricks a la vez por Web Bluetooth. Al cambiar de vista no se recarga la
// página, así que las conexiones siguen vivas. El Taller tiene una columna por robot (mando,
// ajustes, pruebas y consola); el Dojo enseña la telemetría (TEL ON) y lleva el árbitro.
// No guarda nada en el navegador.

import '../plantillas.js'; // primero: coloca las piezas de cada robot en la página
import {
    BlePybricksTransport,
    requestPybricksBleDevice,
} from '../../src/adapters/ble-pybricks.ts';
import { Status, hasStatus } from '../../src/protocol/ble-pybricks.ts';
import { HubSession } from '../../src/session/hub-session.ts';
import { PROGRAMAS_REPO } from '../programas.js';
import * as sonido from './sonido.js';
import { fijarAjuste, subirPrograma } from '../subida.js';
import { preguntar } from '../dialogo.js';
import { crearAjustes } from '../banco/ajustes.js';
import { crearMando } from '../banco/mando.js';
import { crearAsistente, estadoDesdePy } from '../asistente/asistente.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const encoder = new TextEncoder();

const TITULO = { azul: 'Azul', amarillo: 'Amarillo' };
const NOMBRE = { azul: 'AZUL', amarillo: 'AMARILLO' };
const HACKEOS = ['—', 'niebla', 'barro', 'mando loco', 'arma dormida', 'congelado'];
const NUMERO_KANJI = ['一', '二', '三', '四', '五', '六', '七'];
const RADAR_MAX_MM = 1000; // el vúmetro se llena cuando el rival está a menos de esto (diámetro del tatami)

// ---------- Estado de cada robot ----------
function nuevoRobot(id) {
    return {
        id,
        session: null,
        device: null,
        ocupado: false,
        enMarcha: false,
        telActivada: false,
        decoder: new TextDecoder(),
        pendiente: '',
        hack: 0,
        aura: 0,
        combo: 1,
        ultimoPoder: -Infinity,
        armaAnt: null,
        ultimoGolpe: 0,
        tieneImu: false,
        volcadoDesde: null,
        golAnt: null,
        impAnt: null,
        ultimoImpacto: -Infinity,
        golpePendiente: null,
        caidoAnt: false,
        subiendo: false,
        enviar: document.querySelector(`.enviar-robot[data-robot="${id}"]`),
        placa: document.querySelector(`.placa[data-robot="${id}"]`),
        panel: document.querySelector(`.panel[data-robot="${id}"]`),
        col: document.querySelector(`.col-robot[data-col="${id}"]`),
        cola: Promise.resolve(), // órdenes por stdin de una en una (joystick, faders, consola…)
        ajustes: null,
        mando: null,
        programa: '', // nombre del programa que lleva (respuesta a VER)
        datosP: [], // datos rápidos del equilibrista (líneas «P …»)
    };
}
const robots = { azul: nuevoRobot('azul'), amarillo: nuevoRobot('amarillo') };

function campo(robot, nombre) {
    return [
        ...robot.placa.querySelectorAll(`[data-campo="${nombre}"]`), // cabecera de color
        ...robot.panel.querySelectorAll(`[data-campo="${nombre}"]`),
        ...(robot.col?.querySelectorAll(`[data-campo="${nombre}"]`) ?? []),
    ];
}

function poner(robot, nombre, texto, alerta = false) {
    for (const el of campo(robot, nombre)) {
        el.textContent = texto;
        el.classList.toggle('alerta', alerta);
    }
}

// ---------- Registro y sucesos ----------
function registrar(robot, texto) {
    const pre = $('registro');
    pre.textContent += `[${robot ? NOMBRE[robot.id] : 'APP'}] ${texto}\n`;
    if (pre.textContent.length > 20000) {
        pre.textContent = pre.textContent.slice(-15000);
    }
    pre.scrollTop = pre.scrollHeight;
    console.log('[BRICKSUMO]', robot ? NOMBRE[robot.id] : 'APP', texto);
}

function suceso(robotId, texto) {
    const li = document.createElement('li');
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = formatoReloj(combate.restante);
    li.append(t);
    if (robotId) {
        const quien = document.createElement('span');
        quien.className = robotId;
        quien.textContent = `${TITULO[robotId]} `;
        li.append(quien);
    }
    li.append(texto);
    const lista = $('sucesos');
    lista.prepend(li);
    while (lista.children.length > 8) {
        lista.lastElementChild.remove();
    }
}

let temporizadorCartel = null;
function cartel(texto, detalle = '', ms = 1500, color = '') {
    const el = $('cartel');
    el.className = `cartel ${color}`;
    el.textContent = texto;
    if (detalle) {
        const s = document.createElement('small');
        s.textContent = detalle;
        el.append(s);
    }
    el.classList.toggle('cuenta', /^\d$/.test(texto));
    el.hidden = true;
    void el.offsetWidth; // vuelve a empezar la animación de entrada
    el.hidden = false;
    clearTimeout(temporizadorCartel);
    temporizadorCartel = setTimeout(() => {
        el.hidden = true;
    }, ms);
}

// ---------- Tatami: el marcador del combate ----------
// Es el tatami de verdad visto desde arriba (Ø 100 cm). El borde rojo se vacía con el tiempo.
// Los robots están dibujados en la salida: su posición real no se conoce. Lo que sí es real son
// las ondas de cada uno (cuanto más cerca ve al rival, más ondas), si está tumbado y si está hackeado.
const K = 236 / 500; // unidades del dibujo por milímetro
const CX = 260;
const CY = 260;
const Y_ROBOTS = 352;
const RADIO_BORDE = 478 * K;

function el(tag, attrs, padre) {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) {
        e.setAttribute(k, String(v));
    }
    padre?.append(e);
    return e;
}

const sprites = {};
function dibujarRadar() {
    const svg = $('radar');
    el('circle', { class: 'tat-canto', cx: CX, cy: CY, r: 254 }, svg);
    el('circle', { class: 'tat-suelo', cx: CX, cy: CY, r: 500 * K }, svg);
    for (const [r, clase] of [[150, 'verde'], [300, 'azul'], [400, 'amarilla']]) {
        el('circle', { class: `tat-linea ${clase}`, cx: CX, cy: CY, r: r * K }, svg);
    }
    el('circle', { class: 'tat-borde', cx: CX, cy: CY, r: RADIO_BORDE }, svg);
    el('circle', { id: 'tiempo', class: 'tat-tiempo', cx: CX, cy: CY, r: RADIO_BORDE, pathLength: 1, transform: `rotate(-90 ${CX} ${CY})` }, svg);

    sprites.azul = robotSvg(svg, CX - 128, 1, 'azul');
    sprites.amarillo = robotSvg(svg, CX + 128, -1, 'amarillo');

    el('text', { id: 'estado-combate', class: 'tat-estado', x: CX, y: 122 }, svg);
    el('text', { id: 'reloj', class: 'tat-reloj', y: 256 }, svg);
}

// Robot visto desde arriba, mirando al rival. `s` = 1 mira a la derecha, -1 a la izquierda.
function robotSvg(svg, x, s, id) {
    const g = el('g', { class: `robot ${id} desconectado`, transform: `translate(${x} ${Y_ROBOTS}) scale(${s} 1)` }, svg);
    const ondas = el('g', { class: 'ondas' }, g);
    for (let i = 0; i < 5; i++) {
        const r = 14 + i * 12;
        el('path', { d: `M${34 + r * 0.8} ${-r * 0.6}A${r} ${r} 0 0 1 ${34 + r * 0.8} ${r * 0.6}` }, ondas);
    }
    const cuerpo = el('g', { class: 'cuerpo' }, g);
    for (const y of [-34, 24]) el('rect', { class: 'goma', x: -16, y, width: 30, height: 10, rx: 3 }, cuerpo);
    const arma = el('g', { class: 'arma' }, cuerpo);
    if (id === 'azul') {
        el('path', { class: 'gris', d: 'M24-14h10v28H24z' }, arma);
        el('path', { class: 'gris', d: 'M34-26h9l5 6v40l-5 6h-9z' }, arma);
    } else {
        el('path', { class: 'gris', d: 'M8-4h32v8H8z' }, arma);
        el('path', { class: 'gris', d: 'M36-13h13v26H36z' }, arma);
    }
    el('rect', { class: 'chasis', x: -30, y: -24, width: 58, height: 48, rx: 5 }, cuerpo);
    for (const cx of [-18, -1, 16]) for (const cy of [-12, 12]) el('circle', { class: 'boton', cx, cy, r: 6 }, cuerpo);
    return g;
}

function pintarTiempo() {
    const total = tiempoInicial();
    const parte = total > 0 ? Math.max(0, Math.min(1, combate.restante / total)) : 1;
    const aro = $('tiempo');
    aro.style.strokeDasharray = `${parte} 1`;
    aro.style.visibility = parte === 0 ? 'hidden' : '';
    aro.classList.toggle('final', total > 0 && combate.restante <= 10 && combate.estado === 'combate');
    // Cada cifra en su sitio, para que el reloj no baile al cambiar los números
    const texto = formatoReloj(combate.restante);
    const reloj = $('reloj');
    if (reloj.textContent === texto) return;
    const anchos = [...texto].map((c) => (c === ':' ? 36 : 95));
    let x = CX - anchos.reduce((a, b) => a + b, 0) / 2;
    reloj.setAttribute('x', anchos.map((w) => ((x += w) - w / 2).toFixed(1)).join(' '));
    reloj.textContent = texto;
}

// ---------- Mensajes de los robots ----------
function alLinea(robot, linea) {
    if (linea.startsWith('T ')) {
        telemetria(robot, linea);
        return;
    }
    if (linea.startsWith('P ')) {
        // datos rápidos del equilibrista: se guardan para copiarlos, no se enseñan
        robot.datosP.push(linea.slice(2));
        if (robot.datosP.length > 4000) robot.datosP.splice(0, robot.datosP.length - 4000);
        if (robot.datosP.length % 25 === 0) poner(robot, 'datosp', `${robot.datosP.length} líneas`);
        return;
    }
    if (asistente?.alLinea(robot, linea)) return; // explorador del asistente: lecturas en directo
    if (robot.ajustes?.alLinea(linea)) return; // respuestas de los faders: no se enseñan
    consola(robot, linea);
    registrar(robot, linea);
    let m;
    if ((m = linea.match(/^MEDIR (-?[\d.]+)/))) {
        pintarBalanza(robot, Number(m[1]));
        return;
    }
    if ((m = linea.match(/^OK bailando (\d) (\d+)/))) {
        robot.esperaBaile?.(Number(m[2]));
        suceso(robot.id, m[1] === '1' ? 'baila su entrada' : 'baila su victoria');
    } else if (/^OK sin baile/.test(linea) || /^ERR orden desconocida: BAILE/i.test(linea)) {
        robot.esperaBaile?.(0);
    } else if ((m = linea.match(/^OK bailes 1=(\d+) 2=(\d+)/))) {
        for (const n of [1, 2]) {
            const ms = Number(m[n]);
            poner(robot, `baile-${n}`, ms ? `Grabado, dura ${(ms / 1000).toFixed(1).replace('.', ',')} s` : 'El de serie');
        }
    } else if (/^OK baile \d grabado/.test(linea)) {
        void mandar(robot, 'BAILES');
    }
    if ((m = linea.match(/^OK ver (\S+) tipo=(\d)(?: nombre=(\S+))?/))) {
        const tipo = m[2] === '1' ? 'martillo' : m[2] === '2' ? 'elevador y pala' : `tipo ${m[2]}`;
        ponerPrograma(robot, m[1]);
        if (m[1] !== 'equilibrista') void mandar(robot, 'BAILES'); // el equilibrista no baila
        ponerLleva(robot, m[1] === 'equilibrista' ? 'equilibrista' : m[1] === 'libre' ? `robot libre: ${(m[3] ?? '').replace(/_/g, ' ')}` : `${m[1]} con ${tipo}`);
    } else if ((m = linea.match(/^OK hackeado: ([a-z ]+?) \d+ ms/))) {
        suceso(robot.id, `recibe hackeo: ${m[1]}`);
        cartel(m[1], `hackeo al ${robot.id}`, 1500, 'hack');
    } else if ((m = linea.match(/^OK lanzando HACK_(\d)/))) {
        suceso(robot.id, `lanza ${HACKEOS[Number(m[1])] ?? 'hackeo'}`);
    } else if (linea.startsWith('OK fin del hackeo')) {
        suceso(robot.id, 'se libra del hackeo');
    } else if (linea.startsWith('ERR mando desconectado')) {
        suceso(robot.id, 'ha perdido el mando');
    } else if (linea.startsWith('OK mando conectado')) {
        suceso(robot.id, 'mando conectado');
    }
}

function telemetria(robot, linea) {
    const d = {};
    for (const par of linea.slice(2).split(' ')) {
        const i = par.indexOf('=');
        if (i > 0) {
            d[par.slice(0, i)] = par.slice(i + 1);
        }
    }
    if (d.modo) {
        poner(robot, 'modo', d.modo.toLowerCase());
        const modo = d.modo.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        for (const b of robot.col?.querySelectorAll('[data-modo]') ?? []) b.setAttribute('aria-pressed', String(modo.startsWith(b.dataset.modo.slice(0, 5))));
    }
    if (d.marcha) poner(robot, 'marcha', d.marcha);
    if (d.dist) {
        const mm = Number(d.dist);
        poner(robot, 'dist', mm >= 2000 ? 'no lo ve' : `${mm} mm`, mm < 150);
        // Vúmetro: más segmentos cuanto más cerca está el rival
        const n = mm >= 2000 ? 0 : Math.round(10 * (1 - Math.min(mm, RADAR_MAX_MM) / RADAR_MAX_MM));
        [...sprites[robot.id].querySelectorAll('.ondas path')].forEach((o, i) => o.classList.toggle('on', i < Math.ceil(n / 2)));
        for (const vu of campo(robot, 'vu')) [...vu.children].forEach((s, i) => s.classList.toggle('on', i < n));
    }
    // LED ARMA: se enciende cuando el jugador pulsa el arma (contador gol del hub;
    // con un programa antiguo, cuando el arma gira de golpe)
    const armaAhora = Number(d.arma);
    const pulsada = d.gol !== undefined ? robot.golAnt !== null && Number(d.gol) !== robot.golAnt : robot.armaAnt !== null && Math.abs(armaAhora - robot.armaAnt) >= GIRO_ARMA_DEG;
    if (d.gol !== undefined) robot.golAnt = Number(d.gol);
    if (pulsada) {
        const sprite = sprites[robot.id];
        sprite.classList.add('golpea');
        setTimeout(() => sprite.classList.remove('golpea'), 220);
        for (const led of campo(robot, 'led-arma')) {
            led.classList.add('on');
            clearTimeout(led.apagar);
            led.apagar = setTimeout(() => led.classList.remove('on'), 700);
        }
    }
    if (d.vel) poner(robot, 'vel', `${d.vel} mm/s`);
    if (robot.programa === 'equilibrista' && Number.isFinite(Number(d.cab))) pintarBalanza(robot, Number(d.cab));
    if (d.mando) for (const led of campo(robot, 'led-mando')) led.classList.toggle('on', d.mando === '1');
    const caido = d.caido === '1';
    // Nivel visto desde arriba. El hub va siempre con los botones arriba y el USB al frente, que es la
    // orientación por defecto de Pybricks: cab > 0 = se inclina hacia delante, lad > 0 = hacia la derecha.
    // La bola rueda hacia el lado que baja.
    const cab = Number(d.cab);
    const lad = Number(d.lad);
    const hayNivel = Number.isFinite(cab) && Number.isFinite(lad);
    const adelante = hayNivel ? cab : 0; // grados hacia delante (negativo = hacia atrás)
    const derecha = hayNivel ? lad : 0; // grados hacia la derecha (negativo = hacia la izquierda)
    const incl = Math.round(Math.hypot(adelante, derecha));
    for (const nivel of campo(robot, 'nivel')) {
        nivel.classList.toggle('caido', caido);
        // 1,4 unidades por grado (anillos a 10°, 20° y 30°). Se limita la distancia al centro, no cada eje,
        // para que la bola no se salga del círculo en diagonal: como mucho se queda pegada al anillo de 30°.
        const escala = incl > 31 ? 31 / incl : 1;
        const bola = nivel.querySelector('.bola');
        bola.setAttribute('transform', `translate(${derecha * escala * 1.4} ${-adelante * escala * 1.4})`);
        bola.classList.toggle('media', incl >= 15 && incl < 30);
        bola.classList.toggle('alta', incl >= 30);
        const dirs = { adelante: adelante >= 5, atras: adelante <= -5, derecha: derecha >= 5, izquierda: derecha <= -5 };
        for (const f of nivel.querySelectorAll('.flecha')) f.classList.toggle('on', !caido && dirs[f.dataset.dir]);
    }
    if (robot.volcadoDesde === null || !caido) {
        const partes = [];
        if (Math.abs(adelante) >= 3) partes.push(`${adelante > 0 ? '↑' : '↓'} ${Math.round(Math.abs(adelante))}°`);
        if (Math.abs(derecha) >= 3) partes.push(`${derecha > 0 ? '→' : '←'} ${Math.round(Math.abs(derecha))}°`);
        const texto = caido ? '¡tumbado!' : !hayNivel ? 'de pie' : partes.length ? partes.join(' ') : 'plano';
        poner(robot, 'caido', texto, caido || incl >= 15);
    }
    // Aviso al volcar y al levantarse (haya combate en marcha o no)
    if (caido && robot.volcadoDesde === null) {
        robot.volcadoDesde = performance.now();
        cartel('¡VOLCADO!', `${TITULO[robot.id]} está tumbado`, 2500, robot.id);
        suceso(robot.id, 'ha volcado');
    } else if (!caido && robot.volcadoDesde !== null) {
        suceso(robot.id, `se ha levantado (${Math.round((performance.now() - robot.volcadoDesde) / 1000)} s tumbado)`);
        robot.volcadoDesde = null;
    }
    sprites[robot.id].classList.toggle('caido', caido);
    const hack = Number(d.hack ?? 0);
    poner(robot, 'hack', hack > 0 ? (HACKEOS[hack] ?? '').toUpperCase() : 'Sin hackeo', hack > 0);
    for (const caja of campo(robot, 'hack-anim')) {
        caja.classList.toggle('activo', hack > 0);
        caja.dataset.hack = String(hack);
    }
    sprites[robot.id].classList.toggle('hackeado', hack > 0);
    detectarPoderes(robot, d);
}

// ---------- Poderes: aura y combo (calculados en la página con la telemetría) ----------
// Cada acción suma aura; si encadenas acciones en pocos segundos sube el combo.
// El combo decide el hackeo que lanzarías con B3. Son estimaciones: el robot no cuenta puntos.
const PUNTOS_AURA = { golpe: 15, intento: 10, vuelco: 30 }; // golpe acertado, intento de volcar, vuelco logrado
const VENTANA_COMBO_MS = 6000; // tiempo máximo entre acciones para mantener el combo
const GIRO_ARMA_DEG = 25; // giro del arma entre dos muestras para contarlo como golpe
const DIST_GOLPE_MM = 200; // el rival debe estar a menos de esto
const VENTANA_IMPACTO_MS = 1000; // un giro del arma y un choque del rival cuentan como el mismo golpe si ocurren en este margen

function pintarPoderes(robot) {
    const hackCombo = Math.min(robot.combo, 6) - 1; // x2 niebla … x6 congelado
    poner(robot, 'aura', String(robot.aura));
    for (const el of campo(robot, 'aura-barra')) {
        [...el.children].forEach((seg, i) => seg.classList.toggle('on', robot.aura >= (i + 1) * 10));
    }
    poner(robot, 'falta', `Faltan ${Math.max(0, 100 - robot.aura)} de aura para lanzar un hackeo.`);
    for (const el of robot.panel.querySelectorAll('.falta')) el.hidden = robot.aura >= 100 && hackCombo < 1;
    for (const el of campo(robot, 'falta')) el.hidden = robot.aura >= 100;
    poner(robot, 'combo', `x${robot.combo}`);
    poner(robot, 'combo-hack', hackCombo >= 1 ? `Saldría «${HACKEOS[hackCombo]}».` : '');
    for (const el of campo(robot, 'listo')) el.hidden = robot.aura < 100;
}

function sumarAura(robot, tipo, texto) {
    const ahora = performance.now();
    if (combate.estado !== 'combate') return;
    robot.combo = ahora - robot.ultimoPoder <= VENTANA_COMBO_MS ? robot.combo + 1 : 1;
    robot.ultimoPoder = ahora;
    const antes = robot.aura;
    robot.aura = Math.min(100, robot.aura + PUNTOS_AURA[tipo]);
    sonido.efecto(tipo);
    if (antes < 100 && robot.aura >= 100) setTimeout(() => sonido.efecto('listo'), 450);
    suceso(robot.id, `${texto}: +${PUNTOS_AURA[tipo]} de aura, combo x${robot.combo}`);
    pintarPoderes(robot);
}

function perderCombo(robot) {
    robot.combo = 1;
    pintarPoderes(robot);
}

function detectarPoderes(robot, d) {
    const rival = robots[robot.id === 'azul' ? 'amarillo' : 'azul'];
    const arma = Number(d.arma);
    const dist = Number(d.dist);
    const caido = d.caido === '1';
    const ahora = performance.now();
    // Con el detector de choques del hub (campo imp) los golpes se confirman con el acelerómetro del rival.
    // Sin él (programa antiguo) se estima solo con el giro del arma y la distancia.
    const imp = d.imp === undefined ? null : Number(d.imp);
    robot.tieneImu = imp !== null;
    if (robot.armaAnt !== null && Number.isFinite(arma)) {
        const giro = Math.abs(arma - robot.armaAnt);
        if (giro >= GIRO_ARMA_DEG && ahora - robot.ultimoGolpe > 1500) {
            robot.ultimoGolpe = ahora;
            if (!robot.tieneImu) {
                if (dist < DIST_GOLPE_MM) sumarAura(robot, 'golpe', 'golpe acertado');
                else if (dist < 2000) sumarAura(robot, 'intento', 'intento de volcar');
            } else if (ahora - rival.ultimoImpacto < VENTANA_IMPACTO_MS) {
                rival.ultimoImpacto = -Infinity;
                sumarAura(robot, 'golpe', 'golpe acertado');
            } else {
                robot.golpePendiente = { t: ahora, cerca: dist < DIST_GOLPE_MM };
            }
        }
    }
    if (Number.isFinite(arma)) robot.armaAnt = arma;
    if (imp !== null) {
        if (robot.impAnt !== null && imp !== robot.impAnt) {
            robot.ultimoImpacto = ahora;
            const p = rival.golpePendiente;
            if (p && ahora - p.t < VENTANA_IMPACTO_MS) {
                rival.golpePendiente = null;
                robot.ultimoImpacto = -Infinity;
                sumarAura(rival, 'golpe', 'golpe acertado');
            } else if (combate.estado === 'combate') {
                suceso(robot.id, 'recibe un choque');
                sonido.efecto('choque');
            }
        }
        robot.impAnt = imp;
    }
    // Un giro del arma sin choque confirmado: si el rival estaba cerca, cuenta como intento de volcar.
    if (robot.golpePendiente && ahora - robot.golpePendiente.t >= VENTANA_IMPACTO_MS) {
        if (robot.golpePendiente.cerca) sumarAura(robot, 'intento', 'intento de volcar');
        robot.golpePendiente = null;
    }
    if (caido && !robot.caidoAnt) {
        sumarAura(rival, 'vuelco', 'vuelco logrado');
        perderCombo(robot);
    }
    robot.caidoAnt = caido;
    if (Number(d.hack ?? 0) > 0) perderCombo(robot);
    if (robot.combo > 1 && ahora - robot.ultimoPoder > VENTANA_COMBO_MS) perderCombo(robot);
}

function reiniciarPoderes() {
    for (const robot of Object.values(robots)) {
        robot.aura = 0;
        robot.combo = 1;
        robot.ultimoPoder = -Infinity;
        robot.armaAnt = null;
        robot.caidoAnt = false;
        robot.impAnt = null;
        robot.ultimoImpacto = -Infinity;
        robot.golpePendiente = null;
        pintarPoderes(robot);
    }
}

function alEvento(robot, evento) {
    if (evento.type === 'stdout') {
        robot.pendiente += robot.decoder.decode(evento.data, { stream: true });
        const lineas = robot.pendiente.split(/\r?\n/);
        robot.pendiente = lineas.pop() ?? '';
        for (const l of lineas) {
            if (l.trim()) alLinea(robot, l.trim());
        }
    } else if (evento.type === 'status') {
        const enMarcha = hasStatus(evento.flags, Status.UserProgramRunning);
        if (hasStatus(evento.flags, Status.BatteryLowVoltageWarning)) {
            poner(robot, 'aviso', 'Batería baja: cámbiala o cárgala pronto.');
        }
        if (enMarcha !== robot.enMarcha) {
            robot.enMarcha = enMarcha;
            robot.telActivada = false;
            if (enMarcha) robot.ajustes?.programaEnMarcha();
            else robot.ajustes?.programaParado();
            actualizarRobot(robot);
            if (enMarcha) {
                // Damos tiempo a que el programa arranque antes de pedir la telemetría.
                setTimeout(() => void activarTelemetria(robot), 1500);
            }
        }
    }
}

async function escribirOrden(robot, texto) {
    if (!robot.session) return;
    const datos = encoder.encode(`${texto}\n`);
    const maximo = Math.max(1, (robot.session.info.capabilities?.maxWriteSize ?? 20) - 1);
    for (let i = 0; i < datos.length; i += maximo) {
        await robot.session.writeStdin(datos.subarray(i, i + maximo));
    }
}

// Todas las órdenes de un robot salen por su cola, para que no se crucen dos envíos Bluetooth.
function mandar(robot, texto) {
    const paso = robot.cola.then(() => escribirOrden(robot, texto));
    robot.cola = paso.catch((e) => registrar(robot, `No se pudo enviar «${texto}»: ${e instanceof Error ? e.message : e}`));
    return paso;
}

async function activarTelemetria(robot) {
    if (!robot.session || !robot.enMarcha || robot.telActivada) return;
    try {
        await mandar(robot, 'VER');                 // qué programa lleva el hub
        await mandar(robot, 'TEL ON');
        robot.telActivada = true;
        registrar(robot, 'VER y TEL ON enviados');
    } catch (e) {
        registrar(robot, `No se pudo activar la telemetría: ${e instanceof Error ? e.message : e}`);
    }
}

// ---------- Conectar ----------
function actualizarRobot(robot) {
    const boton = robot.placa.querySelector('.btn-conectar');
    const arrancar = robot.panel.querySelector('.btn-arrancar');
    const conectado = robot.session !== null;
    boton.textContent = conectado ? 'Desconectar' : robot.ocupado ? 'Conectando…' : 'Conectar';
    boton.setAttribute('aria-label', `${conectado ? 'Desconectar' : 'Conectar'} el robot ${robot.id}`);
    boton.classList.toggle('sobre-color', conectado);
    boton.disabled = robot.ocupado || !('bluetooth' in navigator);
    robot.placa.classList.toggle('conectada', conectado);
    robot.placa.classList.toggle('en-marcha', conectado && robot.enMarcha);
    const reconectar = robot.placa.querySelector('.btn-reconectar');
    reconectar.hidden = conectado || robot.device === null;
    reconectar.disabled = robot.ocupado;
    arrancar.hidden = !conectado || robot.enMarcha;
    const envio = robot.enviar?.querySelector('.enviar-script');
    if (envio) envio.disabled = !conectado || robot.ocupado || robot.subiendo;
    if (!conectado) {
        ponerLleva(robot, '');
        ponerPrograma(robot, '');
    }
    pintarEnvio(robot);
    const nombre = robot.session?.info.name || robot.device?.name || 'hub';
    const estado = !conectado ? 'Sin conectar' : robot.enMarcha ? `${nombre}, en marcha` : `${nombre}, programa parado`;
    for (const e of campo(robot, 'conexion')) {
        e.textContent = estado;
        e.classList.toggle('ok', conectado && robot.enMarcha);
    }
    sprites[robot.id]?.classList.toggle('desconectado', !conectado);
    if (robot.col) {
        robot.col.querySelector('[data-accion="arrancar"]').disabled = !conectado || robot.enMarcha;
        robot.col.querySelector('[data-accion="parar"]').disabled = !conectado || !robot.enMarcha;
        for (const el of robot.col.querySelectorAll('[data-form] input, [data-form] button[type="submit"]')) el.disabled = !conectado;
        robot.ajustes?.habilitar(conectado);
        robot.mando?.habilitar(conectado);
    }
}

async function conectar(robot, mismoHub = false) {
    robot.ocupado = true;
    poner(robot, 'aviso', '');
    actualizarRobot(robot);
    try {
        // «Reconectar» reutiliza el hub de antes sin volver a abrir el selector.
        const device = mismoHub && robot.device ? robot.device : await requestPybricksBleDevice();
        if (device === null) return;
        const otro = robot.id === 'azul' ? robots.amarillo : robots.azul;
        if (otro.device && otro.device.id === device.id) {
            registrar(robot, `Ese hub ya está conectado como ${NOMBRE[otro.id]}.`);
            poner(robot, 'aviso', `Ese hub ya está conectado como ${otro.id}. Elige otro.`);
            return;
        }
        registrar(robot, `Conectando con ${device.name ?? 'el hub'}…`);
        const transport = await BlePybricksTransport.connect(device);
        robot.device = device;
        robot.session = new HubSession(transport, {
            onProtocolError: (e) => registrar(robot, `Protocolo: ${e.message}`),
        });
        robot.session.onEvent((ev) => alEvento(robot, ev));
        device.addEventListener('gattserverdisconnected', () => alDesconectar(robot));
        registrar(robot, `Conectado: ${robot.session.info.name || device.name}, firmware ${robot.session.info.firmwareVersion}`);
        suceso(robot.id, 'conectado');
    } catch (e) {
        registrar(robot, `Error al conectar: ${e instanceof Error ? e.message : e}`);
        poner(robot, 'aviso', 'No se ha podido conectar. Apaga y enciende el hub, acércalo y vuelve a pulsar Conectar.');
        robot.session = null;
    } finally {
        robot.ocupado = false;
        actualizarRobot(robot);
        void activarTelemetria(robot);
    }
}

async function desconectar(robot) {
    const s = robot.session;
    robot.session = null;
    robot.enMarcha = false;
    robot.ajustes?.alDesconectar();
    try {
        await s?.disconnect();
    } catch (e) {
        registrar(robot, e instanceof Error ? e.message : String(e));
    }
    actualizarRobot(robot);
}

function alDesconectar(robot) {
    if (robot.session === null) return;
    robot.session = null;
    robot.enMarcha = false;
    robot.volcadoDesde = null;
    robot.ajustes?.alDesconectar();
    poner(robot, 'aviso', 'Se ha cortado la conexión. Pulsa Reconectar.');
    registrar(robot, 'Se ha desconectado.');
    consola(robot, '· Se ha desconectado.', 'sis');
    suceso(robot.id, 'se ha desconectado');
    actualizarRobot(robot);
}

async function arrancar(robot) {
    try {
        await robot.session?.startProgram();
        registrar(robot, 'Programa arrancado.');
    } catch (e) {
        registrar(robot, `No se pudo arrancar: ${e instanceof Error ? e.message : e}`);
        poner(robot, 'aviso', 'No ha arrancado. Envíale un programa desde el Taller.');
    }
}

// ---------- Scripts: biblioteca, edición y envío ----------
// Todo vive en memoria (sin almacenamiento del navegador): para conservar un script, Descargar.
const biblioteca = PROGRAMAS_REPO.map((p) => ({ nombre: p.nombre, texto: p.texto }));
const selScript = $('lista-scripts');
let elegidoN = 0;

// Qué hace cada programa del repositorio; en los demás se usa el primer comentario del archivo.
const DESCRIPCION = {
    'sumo_master_v2.py': 'Combate de sumo, con martillo o con elevador y pala',
    'equilibrista.py': 'Dos ruedas: se levanta solo y se maneja con el mando',
    'robot_libre.py': 'La base de los robots que creas con el asistente',
    'explorador.py': 'Mira qué hay enchufado en cada puerto',
};
function describir(p) {
    if (DESCRIPCION[p.nombre]) return DESCRIPCION[p.nombre];
    const linea = p.texto.split('\n', 12).find((l) => /^#.*\p{L}{3}/u.test(l));
    return linea ? linea.replace(/^[^\p{L}\d]+|[^\p{L}\d)?!]+$/gu, '').slice(0, 70) : 'Programa tuyo';
}

function scriptElegido() {
    return biblioteca[elegidoN] ?? null;
}

function pintarBiblioteca(elegir = elegidoN) {
    elegidoN = Math.min(Number(elegir) || 0, Math.max(0, biblioteca.length - 1));
    selScript.replaceChildren(
        ...biblioteca.map((p, i) => {
            const etiqueta = document.createElement('label');
            etiqueta.className = 'ejemplar';
            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'programa';
            radio.checked = i === elegidoN;
            radio.addEventListener('change', () => {
                pintarBiblioteca(i);
                selScript.querySelector('input:checked')?.focus();
            });
            const caja = document.createElement('span');
            const nombre = document.createElement('b');
            nombre.textContent = p.nombre;
            const que = document.createElement('small');
            que.textContent = describir(p);
            caja.append(nombre, que);
            etiqueta.append(radio, caja);
            return etiqueta;
        }),
    );
    for (const id of ['editar-script', 'descargar-script', 'renombrar-script', 'duplicar-script', 'borrar-script']) {
        $(id).disabled = biblioteca.length === 0;
    }
    for (const robot of Object.values(robots)) actualizarRobot(robot);
    const elegido = scriptElegido();
    $('asistente-editar').hidden = !(elegido && estadoDesdePy(elegido.texto));
}

function nombreLibre(base) {
    const limpio = base.trim().replace(/[\\/:*?"<>|]/g, '_');
    const nombre = limpio.toLowerCase().endsWith('.py') ? limpio : `${limpio}.py`;
    const raiz = nombre.slice(0, -3);
    let candidato = nombre;
    for (let n = 2; biblioteca.some((p) => p.nombre === candidato); n++) candidato = `${raiz} (${n}).py`;
    return candidato;
}

function ponerLleva(robot, texto) {
    poner(robot, 'lleva', texto ? `Lleva ${texto}` : '');
}

// Qué programa lleva el hub: decide qué pestañas y botones tienen sentido.
function ponerPrograma(robot, nombre) {
    if (robot.programa === nombre) return;
    robot.programa = nombre;
    pintarEnvio(robot);
    if (nombre === 'equilibrista') abrirPestana(robot, 'equilibrio');
}

function pintarEnvio(robot) {
    if (!robot.col) return;
    const p = scriptElegido();
    robot.enviar.querySelector('.envio-texto').textContent = robot.subiendo ? 'Preparando…' : p ? `Enviar ${p.nombre}` : 'Enviar';
    robot.enviar.querySelector('.campo-tipo').hidden = !p || !/^TIPO_DE_BOT\s*=/m.test(p.texto);
    const eq = robot.programa ? robot.programa === 'equilibrista' : p?.nombre.startsWith('equilibrista') === true;
    robot.col.classList.toggle('es-equilibrista', eq);
    robot.col.querySelector('[data-tab="equilibrio"]').hidden = !eq;
    robot.col.querySelector('[data-tab="bailes"]').hidden = eq;
    if (robot.col.querySelector('[aria-selected="true"]')?.hidden) abrirPestana(robot, 'mando');
}

function abrirPestana(robot, clave, foco = false) {
    for (const t of robot.col.querySelectorAll('[role="tab"]')) {
        const si = t.dataset.tab === clave;
        t.setAttribute('aria-selected', String(si));
        t.tabIndex = si ? 0 : -1;
        if (si && foco) t.focus();
    }
    for (const x of robot.col.querySelectorAll('[data-panel]')) x.hidden = x.dataset.panel !== clave;
    const salida = robot.col.querySelector('[data-consola]');
    salida.scrollTop = salida.scrollHeight;
}

// Balanza del equilibrista: 0 = en equilibrio, − = hacia la bola, + = cae hacia delante
function pintarBalanza(robot, grados) {
    const b = robot.col?.querySelector('[data-campo="balanza"]');
    if (!b) return;
    b.style.setProperty('--grados', String(Math.max(-45, Math.min(45, grados))));
    b.classList.toggle('centrada', Math.abs(grados) < 3);
    poner(robot, 'medida', `${grados.toFixed(Number.isInteger(grados) ? 0 : 1).replace('.', ',')}°`);
}

function descargarScript() {
    const p = scriptElegido();
    if (!p) return;
    const url = URL.createObjectURL(new Blob([p.texto], { type: 'text/x-python' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = p.nombre;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function enviarScript(robot) {
    const p = scriptElegido();
    if (!p || !robot.session || robot.subiendo) return;
    if (combate.estado === 'cuenta' || combate.estado === 'combate') {
        registrar(robot, 'No se envía un script con el combate en marcha. Pausa o termina el combate.');
        poner(robot, 'aviso', 'Hay un combate en marcha. Páusalo o termínalo antes de enviar un programa.');
        return;
    }
    const tipo = robot.enviar.querySelector('.tipo-robot').value;
    const texto = tipo ? fijarAjuste(p.texto, 'TIPO_DE_BOT', tipo) : p.texto;
    const progreso = robot.enviar.querySelector('.progreso');
    const rotulo = robot.enviar.querySelector('.envio-texto');
    robot.subiendo = true;
    poner(robot, 'aviso', '');
    actualizarRobot(robot);
    try {
        registrar(robot, `Enviando ${p.nombre}${tipo ? ` (TIPO_DE_BOT = ${tipo})` : ''}…`);
        const r = await subirPrograma(robot.session, texto, {
            enMarcha: robot.enMarcha,
            alEstado: (t) => { rotulo.textContent = progreso.textContent = t; },
            alProgreso: (x) => {
                rotulo.textContent = `Enviando… ${Math.round(x * 100)} %`;
                robot.enviar.style.setProperty('--avance', String(x));
            },
        });
        progreso.textContent = '';
        robot.telActivada = false;
        registrar(robot, `${p.nombre} enviado (${r.bytes} bytes) y en marcha.`);
        suceso(robot.id, `recibe ${p.nombre}`);
        // El estado "en marcha" llega solo; este aviso cubre el caso de que no cambie.
        setTimeout(() => void activarTelemetria(robot), 2500);
    } catch (e) {
        progreso.textContent = '';
        registrar(robot, `No se pudo enviar: ${e instanceof Error ? e.message : e}`);
        poner(robot, 'aviso', `No se ha enviado ${p.nombre}: ${e instanceof Error ? e.message : e}`);
    } finally {
        robot.subiendo = false;
        robot.enviar.style.removeProperty('--avance');
        actualizarRobot(robot);
    }
}

function iniciarScripts() {
    pintarBiblioteca(0);
    const editor = $('editor-script');
    $('abrir-script').addEventListener('click', () => $('archivo-script').click());
    $('archivo-script').addEventListener('change', async (e) => {
        for (const f of e.target.files ?? []) {
            biblioteca.push({ nombre: nombreLibre(f.name), texto: await f.text() });
        }
        e.target.value = '';
        pintarBiblioteca(biblioteca.length - 1);
    });
    $('descargar-script').addEventListener('click', descargarScript);
    $('duplicar-script').addEventListener('click', () => {
        const p = scriptElegido();
        if (!p) return;
        biblioteca.push({ nombre: nombreLibre(p.nombre.replace(/\.py$/i, '') + ' (copia)'), texto: p.texto });
        pintarBiblioteca(biblioteca.length - 1);
    });
    $('renombrar-script').addEventListener('click', async () => {
        const p = scriptElegido();
        const nuevo = p && (await preguntar({ titulo: 'Cambiar nombre', valor: p.nombre, aceptar: 'Cambiar nombre' }));
        if (!p || !nuevo?.trim()) return;
        const i = biblioteca.indexOf(p);
        biblioteca.splice(i, 1);
        p.nombre = nombreLibre(nuevo);
        biblioteca.splice(i, 0, p);
        pintarBiblioteca(i);
    });
    $('borrar-script').addEventListener('click', async () => {
        const p = scriptElegido();
        if (!p) return;
        const texto = PROGRAMAS_REPO.some((x) => x.nombre === p.nombre) ? 'Volverá a salir al recargar la página.' : 'Si no lo has descargado, se pierde.';
        if (!(await preguntar({ titulo: `¿Quitar ${p.nombre}?`, texto, aceptar: 'Quitar' }))) return;
        const i = biblioteca.indexOf(p);
        biblioteca.splice(i, 1);
        pintarBiblioteca(i);
    });
    $('editar-script').addEventListener('click', () => {
        const p = scriptElegido();
        if (!p) return;
        $('editor-nombre').textContent = p.nombre;
        $('editor-texto').value = p.texto;
        editor.showModal();
        $('editor-texto').setSelectionRange(0, 0);
        $('editor-texto').scrollTop = 0;
    });
    $('editor-guardar').addEventListener('click', () => {
        const p = scriptElegido();
        if (p) p.texto = $('editor-texto').value;
        editor.close();
        pintarBiblioteca();
    });
    $('editor-cancelar').addEventListener('click', () => editor.close());
    for (const robot of Object.values(robots)) {
        robot.enviar.querySelector('.enviar-script').addEventListener('click', () => void enviarScript(robot));
    }
}

// ---------- Árbitro: reloj y puntos ----------
const combate = { estado: 'preparados', restante: 120, ultimo: 0, puntos: { azul: 0, amarillo: 0 }, historial: [] };

// Tipos de combate: 1, 3 y 5 puntos (gana el primero en llegar), por tiempo (más puntos al acabar el reloj)
// y supervivencia (sin límite de puntos ni de tiempo: pierde quien sale del dojo).
const REGLAS = {
    1: 'Gana quien haga el primer punto',
    3: 'Gana quien llegue antes a 3 puntos',
    5: 'Gana quien llegue antes a 5 puntos',
    tiempo: 'Gana quien tenga más puntos al acabar el reloj',
    supervivencia: 'Sin reloj: pierde quien salga del dojo',
};

function tipo() {
    return document.querySelector('input[name="tipo"]:checked').value;
}

function objetivo() {
    const n = Number(tipo());
    return Number.isFinite(n) ? n : 0; // 0: no se gana por puntos
}

function tiempoInicial() {
    return tipo() === 'supervivencia' ? 0 : Number(document.querySelector('input[name="duracion"]:checked').value);
}

// Orbes del dragón: una por punto que hay que ganar (7 si no hay objetivo, y se ven los que se vayan consiguiendo)
function dibujarOrbes() {
    const n = objetivo() || 7;
    for (const robot of Object.values(robots)) {
        const caja = robot.panel.querySelector('.orbes');
        caja.classList.toggle('muchas', n > 5);
        caja.replaceChildren(
            ...Array.from({ length: n }, (_, i) => {
                const o = document.createElement('i');
                o.className = 'orbe';
                o.textContent = NUMERO_KANJI[i] ?? String(i + 1); // cada orbe lleva su número en japonés
                return o;
            }),
        );
    }
}

function formatoReloj(seg) {
    const s = Math.max(0, Math.ceil(seg));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function formatoPuntos(p) {
    return String(p);
}

function pintarCombate() {
    pintarTiempo();
    const textos = { preparados: 'Preparados', cuenta: '¡Atención!', combate: 'Combate', pausa: 'Pausa', fin: 'Fin' };
    document.querySelector('.dojo').dataset.estado = combate.estado;
    $('estado-combate').textContent = textos[combate.estado];
    for (const id of ['azul', 'amarillo']) {
        poner(robots[id], 'puntos', formatoPuntos(combate.puntos[id]));
        robots[id].panel.querySelectorAll('.orbe').forEach((orbe, i) => orbe.classList.toggle('llena', combate.puntos[id] > i));
    }
    for (const id of ['azul', 'amarillo']) {
        $(`punto-${id}`).disabled = combate.estado === 'fin' || combate.estado === 'cuenta';
    }
    $('hajime').disabled = combate.estado === 'combate' || combate.estado === 'cuenta' || combate.estado === 'fin';
    $('pausa').disabled = combate.estado !== 'combate' && combate.estado !== 'pausa';
    $('pausa').textContent = combate.estado === 'pausa' ? 'Seguir sin cuenta atrás' : 'Pausa';
    // Un solo botón principal cada vez: empezar, pausar o hacer otro combate
    $('hajime').hidden = combate.estado === 'combate' || combate.estado === 'fin';
    $('pausa').hidden = $('pausa').disabled;
    $('pausa').classList.toggle('menor', combate.estado === 'pausa');
    $('reiniciar').textContent = combate.estado === 'fin' ? 'Otro combate' : 'Empezar de nuevo';
    $('reiniciar').classList.toggle('gigante', combate.estado === 'fin');
    $('reiniciar').classList.toggle('secundario', combate.estado !== 'fin');
    $('reiniciar').hidden = combate.estado === 'preparados' && combate.historial.length === 0;
    $('deshacer').hidden = $('deshacer').disabled;
    $('deshacer').disabled = combate.historial.length === 0;
    $('duracion').disabled = combate.estado !== 'preparados';
    $('tipo').disabled = combate.estado !== 'preparados';
    const superv = tipo() === 'supervivencia';
    $('duracion').hidden = superv;
    $('regla').textContent = REGLAS[tipo()];
    for (const id of ['azul', 'amarillo']) {
        $(`sacado-${id}`).hidden = !superv;
        $(`sacado-${id}`).disabled = combate.estado !== 'combate' && combate.estado !== 'pausa';
    }
}

// Pide a cada robot conectado su baile (1 = inicio, 2 = victoria) y espera a saber cuánto dura.
// Un robot sin ese baile grabado (o con un programa antiguo) responde enseguida y no baila.
function pedirBaile(robot, n) {
    if (!robot.session || !robot.enMarcha) return Promise.resolve(0);
    return new Promise((resolver) => {
        const fin = (ms) => {
            robot.esperaBaile = null;
            clearTimeout(t);
            resolver(ms);
        };
        const t = setTimeout(() => fin(0), 1500);
        robot.esperaBaile = fin;
        void mandar(robot, `BAILE ${n}`);
    });
}

async function hajime() {
    sonido.activar();
    const desdeCero = combate.estado === 'preparados';
    if (desdeCero) {
        combate.restante = tiempoInicial();
    }
    combate.estado = 'cuenta';
    pintarCombate();
    if (desdeCero) {
        // Presentación: los robots que tengan baile de inicio lo bailan antes de la cuenta atrás
        const duraciones = await Promise.all(Object.values(robots).map((r) => pedirBaile(r, 1)));
        const largo = Math.max(0, ...duraciones);
        if (largo > 0) {
            cartel('¡A bailar!', 'Entran los luchadores', largo);
            await new Promise((r) => setTimeout(r, largo + 500));
        }
        if (combate.estado !== 'cuenta') return; // el árbitro reinició mientras bailaban
    }
    let n = 3;
    const paso = () => {
        if (n > 0) {
            cartel(String(n), '', 900);
            sonido.efecto('tic');
            n -= 1;
            setTimeout(paso, 1000);
        } else {
            cartel('¡Hajime!', '', 1200);
            sonido.efecto('hajime');
            sonido.musica(true);
            combate.estado = 'combate';
            combate.ultimo = performance.now();
            suceso(null, '¡Hajime! empieza el combate');
            pintarCombate();
        }
    };
    paso();
}

function terminar(motivo, ganador = null) {
    combate.estado = 'fin';
    sonido.musica(false);
    sonido.efecto('fin');
    const { azul, amarillo } = combate.puntos;
    let texto = 'Empate';
    if (azul > amarillo) texto = 'Gana azul';
    if (amarillo > azul) texto = 'Gana amarillo';
    if (ganador !== null) texto = `Gana ${ganador}`;
    cartel(texto, motivo, 6000, ganador ?? (azul > amarillo ? 'azul' : amarillo > azul ? 'amarillo' : ''));
    suceso(null, `${texto} (${motivo})`);
    pintarCombate();
    // El ganador baila su victoria si la tiene grabada
    const quien = ganador ?? (azul > amarillo ? 'azul' : amarillo > azul ? 'amarillo' : null);
    if (quien) setTimeout(() => void pedirBaile(robots[quien], 2), 1500);
}

function punto(id) {
    if (combate.estado === 'fin') return;
    combate.puntos[id] += 1;
    combate.historial.push(id);
    const meta = objetivo() > 0 && combate.puntos[id] >= objetivo();
    cartel(meta ? '¡Ippon!' : '¡Punto!', `${TITULO[id]} lleva ${combate.puntos[id]}`, 1500, id);
    sonido.efecto('punto');
    suceso(id, 'punto (árbitro)');
    pintarCombate();
    if (meta) setTimeout(() => terminar(objetivo() === 1 ? 'Primer punto' : `Llega a ${objetivo()} puntos`), 1600);
}

function deshacer() {
    const id = combate.historial.pop();
    if (!id) return;
    combate.puntos[id] -= 1;
    if (combate.estado === 'fin') combate.estado = combate.restante > 0 ? 'pausa' : 'fin';
    suceso(id, 'punto anulado');
    pintarCombate();
}

function reiniciar() {
    combate.estado = 'preparados';
    sonido.musica(false);
    combate.restante = tiempoInicial();
    combate.puntos = { azul: 0, amarillo: 0 };
    combate.historial = [];
    $('sucesos').textContent = '';
    reiniciarPoderes();
    pintarCombate();
}

setInterval(() => {
    if (combate.estado !== 'combate') return;
    const ahora = performance.now();
    const dt = (ahora - combate.ultimo) / 1000;
    combate.ultimo = ahora;
    if (tipo() === 'supervivencia') {
        combate.restante += dt; // cuenta hacia arriba: cuánto se aguanta en el dojo
        pintarCombate();
        return;
    }
    combate.restante -= dt;
    if (combate.restante <= 0) {
        combate.restante = 0;
        terminar('Se acabó el tiempo');
    }
    pintarCombate();
}, 200);

// Tiempo que lleva cada robot tumbado, en su panel
setInterval(() => {
    for (const robot of Object.values(robots)) {
        if (robot.volcadoDesde !== null) {
            poner(robot, 'caido', `¡tumbado! ${Math.round((performance.now() - robot.volcadoDesde) / 1000)} s`, true);
        }
    }
}, 500);

// ---------- Taller: consola, ajustes y mando de cada robot ----------
function consola(robot, texto, clase = '') {
    const pre = robot.col?.querySelector('[data-consola]');
    if (!pre) return;
    const linea = document.createElement('span');
    linea.className = clase;
    linea.textContent = `${texto}\n`;
    pre.append(linea);
    while (pre.childNodes.length > 400) pre.firstChild.remove();
    pre.scrollTop = pre.scrollHeight;
    if (!/^(MEDIR |> |OK ver |OK bailes )/.test(texto)) poner(robot, 'ultima', texto.replace(/^(· |OK )/, ''), texto.startsWith('ERR') || texto.startsWith('✗'));
}

const TECLAS = {
    azul: { mover: { arriba: 'w', abajo: 's', izq: 'a', der: 'd' }, botones: { ' ': 'B1', g: 'B4', e: 'B3', m: 'B2' } },
    amarillo: { mover: { arriba: 'arrowup', abajo: 'arrowdown', izq: 'arrowleft', der: 'arrowright' }, botones: { enter: 'B1' } },
};

function iniciarTaller() {
    for (const robot of Object.values(robots)) {
        const col = robot.col;
        if (!col) continue;
        const tabs = col.querySelector('[role="tablist"]');
        tabs.addEventListener('click', (e) => {
            const t = e.target.closest('[role="tab"]');
            if (t) abrirPestana(robot, t.dataset.tab);
        });
        tabs.addEventListener('keydown', (e) => {
            const paso = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (!paso) return;
            e.preventDefault();
            e.stopPropagation(); // las flechas también conducen el amarillo
            const lista = [...tabs.querySelectorAll('[role="tab"]:not([hidden])')];
            const i = lista.indexOf(document.activeElement);
            abrirPestana(robot, lista[(i + paso + lista.length) % lista.length].dataset.tab, true);
        });
        abrirPestana(robot, 'mando');
        const sistema = (t) => consola(robot, `· ${t}`, 'sis');
        robot.ajustes = crearAjustes({ raiz: col, robot: robot.id, enviar: (t) => mandar(robot, t), sistema });
        robot.mando = crearMando({ raiz: col, enviar: (t) => mandar(robot, t), teclas: TECLAS[robot.id], activo: () => vista === 'taller' });
        col.querySelector('[data-accion="arrancar"]').addEventListener('click', () => void arrancar(robot));
        col.querySelector('[data-accion="parar"]').addEventListener('click', async () => {
            try {
                await robot.session?.stopProgram();
                consola(robot, '· Programa parado.', 'sis');
            } catch (e) {
                consola(robot, `✗ ${e instanceof Error ? e.message : e}`, 'sis');
            }
        });
        const form = col.querySelector('[data-form]');
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const caja = form.querySelector('[data-texto]');
            const texto = caja.value.trim();
            if (!texto || !robot.session) return;
            caja.value = '';
            if (!robot.enMarcha) consola(robot, '· El programa no está en marcha: nadie responde. Pulsa «Arrancar».', 'sis');
            void mandar(robot, texto);
        });
        col.querySelector('[data-copiar-datos]')?.addEventListener('click', () => {
            const texto = robot.datosP.join('\n');
            navigator.clipboard
                .writeText(texto)
                .then(() => {
                    consola(robot, `· ${robot.datosP.length} líneas de datos copiadas: pégalas en el chat.`, 'sis');
                    robot.datosP = [];
                    poner(robot, 'datosp', '0 líneas');
                })
                .catch(() => consola(robot, '✗ No se pudieron copiar los datos.', 'sis'));
        });
        form.querySelector('[data-limpiar]').addEventListener('click', () => {
            col.querySelector('[data-consola]').textContent = '';
        });
        actualizarRobot(robot);
    }
    const rueda = $('rueda');
    const config = $('config');
    rueda?.addEventListener('click', () => {
        $('config-navegador').textContent = 'bluetooth' in navigator ? 'Puede conectar con los robots' : 'No puede conectar: usa Chrome o Edge';
        config.showModal();
    });
    $('config-cerrar')?.addEventListener('click', () => config.close());
}

// ---------- Asistente «Nuevo robot» ----------
let asistente = null;
function textoRepo(nombre) {
    return PROGRAMAS_REPO.find((p) => p.nombre === nombre)?.texto ?? '';
}
function verAsistente(abierto) {
    $('asistente').hidden = !abierto;
    document.querySelector('.taller-cols').hidden = abierto;
    $('programas').hidden = abierto;
    if (abierto) window.scrollTo({ top: 0 });
}
function iniciarAsistente() {
    asistente = crearAsistente({
        raiz: $('asistente'),
        robots,
        subir: async (robot, texto, alEstado) => {
            if (combate.estado === 'cuenta' || combate.estado === 'combate') throw new Error('hay un combate en marcha en el Dojo');
            robot.subiendo = true;
            actualizarRobot(robot);
            try {
                await subirPrograma(robot.session, texto, {
                    enMarcha: robot.enMarcha,
                    alEstado,
                    alProgreso: (x) => alEstado(`Enviando… ${Math.round(x * 100)} %`),
                });
                robot.telActivada = false;
                registrar(robot, 'Explorador del asistente enviado y en marcha.');
            } finally {
                robot.subiendo = false;
                actualizarRobot(robot);
            }
        },
        mandar: (robot, texto) => mandar(robot, texto),
        anadirPrograma: (nombre, texto) => {
            const i = biblioteca.findIndex((p) => p.nombre === nombre);
            if (i >= 0) biblioteca[i].texto = texto;
            else biblioteca.push({ nombre, texto });
            pintarBiblioteca(i >= 0 ? i : biblioteca.length - 1);
        },
        motorGenerico: () => textoRepo('robot_libre.py'),
        explorador: () => textoRepo('explorador.py'),
        cerrar: () => verAsistente(false),
    });
    $('asistente-nuevo').addEventListener('click', () => {
        asistente.abrir();
        verAsistente(true);
    });
    $('asistente-editar').addEventListener('click', () => {
        const p = scriptElegido();
        const estado = p && estadoDesdePy(p.texto);
        if (!estado) return;
        asistente.abrir(estado);
        verAsistente(true);
    });
}

// ---------- Vistas: TALLER y DOJO en la misma página (las conexiones no se cortan) ----------
let vista = 'taller';
function mostrarVista() {
    vista = location.hash === '#dojo' ? 'dojo' : 'taller';
    $('vista-taller').hidden = vista !== 'taller';
    $('vista-dojo').hidden = vista !== 'dojo';
    document.querySelector('.app').classList.toggle('en-taller', vista === 'taller');
    document.querySelector('.app').classList.toggle('en-dojo', vista === 'dojo');
    for (const a of document.querySelectorAll('.pantalla')) {
        const activa = a.dataset.vista === vista;
        a.classList.toggle('activa', activa);
        if (activa) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
    }
}
window.addEventListener('hashchange', mostrarVista);
// Recargar o cerrar la página corta el Bluetooth: se avisa si hay algún robot conectado.
window.addEventListener('beforeunload', (e) => {
    if (Object.values(robots).some((r) => r.session !== null)) e.preventDefault();
});

// ---------- Arranque ----------
dibujarRadar();
dibujarOrbes();
pintarCombate();
reiniciarPoderes();
$('hajime').addEventListener('click', hajime);
$('pantalla-completa').addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => undefined);
});
$('pausa').addEventListener('click', () => {
    if (combate.estado === 'combate') {
        combate.estado = 'pausa';
        sonido.musica(false);
    } else if (combate.estado === 'pausa') {
        combate.estado = 'combate';
        combate.ultimo = performance.now();
        sonido.musica(true);
    }
    pintarCombate();
});
$('punto-azul').addEventListener('click', () => punto('azul'));
$('punto-amarillo').addEventListener('click', () => punto('amarillo'));
$('deshacer').addEventListener('click', deshacer);
document.addEventListener('keyup', (e) => {
    if (vista !== 'dojo') return;
    if (e.key === ' ' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) e.preventDefault();
});
// Atajos de teclado del árbitro (no actúan al escribir en un campo)
document.addEventListener('keydown', (e) => {
    if (vista !== 'dojo') return; // en el Taller el teclado mueve los robots
    const t = e.target;
    if (t instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) && t.type !== 'radio' && t.type !== 'checkbox') return;
    if (document.querySelector('dialog[open]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'a') $('punto-azul').click();
    else if (k === 'l') $('punto-amarillo').click();
    else if (k === 'z') $('deshacer').click();
    else if (k === ' ') {
        e.preventDefault(); // evita que el espacio pulse el botón que tenga el foco
        if (t instanceof HTMLButtonElement) t.blur();
        if (!$('hajime').disabled) $('hajime').click();
        else $('pausa').click();
    }
});
$('reiniciar').addEventListener('click', reiniciar);
$('duracion').addEventListener('change', () => {
    combate.restante = tiempoInicial();
    pintarCombate();
});
$('tipo').addEventListener('change', () => {
    combate.restante = tiempoInicial();
    dibujarOrbes();
    pintarCombate();
});
for (const id of ['azul', 'amarillo']) {
    $(`sacado-${id}`).addEventListener('click', () => {
        if (combate.estado !== 'combate' && combate.estado !== 'pausa') return;
        suceso(id, 'sale del dojo');
        terminar(`El ${id} sale del dojo. Aguantó ${formatoReloj(combate.restante)}`, id === 'azul' ? 'amarillo' : 'azul');
    });
}
$('snd-musica').addEventListener('change', (e) => {
    sonido.activar();
    sonido.ponerMusica(e.target.checked);
});
$('snd-efectos').addEventListener('change', (e) => {
    sonido.activar();
    sonido.ponerEfectos(e.target.checked);
    sonido.efecto('punto');
});
$('limpiar').addEventListener('click', () => {
    $('registro').textContent = '';
});
$('copiar').addEventListener('click', () => {
    navigator.clipboard.writeText($('registro').textContent ?? '').catch(() => undefined);
});

for (const robot of Object.values(robots)) {
    actualizarRobot(robot);
    if (!('bluetooth' in navigator)) {
        continue;
    }
    robot.placa.querySelector('.btn-conectar').addEventListener('click', () => {
        void (robot.session ? desconectar(robot) : conectar(robot));
    });
    robot.panel.querySelector('.btn-arrancar').addEventListener('click', () => void arrancar(robot));
    robot.placa.querySelector('.btn-reconectar').addEventListener('click', () => void conectar(robot, true));
}
if (!('bluetooth' in navigator)) {
    $('aviso-navegador').hidden = false;
}
iniciarAsistente();
iniciarScripts();
iniciarTaller();
mostrarVista();
