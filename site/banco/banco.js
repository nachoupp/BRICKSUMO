// Banco de pruebas de BRICKSUMO.
// Conecta un hub Pybricks por Web Bluetooth, compila Python en el navegador,
// envía el programa, lo ejecuta y ofrece una consola (stdin/stdout).
// No guarda nada en el navegador.

import {
    BlePybricksTransport,
    requestPybricksBleDevice,
} from '../../src/adapters/ble-pybricks.ts';
import { Status, hasStatus } from '../../src/protocol/ble-pybricks.ts';
import { HubSession } from '../../src/session/hub-session.ts';
import { PROGRAMAS_REPO } from '../programas.js';
import { subirPrograma } from '../subida.js';
import { crearAjustes } from './ajustes.js';
import { crearDatos } from './datos.js';
import { crearMando } from './mando.js';

const $ = (id) => document.getElementById(id);
const ui = {
    aviso: $('aviso-navegador'),
    conectar: $('conectar'),
    reconectar: $('reconectar'),
    desconectar: $('desconectar'),
    enviar: $('enviar'),
    parar: $('parar'),
    progreso: $('progreso'),
    codigo: $('codigo'),
    lista: $('lista-programas'),
    cargar: $('cargar-programa'),
    salida: $('salida'),
    form: $('form-orden'),
    orden: $('orden'),
    mandar: $('mandar'),
    limpiar: $('limpiar'),
    copiar: $('copiar'),
    nombre: $('hub-nombre'),
    firmware: $('hub-firmware'),
    programa: $('hub-programa'),
    bateria: $('hub-bateria'),
};

let device = null;
let session = null;
let ocupado = false;
let enMarchaAntes = false;
let colaOrdenes = Promise.resolve();
let mediaLinea = '';
let temporizadorLinea = 0;
const decoder = new TextDecoder();
const encoder = new TextEncoder();

// ---------- Consola ----------
function escribir(texto, clase) {
    const linea = document.createElement('span');
    if (clase) {
        linea.className = clase;
    }
    linea.textContent = texto;
    ui.salida.append(linea);
    // Copia en la consola del navegador, para poder revisarla desde las herramientas de Chrome.
    console.log('[BRICKSUMO]', texto.replace(/\n$/, ''));
    ui.salida.scrollTop = ui.salida.scrollHeight;
}

function sistema(texto) {
    escribir(`· ${texto}\n`, 'sis');
}

function error(texto) {
    escribir(`✗ ${texto}\n`, 'err');
}

// Los ajustes en vivo mandan órdenes por la misma cola que la consola.
const ajustes = crearAjustes({ enviar: (texto) => mandar(texto), sistema });
const datos = crearDatos({ enviar: (texto) => mandar(texto) });
const mando = crearMando({ enviar: (texto) => mandar(texto) });

// ---------- Estado de la interfaz ----------
function actualizarBotones() {
    const conectado = session !== null;
    ui.conectar.disabled = conectado || ocupado;
    ui.reconectar.disabled = conectado || ocupado || device === null;
    ui.desconectar.disabled = !conectado || ocupado;
    ui.enviar.disabled = !conectado || ocupado;
    ui.parar.disabled = !conectado;
    ui.orden.disabled = !conectado;
    ui.mandar.disabled = !conectado;
    ajustes.habilitar(conectado);
    mando.habilitar(conectado);
    datos.habilitar(conectado);
}

function limpiarDatosHub() {
    ui.nombre.textContent = '—';
    ui.firmware.textContent = '—';
    ui.programa.textContent = '—';
    ui.bateria.textContent = '—';
    enMarchaAntes = false;
    ajustes.alDesconectar();
}

// El hub manda texto en trozos: se junta por líneas para que los ajustes puedan leerlas.
// Las líneas de los ajustes no se enseñan en la consola; el resto sí.
function alTexto(texto) {
    mediaLinea += texto;
    const trozos = mediaLinea.split('\n');
    mediaLinea = trozos.pop() ?? '';
    for (const trozo of trozos) {
        const linea = trozo.replace(/\r$/, '');
        if (linea.startsWith('T ')) datos.alTelemetria(linea);
        if (datos.alLinea(linea)) continue;
        if (!ajustes.alLinea(linea)) {
            escribir(`${linea}\n`);
        }
    }
    // Una línea sin salto final (por ejemplo un print con end="") se enseña igualmente al poco rato.
    window.clearTimeout(temporizadorLinea);
    if (mediaLinea !== '') {
        temporizadorLinea = window.setTimeout(() => {
            escribir(mediaLinea);
            mediaLinea = '';
        }, 300);
    }
}

