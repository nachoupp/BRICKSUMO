// Ajustes en vivo del banco de pruebas.
// Los controles (faders, interruptores, selectores) se generan con la orden DESC del
// programa, así que los límites son siempre los del propio programa (RANGOS) y un
// ajuste nuevo aparece solo. Mover un control manda SET al robot; no guarda nada
// en el navegador. Hay uno por robot: cada columna del Taller tiene el suyo.

import { preguntar } from '../dialogo.js';

// Grupos de la pantalla: gana el primero que encaje con el nombre.
const GRUPOS = [
    ['Robot', /^TIPO_DE_BOT$/],
    ['Movimiento', /^(MARCHA_|ACELERACION|OPERAR_TUMBADO)/],
    ['Choques', /^UMBRAL_IMPACTO$/],
    ['Armas', /^(VELOCIDAD_|ANGULO_GOLPE|LIFT_|SCOOP_|TIEMPO_ARRIBA)/],
    ['Sensor de suelo', /^(USA_SENSOR_SUELO|MODO_BORDE|UMBRAL_LUZ_BORDE)$/],
    ['Modos de combate', /^M\d_/],
    ['Hackeos recibidos', /^H_/],
    ['Personalidad', /^(VOLUMEN_GENERAL|VOLUMEN|PITIDO_INGENIERO|SEGUNDOS_KO)$/],
    // robots hechos con el asistente «Nuevo robot» (robot_libre.py)
    ['Motores', /^[A-F]_/],
    ['Reglas', /^(R\d+_|AUTO_)/],
];

// De qué robot es cada arma: el amarillo lleva el martillo y el azul el elevador y la pala.
const ARMA_AMARILLO = /^(VELOCIDAD_GOLPE|ANGULO_GOLPE)$/;
const ARMA_AZUL = /^(VELOCIDAD_ELEVADOR|VELOCIDAD_PALA|LIFT_|SCOOP_|TIEMPO_ARRIBA)/;
const robotDelArma = (nombre) => (ARMA_AMARILLO.test(nombre) ? 'amarillo' : ARMA_AZUL.test(nombre) ? 'azul' : null);

// Respuesta de DESC: "A NOMBRE=5 min=1 max=9 unidad=ms reinicio=0 | texto"
const LINEA_DESC = /^A (\w+)=(-?\d+) min=(-?\d+) max=(-?\d+) unidad=(\S+) reinicio=([01]) \| (.*)$/;
// Respuesta de SET: "OK NOMBRE=5" (a veces con un aviso entre paréntesis)
const RESPUESTA_SET = /^OK ([A-Z0-9_]+)=(-?\d+)( \(.*)?$/;
const ESPERA_SET = 150; // ms: agrupa los valores mientras se arrastra un fader
const VENTANA_AUTO = 1500; // ms tras una orden automática en los que se ocultan sus respuestas

function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
}

/** "1 = martillo, 2 = pala" -> {1: 'martillo', 2: 'pala'} si cubre todo el rango; si no, null. */
function etiquetasDeOpciones(a) {
    if (a.max - a.min > 4 || (a.min === 0 && a.max === 1)) return null;
    const mapa = new Map();
    for (const [, n, texto] of a.texto.matchAll(/(\d+)\s*(?:=\s*)?([^,]+?)(?:,|$)/g)) {
        mapa.set(Number(n), texto.trim());
    }
    for (let n = a.min; n <= a.max; n++) if (!mapa.has(n)) return null;
    return mapa;
}

/**
 * @param raiz   elemento que contiene los controles de este robot (data-aj="lista", "estado", "leer"…)
 * @param robot  'azul' o 'amarillo': en Armas solo se enseña el arma de este robot y las comunes
 */
