// App BRICKSUMO: una sola página con dos vistas, TALLER y DOJO.
// Conecta dos hubs Pybricks a la vez por Web Bluetooth. Al cambiar de vista no se recarga la
// página, así que las conexiones siguen vivas. El Taller tiene una columna por robot (mando,
// ajustes, pruebas y consola); el Dojo enseña la telemetría (TEL ON) y lleva el árbitro.
// No guarda nada en el navegador.

import {
    BlePybricksTransport,
    requestPybricksBleDevice,
} from '../../src/adapters/ble-pybricks.ts';
import { Status, hasStatus } from '../../src/protocol/ble-pybricks.ts';
import { HubSession } from '../../src/session/hub-session.ts';
import { PROGRAMAS_REPO } from '../programas.js';
import * as sonido from './sonido.js';
import { fijarAjuste, subirPrograma } from '../subida.js';
import { crearAjustes } from '../banco/ajustes.js';
import { crearMando } from '../banco/mando.js';
import { crearAsistente, estadoDesdePy } from '../asistente/asistente.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const encoder = new TextEncoder();

const NOMBRE = { azul: 'AZUL', amarillo: 'AMARILLO' };
const HACKEOS = ['—', 'niebla', 'barro', 'mando loco', 'arma dormida', 'congelado'];
const ICONO_HACK = ['', '🌫️', '🟫', '🌀', '💤', '🧊'];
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
        datosP: [], // datos rápidos del equilibrista (líneas «P …»)
    };
}
const robots = { azul: nuevoRobot('azul'), amarillo: nuevoRobot('amarillo') };

function campo(robot, nombre) {
    return [
        ...robot.placa.querySelectorAll(`[data-campo="${nombre}"]`),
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
    t.textContent = $('reloj').textContent;
    li.append(t);
    if (robotId) {
        const quien = document.createElement('span');
        quien.className = robotId;
        quien.textContent = `${NOMBRE[robotId]} `;
        li.append(quien);
    }
    li.append(texto);
    const lista = $('sucesos');
    lista.prepend(li);
    while (lista.children.length > 4) {
        lista.lastElementChild.remove();
    }
}

let temporizadorCartel = null;
function cartel(texto, detalle = '', ms = 1500) {
    const el = $('cartel');
    el.textContent = texto;
    if (detalle) {
        const s = document.createElement('small');
        s.textContent = detalle;
        el.append(s);
    }
    el.hidden = false;
    clearTimeout(temporizadorCartel);
    temporizadorCartel = setTimeout(() => {
        el.hidden = true;
    }, ms);
}

// ---------- Radar (tatami Ø 100 cm a escala) ----------
const K = 196 / 500; // píxeles por milímetro
const CX = 360;
const CY = 210;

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
    const defs = el('defs', {}, svg);
    const g = el('linearGradient', { id: 'barrido', x1: 0, y1: 0, x2: 1, y2: 0 }, defs);
    el('stop', { offset: 0, 'stop-color': '#6FF0A6', 'stop-opacity': 0 }, g);
    el('stop', { offset: 1, 'stop-color': '#6FF0A6', 'stop-opacity': 0.28 }, g);

    el('rect', { x: 110, y: 0, width: 500, height: 420, rx: 16, fill: '#1b2623' }, svg);
    el('circle', { cx: CX, cy: CY, r: 500 * K, fill: '#4a5622' }, svg);
    el('circle', { cx: CX, cy: CY, r: 475 * K, fill: 'none', stroke: '#FF5A6A', 'stroke-width': 50 * K }, svg);
    for (const [rc, color] of [[150, '#3DDC84'], [300, '#4C8DFF'], [400, '#FFD23F']]) {
        el('circle', { cx: CX, cy: CY, r: rc * K, fill: 'none', stroke: color, 'stroke-width': 25 * K, opacity: 0.85 }, svg);
    }
    for (const a of [0, 90, 180, 270]) {
        for (const [r1, r2] of [[162.5, 287.5], [312.5, 387.5], [412.5, 450]]) {
            el('rect', {
                x: r1 * K, y: -10 * K, width: (r2 - r1) * K, height: 20 * K,
                fill: '#0B0B0B', stroke: '#3A3A3A', 'stroke-width': 0.8,
                transform: `translate(${CX} ${CY}) rotate(${a})`,
            }, svg);
        }
    }
    for (const x of [-60, 45]) {
        el('rect', { x: CX + x * K, y: CY - 50 * K, width: 15 * K, height: 100 * K, fill: '#BDBDBD', opacity: 0.7 }, svg);
    }
    el('path', { class: 'barrido', d: `M${CX} ${CY} L${CX + 196} ${CY} A196 196 0 0 0 ${CX + 138} ${CY - 139} Z`, fill: 'url(#barrido)' }, svg);

    // Posición fija en las líneas de salida hasta la capa 4 (posición real).
    sprites.azul = robotSvg(svg, CX - 150 * K, CY, 90, '#4C8DFF', '#2C5BB8', '1');
    sprites.amarillo = robotSvg(svg, CX + 150 * K, CY, -90, '#FFD23F', '#B8901A', '2');

    const txt = el('g', { 'font-family': "'Rajdhani', sans-serif", 'font-size': 12, fill: '#C5C3A3' }, svg);
    el('text', { x: 122, y: 398 }, txt).textContent = 'RADAR · TATAMI Ø 100 cm';
    el('text', { x: 598, y: 398, 'text-anchor': 'end' }, txt).textContent = 'posición real: capa 4 (ahora, en la salida)';
}