function alEvento(evento) {
    if (evento.type === 'stdout') {
        alTexto(decoder.decode(evento.data, { stream: true }));
    } else if (evento.type === 'status') {
        const enMarcha = hasStatus(evento.flags, Status.UserProgramRunning);
        ui.programa.textContent = enMarcha ? 'En marcha' : 'Parado';
        if (enMarcha && !enMarchaAntes) {
            ajustes.programaEnMarcha();
            datos.programaEnMarcha();
        } else if (!enMarcha && enMarchaAntes) {
            ajustes.programaParado();
            datos.programaParado();
        }
        enMarchaAntes = enMarcha;
        const baja = hasStatus(evento.flags, Status.BatteryLowVoltageWarning);
        ui.bateria.textContent = baja ? 'Baja: cárgala' : 'Bien';
    }
}

function alDesconectar() {
    if (session === null) {
        return;
    }
    session = null;
    sistema('El hub se ha desconectado.');
    limpiarDatosHub();
    actualizarBotones();
}

// ---------- Conectar / desconectar ----------
async function conectar(mismoHub = false) {
    ocupado = true;
    actualizarBotones();
    try {
        // «Reconectar» reutiliza el hub de antes sin volver a abrir el selector.
        if (!(mismoHub && device !== null)) {
            device = await requestPybricksBleDevice();
        }
        if (device === null) {
            sistema('Conexión cancelada.');
            return;
        }
        sistema(`Conectando con ${device.name ?? 'el hub'}…`);
        const transport = await BlePybricksTransport.connect(device);
        session = new HubSession(transport, {
            onProtocolError: (e) => error(`Protocolo: ${e.message}`),
        });
        session.onEvent(alEvento);
        device.addEventListener('gattserverdisconnected', alDesconectar);

        const info = session.info;
        ui.nombre.textContent = info.name || device.name || 'Hub';
        ui.firmware.textContent = `${info.firmwareVersion} (perfil ${info.profileVersion})`;
        sistema(`Conectado: ${ui.nombre.textContent}, firmware ${info.firmwareVersion}.`);
        if (session.fileFormat === null && !session.features.usesLegacyDownload) {
            error('Este firmware no admite enviar programas desde aquí. Actualízalo a Pybricks 3.3 o posterior.');
        }
    } catch (e) {
        error(e instanceof Error ? e.message : String(e));
        session = null;
    } finally {
        ocupado = false;
        actualizarBotones();
    }
}

async function desconectar() {
    const s = session;
    session = null;
    try {
        await s?.disconnect();
    } catch (e) {
        error(e instanceof Error ? e.message : String(e));
    }
    limpiarDatosHub();
    sistema('Desconectado.');
    actualizarBotones();
}

// ---------- Compilar y enviar ----------
async function enviar() {
    if (session === null) {
        return;
    }
    ocupado = true;
    actualizarBotones();
    try {
        const resultado = await subirPrograma(session, ui.codigo.value, {
            enMarcha: ui.programa.textContent === 'En marcha',
            alEstado: (t) => {
                ui.progreso.textContent = t;
            },
            alProgreso: (p) => {
                ui.progreso.textContent = `Enviando… ${Math.round(p * 100)} %`;
            },
        });
        ui.progreso.textContent = '';
        sistema(`Programa enviado (${resultado.bytes} bytes) y en marcha.`);
    } catch (e) {
        ui.progreso.textContent = '';
        error(e instanceof Error ? e.message : String(e));
    } finally {
        ocupado = false;
        actualizarBotones();
    }
}

async function parar() {
    try {
        await session?.stopProgram();
        sistema('Programa parado.');
    } catch (e) {
        error(e instanceof Error ? e.message : String(e));
    }
}