export function crearAjustes({ raiz, robot, enviar, sistema }) {
    const $ = (nombre) => raiz.querySelector(`[data-aj="${nombre}"]`);
    const lista = $('lista');
    const estado = $('estado');
    const vacio = lista.innerHTML;

    let ajustes = [];
    let recibiendo = null; // líneas de DESC mientras llegan
    let temporizadorDesc = 0;
    let temporizadorSet = 0;
    let ultimoAuto = 0;
    let sinGuardar = false;
    let programaCorriendo = false;
    let ultimoAviso = 0;
    let mensaje = '';
    const pendientes = new Map();
    const abiertos = new Set(['Movimiento', 'Armas']);

    const reciente = () => performance.now() - ultimoAuto < VENTANA_AUTO;

    function pintarEstado() {
        estado.textContent = mensaje;
        raiz.classList.toggle('sin-guardar', sinGuardar && ajustes.length > 0);
        const marca = $('guardado');
        if (ajustes.length === 0) {
            marca.textContent = '';
            marca.className = 'aj-guardado';
        } else if (sinGuardar) {
            marca.textContent = 'Cambios sin guardar: se pierden al apagar el robot';
            marca.className = 'aj-guardado pendiente';
        } else {
            marca.textContent = 'Todo guardado en el robot';
            marca.className = 'aj-guardado ok';
        }
    }

    function orden(texto) {
        ultimoAuto = performance.now();
        if (!programaCorriendo && performance.now() - ultimoAviso > 3000) {
            ultimoAviso = performance.now();
            sistema('El programa no está en marcha: el robot no recibe los ajustes. Pulsa «Arrancar» o envíale un programa.');
        }
        return enviar(texto);
    }

    // ---------- Controles ----------
    function programar(nombre, valor) {
        pendientes.set(nombre, valor);
        sinGuardar = true;
        pintarEstado();
        if (temporizadorSet !== 0) return;
        temporizadorSet = window.setTimeout(() => {
            temporizadorSet = 0;
            const lote = [...pendientes];
            pendientes.clear();
            for (const [n, v] of lote) void orden(`SET ${n} ${v}`);
        }, ESPERA_SET);
    }

    function control(a) {
        const div = crear('div', 'ajuste');
        const dueno = robotDelArma(a.nombre);
        if (dueno) div.classList.add(`aj-${dueno}`);
        const cab = crear('div', 'aj-cab');
        const texto = a.texto.charAt(0).toUpperCase() + a.texto.slice(1);
        cab.append(crear('span', 'aj-texto', texto), crear('code', '', a.nombre));
        if (a.reinicio) {
            const marca = crear('span', 'aj-reinicio', 'al reiniciar');
            marca.title = 'Se aplica al volver a ejecutar el programa: pulsa «Guardar en el robot» y reinícialo.';
            cab.append(marca);
        }
        const ctrl = crear('div', 'aj-ctrl');
        const fijo = a.min === a.max; // el programa no deja cambiarlo (por ejemplo los finales de movimiento de la pala)
        const opciones = etiquetasDeOpciones(a);
        if (fijo) {
            const unidad = a.unidad === '-' ? '' : ` ${a.unidad}`;
            ctrl.append(crear('span', 'aj-fijo', `${a.valor}${unidad}, fijo en el programa`));
        } else if (a.min === 0 && a.max === 1) {
            const caja = crear('input');
            caja.type = 'checkbox';
            caja.checked = a.valor === 1;
            caja.setAttribute('aria-label', a.nombre);
            caja.addEventListener('change', () => programar(a.nombre, caja.checked ? 1 : 0));
            const etiqueta = crear('label', 'aj-sw');
            etiqueta.append(caja, crear('span', '', caja.checked ? 'Sí' : 'No'));
            caja.addEventListener('change', () => { etiqueta.lastChild.textContent = caja.checked ? 'Sí' : 'No'; });
            ctrl.append(etiqueta);
        } else if (opciones !== null) {
            const sel = crear('select');
            sel.setAttribute('aria-label', a.nombre);
            for (const [n, texto] of opciones) sel.append(new Option(texto.charAt(0).toUpperCase() + texto.slice(1), String(n)));
            sel.value = String(a.valor);
            sel.addEventListener('change', () => programar(a.nombre, Number(sel.value)));
            ctrl.append(sel);
        } else {
            const rango = crear('input', 'aj-rango');
            rango.type = 'range';
            rango.min = String(a.min);
            rango.max = String(a.max);
            rango.step = '1';
            rango.value = String(a.valor);
            rango.setAttribute('aria-label', a.nombre);
            const num = crear('input', 'aj-num');
            num.type = 'number';
            num.min = String(a.min);
            num.max = String(a.max);
            num.value = String(a.valor);
            num.setAttribute('aria-label', `${a.nombre} (número)`);
            const relleno = () => rango.style.setProperty('--lleno', `${((Number(rango.value) - a.min) / (a.max - a.min)) * 100}%`);
            relleno();
            rango.addEventListener('input', () => {
                relleno();
                num.value = rango.value;
                programar(a.nombre, Number(rango.value));
            });
            num.addEventListener('change', () => {
                const v = Math.min(a.max, Math.max(a.min, Math.round(Number(num.value) || a.min)));
                num.value = String(v);
                rango.value = String(v);
                relleno();
                programar(a.nombre, v);
            });
            const unidad = a.unidad === '-' ? '' : a.unidad;
            ctrl.append(
                crear('span', 'aj-limite', String(a.min)),
                rango,
                crear('span', 'aj-limite', String(a.max)),
                num,
                crear('span', 'aj-unidad', unidad),
            );
        }
        div.append(cab, ctrl);
        return div;
    }

    function sumario(titulo, n) {
        const s = crear('summary', '', titulo);
        s.append(crear('span', 'aj-cuantos', String(n)));
        return s;
    }

    function pintar() {
        const grupos = new Map();
        for (const a of ajustes) {
            const titulo = (GRUPOS.find(([, patron]) => patron.test(a.nombre)) ?? ['Otros'])[0];
            if (!grupos.has(titulo)) grupos.set(titulo, []);
            grupos.get(titulo).push(a);
        }
        if (robot) {
            const armas = grupos.get('Armas');
            if (armas) {
                const propios = armas.filter((a) => robotDelArma(a.nombre) !== (robot === 'azul' ? 'amarillo' : 'azul'));
                if (propios.length) grupos.set('Armas', propios);
                else grupos.delete('Armas');
            }
        }
        lista.replaceChildren(
            ...[...grupos].map(([titulo, items]) => {
                const det = crear('details');
                det.open = abiertos.has(titulo);
                det.addEventListener('toggle', () => {
                    if (det.open) abiertos.add(titulo);
                    else abiertos.delete(titulo);
                });
                const hijos = [];
                if (titulo === 'Armas') {
                    const bloques = [
                        ['amarillo', 'Martillo'],
                        ['azul', 'Elevador y pala'],
                        [null, 'Comunes'],
                    ].filter(([dueno]) => !robot || dueno === null || dueno === robot);
                    for (const [dueno, rotulo] of bloques) {
                        const propios = items.filter((a) => robotDelArma(a.nombre) === dueno);
                        if (propios.length === 0) continue;
                        hijos.push(crear('p', `aj-robot ${dueno ? `aj-robot-${dueno}` : ''}`, rotulo), ...propios.map(control));
                    }
                } else {
                    hijos.push(...items.map(control));
                }
                det.append(sumario(titulo, items.length), ...hijos);
                return det;
            }),
        );
    }

    // ---------- Leer los ajustes del hub ----------
    function leer() {
        recibiendo = [];
        mensaje = 'Leyendo ajustes del robot…';
        pintarEstado();
        window.clearTimeout(temporizadorDesc);
        temporizadorDesc = window.setTimeout(() => {
            if (recibiendo === null) return;
            recibiendo = null;
            mensaje = 'El programa no contesta. Comprueba que está en marcha y pulsa «Leer del robot».';
            pintarEstado();
        }, 3500);
        void orden('DESC');
    }

    function terminarDesc() {
        window.clearTimeout(temporizadorDesc);
        ajustes = recibiendo ?? [];
        recibiendo = null;
        pendientes.clear();
        pintar();
        mensaje = `${ajustes.length} ajustes leídos del robot.`;
        pintarEstado();
    }

    /** Devuelve true si la línea de la consola era de los ajustes y no hay que enseñarla. */
    function alLinea(linea) {
        let m;
        if (recibiendo !== null) {
            if ((m = LINEA_DESC.exec(linea))) {
                recibiendo.push({
                    nombre: m[1],
                    valor: Number(m[2]),
                    min: Number(m[3]),
                    max: Number(m[4]),
                    unidad: m[5],
                    reinicio: m[6] === '1',
                    texto: m[7],
                });
                return true;
            }
            if (linea === 'OK fin') {
                terminarDesc();
                return true;
            }
        }
        if (!reciente()) return false;
        if (/^> (SET |SAVE|LOAD|RESET|TEL |DESC)/i.test(linea)) return true;
        if ((m = RESPUESTA_SET.exec(linea))) {
            if (m[3]?.includes('reiniciar')) {
                sistema(`${m[1]} se aplica al reiniciar: pulsa «Guardar en el robot» y vuelve a ejecutar el programa.`);
            }
            return true;
        }
        if (linea.startsWith('OK telemetría')) return true;
        if (linea.startsWith('OK guardado')) {
            sinGuardar = false;
            pintarEstado();
            sistema('Ajustes guardados en el robot: los usará aunque lo apagues.');
            return true;
        }
        if (linea.startsWith('OK cargado')) {
            sinGuardar = false;
            pintarEstado();
            sistema('Cambios deshechos: vuelve lo último guardado.');
            return true;
        }
        if (linea.startsWith('OK valores del programa')) {
            sistema('Valores de fábrica puestos. Pulsa «Guardar en el robot» si quieres quedártelos.');
            return true;
        }
        return false;
    }

    // ---------- Botones ----------
    $('leer').addEventListener('click', leer);
    $('guardar').addEventListener('click', () => void orden('SAVE'));
    $('cargar').addEventListener('click', () => {
        void orden('LOAD');
        leer();
    });
    $('reset').addEventListener('click', async () => {
        if (!(await preguntar({ titulo: '¿Volver a los valores de fábrica?', texto: 'Se pierden los cambios que no hayas guardado en el robot.', aceptar: 'Volver a los de fábrica' }))) return;
        void orden('RESET');
        sinGuardar = true;
        leer();
    });
    for (const boton of raiz.querySelectorAll('[data-orden]')) {
        boton.addEventListener('click', () => void enviar(boton.dataset.orden));
    }

    return {
        alLinea,
        /** Activa o desactiva todo lo que solo tiene sentido con un hub conectado. */
        habilitar(conectado) {
            for (const el of raiz.querySelectorAll('button[data-aj], button[data-orden]')) el.disabled = !conectado;
            lista.disabled = !conectado;
        },
        /** El programa del hub acaba de arrancar: pide los ajustes. */
        programaEnMarcha() {
            programaCorriendo = true;
            window.setTimeout(leer, 1500);
        },
        programaParado() {
            programaCorriendo = false;
            if (ajustes.length > 0) {
                mensaje = 'Programa parado: cuando vuelva a estar en marcha pulsa «Leer del robot».';
                pintarEstado();
            }
        },
        alDesconectar() {
            window.clearTimeout(temporizadorDesc);
            window.clearTimeout(temporizadorSet);
            temporizadorSet = 0;
            recibiendo = null;
            programaCorriendo = false;
            ajustes = [];
            pendientes.clear();
            sinGuardar = false;
            mensaje = '';
            pintarEstado();
            lista.innerHTML = vacio;
        },
    };
}