function robotSvg(svg, x, y, rumbo, color, oscuro, etiqueta) {
    const g = el('g', { class: 'robot desconectado', transform: `translate(${x} ${y}) rotate(${rumbo})` }, svg);
    el('rect', { x: -22, y: -30, width: 44, height: 60, rx: 8, fill: color, stroke: '#0B0F1B', 'stroke-width': 3 }, g);
    el('rect', { x: -30, y: -20, width: 8, height: 22, rx: 2, fill: '#1B1B1B' }, g);
    el('rect', { x: 22, y: -20, width: 8, height: 22, rx: 2, fill: '#1B1B1B' }, g);
    el('rect', { x: -12, y: -12, width: 24, height: 24, rx: 4, fill: oscuro }, g);
    const t = el('text', { x: 0, y: 5, 'text-anchor': 'middle', 'font-family': "'Zen Dots', sans-serif", 'font-size': 14, fill: '#F3ECD6', transform: `rotate(${-rumbo})` }, g);
    t.textContent = etiqueta;
    el('circle', { cx: -8, cy: -34, r: 4, fill: '#EEF1FA', stroke: '#0B0F1B', 'stroke-width': 2 }, g);
    el('circle', { cx: 8, cy: -34, r: 4, fill: '#EEF1FA', stroke: '#0B0F1B', 'stroke-width': 2 }, g);
    el('rect', { x: -4, y: -62, width: 8, height: 26, rx: 3, fill: '#C9CED9', stroke: '#0B0F1B', 'stroke-width': 2 }, g);
    return g;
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
    if ((m = linea.match(/^OK bailando (\d) (\d+)/))) {
        robot.esperaBaile?.(Number(m[2]));
        suceso(robot.id, m[1] === '1' ? 'baila su entrada' : 'baila su victoria');
    } else if (/^OK sin baile/.test(linea) || /^ERR orden desconocida: BAILE/i.test(linea)) {
        robot.esperaBaile?.(0);
    } else if ((m = linea.match(/^OK bailes 1=(\d+) 2=(\d+)/))) {
        const t = (ms) => (Number(ms) ? `grabado (${(Number(ms) / 1000).toFixed(1).replace('.', ',')} s)` : 'el de serie');
        poner(robot, 'bailes', `Inicio: ${t(m[1])} · Victoria: ${t(m[2])}`);
    } else if (/^OK baile \d grabado/.test(linea)) {
        void mandar(robot, 'BAILES');
    }
    if ((m = linea.match(/^OK ver (\S+) tipo=(\d)(?: nombre=(\S+))?/))) {
        const tipo = m[2] === '1' ? 'martillo' : m[2] === '2' ? 'elevador y pala' : `tipo ${m[2]}`;
        ponerLleva(robot, m[1] === 'libre' ? `robot libre · ${(m[3] ?? '').replace(/_/g, ' ')}` : `${m[1]} · ${tipo}`);
    } else if ((m = linea.match(/^OK hackeado: ([a-z ]+?) \d+ ms/))) {
        suceso(robot.id, `recibe hackeo: ${m[1]}`);
        cartel(m[1].toUpperCase(), `hackeo a ${NOMBRE[robot.id]}`);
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
    if (d.modo) poner(robot, 'modo', d.modo);
    if (d.marcha) poner(robot, 'marcha', d.marcha);
    if (d.dist) {
        const mm = Number(d.dist);
        poner(robot, 'dist', mm >= 2000 ? 'nada' : `${mm} mm`, mm < 150);
        // Vúmetro: más segmentos cuanto más cerca está el rival
        const n = mm >= 2000 ? 0 : Math.round(10 * (1 - Math.min(mm, RADAR_MAX_MM) / RADAR_MAX_MM));
        for (const vu of campo(robot, 'vu')) [...vu.children].forEach((s, i) => s.classList.toggle('on', i < n));
    }
    // LED ARMA: se enciende cuando el jugador pulsa el arma (contador gol del hub;
    // con un programa antiguo, cuando el arma gira de golpe)
    const armaAhora = Number(d.arma);
    const pulsada = d.gol !== undefined ? robot.golAnt !== null && Number(d.gol) !== robot.golAnt : robot.armaAnt !== null && Math.abs(armaAhora - robot.armaAnt) >= GIRO_ARMA_DEG;
    if (d.gol !== undefined) robot.golAnt = Number(d.gol);
    if (pulsada) {
        for (const led of campo(robot, 'led-arma')) {
            led.classList.add('on');
            clearTimeout(led.apagar);
            led.apagar = setTimeout(() => led.classList.remove('on'), 700);
        }
    }
    if (d.vel) poner(robot, 'vel', `${d.vel} mm/s`);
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
        if (Math.abs(adelante) >= 3) partes.push(`${adelante > 0 ? 'adelante' : 'atrás'} ${Math.round(Math.abs(adelante))}°`);
        if (Math.abs(derecha) >= 3) partes.push(`${derecha > 0 ? 'derecha' : 'izquierda'} ${Math.round(Math.abs(derecha))}°`);
        const texto = caido ? '¡TUMBADO!' : !hayNivel ? 'de pie' : partes.length ? partes.join(' · ') : 'plano';
        poner(robot, 'caido', texto, caido || incl >= 15);
    }
    // Aviso al volcar y al levantarse (haya combate en marcha o no)
    if (caido && robot.volcadoDesde === null) {
        robot.volcadoDesde = performance.now();
        cartel('¡VOLCADO!', `${NOMBRE[robot.id]} está tumbado`, 2500);
        suceso(robot.id, 'ha volcado');
    } else if (!caido && robot.volcadoDesde !== null) {
        suceso(robot.id, `se ha levantado (${Math.round((performance.now() - robot.volcadoDesde) / 1000)} s tumbado)`);
        robot.volcadoDesde = null;
    }
    sprites[robot.id].classList.toggle('caido', caido);
    const hack = Number(d.hack ?? 0);
    poner(robot, 'hack', hack > 0 ? `${ICONO_HACK[hack] ?? ''} ${(HACKEOS[hack] ?? '').toUpperCase()}` : '—', hack > 0);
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
    poner(robot, 'falta', `faltan ${Math.max(0, 100 - robot.aura)} para el hackeo`);
    for (const el of campo(robot, 'falta')) el.hidden = robot.aura >= 100;
    poner(robot, 'combo', `x${robot.combo}`);
    poner(robot, 'combo-hack', hackCombo >= 1 ? `hackeo: ${HACKEOS[hackCombo]}` : 'sin hackeo');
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
    suceso(robot.id, `${texto} · +${PUNTOS_AURA[tipo]} aura · combo x${robot.combo}`);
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
            poner(robot, 'conexion', 'Conectado · ¡batería baja!', true);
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
        await mandar(robot, 'BAILES');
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
    boton.textContent = conectado ? 'Desconectar' : `Conectar ${robot.id}`;
    boton.disabled = robot.ocupado;
    const reconectar = robot.placa.querySelector('.btn-reconectar');
    reconectar.hidden = conectado || robot.device === null;
    reconectar.disabled = robot.ocupado;
    arrancar.hidden = !conectado || robot.enMarcha;
    const envio = robot.enviar?.querySelector('.enviar-script');
    if (envio) envio.disabled = !conectado || robot.ocupado || robot.subiendo;
    if (!conectado) ponerLleva(robot, '—');
    const nombre = robot.session?.info.name || robot.device?.name || 'hub';
    const estado = !conectado ? 'Sin conectar' : robot.enMarcha ? `${nombre} · en marcha` : `${nombre} · programa parado`;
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
    actualizarRobot(robot);
    try {
        // «Reconectar» reutiliza el hub de antes sin volver a abrir el selector.
        const device = mismoHub && robot.device ? robot.device : await requestPybricksBleDevice();
        if (device === null) return;
        const otro = robot.id === 'azul' ? robots.amarillo : robots.azul;
        if (otro.device && otro.device.id === device.id) {
            registrar(robot, `Ese hub ya está conectado como ${NOMBRE[otro.id]}.`);
            cartel('¡OJO!', `Ese hub ya es el ${NOMBRE[otro.id]}`);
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
    }
}

// ---------- Scripts: biblioteca, edición y envío ----------
// Todo vive en memoria (sin almacenamiento del navegador): para conservar un script, Descargar.
const biblioteca = PROGRAMAS_REPO.map((p) => ({ nombre: p.nombre, texto: p.texto }));
const selScript = $('lista-scripts');

function scriptElegido() {
    return biblioteca[Number(selScript.value)] ?? null;
}

function pintarBiblioteca(elegir = selScript.value) {
    selScript.replaceChildren(...biblioteca.map((p, i) => new Option(p.nombre, String(i))));
    selScript.value = String(Math.min(Number(elegir) || 0, Math.max(0, biblioteca.length - 1)));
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
    const el = robot.enviar?.querySelector('.lleva');
    if (el) el.textContent = `Lleva: ${texto}`;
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
        cartel('¡OJO!', 'Combate en marcha');
        return;
    }
    const tipo = robot.enviar.querySelector('.tipo-robot').value;
    const texto = tipo ? fijarAjuste(p.texto, 'TIPO_DE_BOT', tipo) : p.texto;
    const progreso = robot.enviar.querySelector('.progreso');
    robot.subiendo = true;
    actualizarRobot(robot);
    try {
        registrar(robot, `Enviando ${p.nombre}${tipo ? ` (TIPO_DE_BOT = ${tipo})` : ''}…`);
        const r = await subirPrograma(robot.session, texto, {
            enMarcha: robot.enMarcha,
            alEstado: (t) => { progreso.textContent = t; },
            alProgreso: (x) => { progreso.textContent = `Enviando… ${Math.round(x * 100)} %`; },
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
        cartel('¡ERROR!', `No se envió a ${NOMBRE[robot.id]}`);
    } finally {
        robot.subiendo = false;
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
    $('renombrar-script').addEventListener('click', () => {
        const p = scriptElegido();
        const nuevo = p && window.prompt('Nuevo nombre del script', p.nombre);
        if (!p || !nuevo?.trim()) return;
        const i = biblioteca.indexOf(p);
        biblioteca.splice(i, 1);
        p.nombre = nombreLibre(nuevo);
        biblioteca.splice(i, 0, p);
        pintarBiblioteca(i);
    });
    $('borrar-script').addEventListener('click', () => {
        const p = scriptElegido();
        if (!p || !window.confirm(`¿Quitar ${p.nombre} de la lista? (los del repositorio vuelven al recargar la página)`)) return;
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
    });
    $('editor-guardar').addEventListener('click', () => {
        const p = scriptElegido();
        if (p) p.texto = $('editor-texto').value;
        editor.close();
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
    1: 'muerte súbita · gana el primer punto',
    3: 'gana quien llega a 3 puntos',
    5: 'gana quien llega a 5 puntos',
    tiempo: 'gana quien tenga más puntos al acabar el reloj',
    supervivencia: 'sin límite · pierde quien salga del dojo',
};

function tipo() {
    return $('tipo').value;
}

function objetivo() {
    const n = Number(tipo());
    return Number.isFinite(n) ? n : 0; // 0: no se gana por puntos
}

function tiempoInicial() {
    return tipo() === 'supervivencia' ? 0 : Number($('duracion').value);
}

// Orbes del dragón: una por punto que hay que ganar (7 si no hay objetivo, y se ven los que se vayan consiguiendo)
function dibujarOrbes() {
    const n = objetivo() || 7;
    for (const robot of Object.values(robots)) {
        const caja = robot.placa.querySelector('.orbes');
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
    $('reloj').textContent = formatoReloj(combate.restante);
    const textos = { preparados: 'PREPARADOS', cuenta: '¡ATENCIÓN!', combate: 'EN COMBATE', pausa: 'PAUSA', fin: 'FIN' };
    $('estado-combate').textContent = textos[combate.estado];
    for (const id of ['azul', 'amarillo']) {
        poner(robots[id], 'puntos', formatoPuntos(combate.puntos[id]));
        robots[id].placa.querySelectorAll('.orbe').forEach((orbe, i) => orbe.classList.toggle('llena', combate.puntos[id] > i));
    }
    $('arb-estado').textContent = textos[combate.estado];
    $('arb-azul').textContent = formatoPuntos(combate.puntos.azul);
    $('arb-amarillo').textContent = formatoPuntos(combate.puntos.amarillo);
    for (const id of ['azul', 'amarillo']) {
        $(`punto-${id}`).disabled = combate.estado === 'fin' || combate.estado === 'cuenta';
    }
    $('hajime').disabled = combate.estado === 'combate' || combate.estado === 'cuenta' || combate.estado === 'fin';
    $('pausa').disabled = combate.estado !== 'combate' && combate.estado !== 'pausa';
    $('pausa').textContent = combate.estado === 'pausa' ? 'Seguir' : 'Pausa';
    $('deshacer').disabled = combate.historial.length === 0;
    $('duracion').disabled = combate.estado !== 'preparados';
    $('tipo').disabled = combate.estado !== 'preparados';
    const superv = tipo() === 'supervivencia';
    $('etq-duracion').hidden = superv;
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
            cartel('¡A BAILAR!', 'entrada de los luchadores', largo);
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
            cartel('¡HAJIME!', '', 1200);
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
    let texto = 'EMPATE';
    if (azul > amarillo) texto = 'GANA AZUL';
    if (amarillo > azul) texto = 'GANA AMARILLO';
    if (ganador !== null) texto = `GANA ${NOMBRE[ganador]}`;
    cartel(texto, motivo, 6000);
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
    cartel(meta ? '¡IPPON!' : '¡PUNTO!', `${NOMBRE[id]} · ${combate.puntos[id]}`);
    sonido.efecto('punto');
    suceso(id, 'punto (árbitro)');
    pintarCombate();
    if (meta) setTimeout(() => terminar(`${objetivo()} puntos`), 1600);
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
        terminar('se acabó el tiempo');
    }
    pintarCombate();
}, 200);

// Tiempo que lleva cada robot tumbado, en su panel
setInterval(() => {
    for (const robot of Object.values(robots)) {
        if (robot.volcadoDesde !== null) {
            poner(robot, 'caido', `¡TUMBADO! ${Math.round((performance.now() - robot.volcadoDesde) / 1000)} s`, true);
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
}

const TECLAS = {
    azul: { mover: { arriba: 'w', abajo: 's', izq: 'a', der: 'd' }, botones: { ' ': 'B1', g: 'B4', e: 'B3', m: 'B2' } },
    amarillo: { mover: { arriba: 'arrowup', abajo: 'arrowdown', izq: 'arrowleft', der: 'arrowright' }, botones: { enter: 'B1' } },
};

function iniciarTaller() {
    for (const robot of Object.values(robots)) {
        const col = robot.col;
        if (!col) continue;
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
            if (!robot.enMarcha) consola(robot, '· El programa no está en marcha: nadie responde. Pulsa «Arrancar programa».', 'sis');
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
        $('config-navegador').textContent = 'bluetooth' in navigator ? 'Chrome/Edge · Web Bluetooth disponible' : 'Sin Web Bluetooth: usa Chrome o Edge';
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
    if (t instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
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
        terminar(`${NOMBRE[id].toLowerCase()} sale del dojo · aguantó ${formatoReloj(combate.restante)}`, id === 'azul' ? 'amarillo' : 'azul');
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
        robot.placa.querySelector('.btn-conectar').disabled = true;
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