// ---------- Órdenes por stdin ----------
// Todas las órdenes (consola, ajustes y botones de prueba) salen por una sola cola,
// para que no se mezclen dos envíos Bluetooth a la vez.
async function escribirOrden(texto) {
    if (session === null) {
        return;
    }
    // Sin eco local: el programa del hub repite la orden al recibirla ("> ...").
    const datos = encoder.encode(`${texto}\n`);
    // Cada envío tiene un tamaño máximo; se trocea por si la orden es larga.
    const maximo = Math.max(1, (session.info.capabilities?.maxWriteSize ?? 20) - 1);
    try {
        for (let i = 0; i < datos.length; i += maximo) {
            await session.writeStdin(datos.subarray(i, i + maximo));
        }
    } catch (e) {
        error(e instanceof Error ? e.message : String(e));
    }
}

function mandar(texto) {
    colaOrdenes = colaOrdenes.then(() => escribirOrden(texto));
    return colaOrdenes;
}

async function mandarOrden(evento) {
    evento.preventDefault();
    const texto = ui.orden.value.trim();
    if (session === null || texto === '') {
        return;
    }
    ui.orden.value = '';
    if (ui.programa.textContent !== 'En marcha') {
        sistema('El programa no está en marcha: nadie responde a las órdenes. Pulsa «Enviar y ejecutar» y vuelve a probar.');
    }
    await mandar(texto);
}

// ---------- Arranque ----------
if (!('bluetooth' in navigator)) {
    ui.aviso.hidden = false;
    ui.conectar.disabled = true;
} else {
    ui.conectar.addEventListener('click', () => void conectar());
    ui.reconectar.addEventListener('click', () => void conectar(true));
    ui.desconectar.addEventListener('click', () => void desconectar());
    ui.enviar.addEventListener('click', () => void enviar());
    ui.parar.addEventListener('click', () => void parar());
    ui.form.addEventListener('submit', (e) => void mandarOrden(e));
    actualizarBotones();
}
// Programas del repo: se cargan en el cuadro de texto para revisarlos o tocarlos antes de enviar.
for (const [i, p] of PROGRAMAS_REPO.entries()) {
    ui.lista.append(new Option(p.nombre, String(i)));
}
ui.cargar.disabled = PROGRAMAS_REPO.length === 0;
ui.cargar.addEventListener('click', () => {
    const elegido = PROGRAMAS_REPO[Number(ui.lista.value)];
    if (elegido) {
        ui.codigo.value = elegido.texto;
        sistema(`Cargado ${elegido.nombre} en el cuadro de texto. Pulsa «Enviar y ejecutar».`);
    }
});
// Ajustes: un solo botón que carga sumo_master_v2.py, lo envía y (al arrancar) lee sus ajustes.
$('aj-enviar').addEventListener('click', () => {
    const maestro = PROGRAMAS_REPO.find((p) => p.nombre.startsWith('sumo_master_v2'));
    if (!maestro) {
        error('No encuentro sumo_master_v2.py en el repositorio de la web.');
        return;
    }
    ui.codigo.value = maestro.texto;
    sistema('Enviando sumo_master_v2.py: al arrancar se leerán sus ajustes.');
    void enviar();
});
ui.limpiar.addEventListener('click', () => {
    ui.salida.textContent = '';
});
ui.copiar.addEventListener('click', () => {
    navigator.clipboard
        .writeText(ui.salida.textContent ?? '')
        .then(() => sistema('Registro copiado: pégalo en el chat.'))
        .catch(() => error('No se pudo copiar el registro.'));
});

// ---------- Pestañas: Mando · Ajustes · Datos · Código ----------
const botonesPestana = [...document.querySelectorAll('.pestanas [data-ir]')];
function irA(nombre) {
    for (const panel of document.querySelectorAll('[data-pestana]')) {
        panel.hidden = panel.dataset.pestana !== nombre;
    }
    for (const b of botonesPestana) {
        b.classList.toggle('activa', b.dataset.ir === nombre);
        b.setAttribute('aria-current', b.dataset.ir === nombre ? 'page' : 'false');
    }
    if (nombre === 'mando' || nombre === 'datos') datos.alMostrar();
    if (nombre === 'ajustes') ajustes.alMostrar();
    if (window.location.hash !== `#${nombre}`) window.history.replaceState(null, '', `#${nombre}`);
}
for (const b of botonesPestana) b.addEventListener('click', () => irA(b.dataset.ir));
irA(botonesPestana.some((b) => `#${b.dataset.ir}` === window.location.hash) ? window.location.hash.slice(1) : 'mando');
