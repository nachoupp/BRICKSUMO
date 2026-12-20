// Ajustes en vivo del banco de pruebas.
// Los controles (faders, interruptores, selectores) se generan con la orden DESC del
// programa, así que los límites son siempre los del propio programa (RANGOS) y un
// ajuste nuevo aparece solo. Mover un control manda SET al robot; no guarda nada
// en el navegador.

// Grupos de la pantalla: gana el primero que encaje con el nombre.
const GRUPOS = [
    ['Robot', /^TIPO_DE_BOT$/],
    ['Movimiento', /^(MARCHA_|ACELERACION|OPERAR_TUMBADO)/],
    ['Choques', /^UMBRAL_IMPACTO$/],
    ['Armas', /^(VELOCIDAD_|ANGULO_GOLPE|LIFT_|SCOOP_|TIEMPO_ARRIBA)/],
    ['Sensor de suelo', /^(USA_SENSOR_SUELO|MODO_BORDE|UMBRAL_LUZ_BORDE)$/],
    ['Modos de combate', /^M\d_/],
    ['Hackeos recibidos', /^H_/],
    ['Personalidad', /^(VOLUMEN_GENERAL|PITIDO_INGENIERO|SEGUNDOS_KO)$/],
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

export function crearAjustes({ enviar, sistema }) {
    const $ = (id) => document.getElementById(id);
    const lista = $('aj-lista');
    const estado = $('aj-estado');
    const checkTel = $('aj-tel');
    const datos = $('aj-datos');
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
        estado.textContent = mensaje + (sinGuardar ? ' · Cambios sin guardar en el hub' : '');
    }

    function orden(texto) {
        ultimoAuto = performance.now();
        if (!programaCorriendo && performance.now() - ultimoAviso > 3000) {
            ultimoAviso = performance.now();
            sistema('El programa no está en marcha: el robot no recibe los ajustes. Envía sumo_master_v2.py.');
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
        cab.append(crear('strong', '', a.nombre), crear('span', 'aj-texto', a.texto));
        if (a.reinicio) {
            const marca = crear('span', 'aj-reinicio', 'al reiniciar');
            marca.title = 'Se aplica al volver a ejecutar el programa: pulsa «Guardar en el hub» y reinícialo.';
            cab.append(marca);
        }
        const ctrl = crear('div', 'aj-ctrl');
        const fijo = a.min === a.max; // el programa no deja cambiarlo (por ejemplo los finales de movimiento de la pala)
        const opciones = etiquetasDeOpciones(a);
        if (fijo) {
            const unidad = a.unidad === '-' ? '' : ` ${a.unidad}`;
            ctrl.append(crear('span', 'aj-fijo', `🔒 ${a.valor}${unidad} · fijo, no se puede cambiar`));
        } else if (a.min === 0 && a.max === 1) {
            const caja = crear('input');
            caja.type = 'checkbox';
            caja.checked = a.valor === 1;
            caja.setAttribute('aria-label', a.nombre);
            caja.addEventListener('change', () => programar(a.nombre, caja.checked ? 1 : 0));
            const etiqueta = crear('label', 'aj-sw');
            etiqueta.append(caja, ' activado');
            ctrl.append(etiqueta);
        } else if (opciones !== null) {
            const sel = crear('select');
            sel.setAttribute('aria-label', a.nombre);
            for (const [n, texto] of opciones) sel.append(new Option(`${n} · ${texto}`, String(n)));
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
            rango.addEventListener('input', () => {
                num.value = rango.value;
                programar(a.nombre, Number(rango.value));
            });
            num.addEventListener('change', () => {
                const v = Math.min(a.max, Math.max(a.min, Math.round(Number(num.value) || a.min)));
                num.value = String(v);
                rango.value = String(v);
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

    function pintar() {
        const grupos = new Map();
        for (const a of ajustes) {
            const titulo = (GRUPOS.find(([, patron]) => patron.test(a.nombre)) ?? ['Otros'])[0];
            if (!grupos.has(titulo)) grupos.set(titulo, []);
            grupos.get(titulo).push(a);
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
                        ['amarillo', 'AMARILLO · MARTILLO'],
                        ['azul', 'AZUL · ELEVADOR Y PALA'],
                        [null, 'Comunes'],
                    ];
                    for (const [dueno, rotulo] of bloques) {
                        const propios = items.filter((a) => robotDelArma(a.nombre) === dueno);
                        if (propios.length === 0) continue;
                        hijos.push(crear('p', `aj-robot ${dueno ? `aj-robot-${dueno}` : ''}`, rotulo), ...propios.map(control));
                    }
                } else {
                    hijos.push(...items.map(control));
                }
                det.append(crear('summary', '', `${titulo} (${items.length})`), ...hijos);
                return det;
            }),
        );
    }

    // ---------- Leer los ajustes del hub ----------
    function leer() {
        recibiendo = [];
        mensaje = 'Leyendo ajustes del hub…';
        pintarEstado();
        window.clearTimeout(temporizadorDesc);
        temporizadorDesc = window.setTimeout(() => {
            if (recibiendo === null) return;
            recibiendo = null;
            mensaje = 'El programa no respondió a DESC. ¿Está en marcha sumo_master_v2.py?';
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
        mensaje = `${ajustes.length} ajustes leídos del hub.`;
        pintarEstado();
    }

    // ---------- Datos en vivo ----------
    function telemetria(linea) {
        const chips = [...linea.matchAll(/(\w+)=(\S+)/g)].map(([, k, v]) => {
            const chip = crear('span', 'aj-chip');
            chip.append(crear('small', '', k), ` ${v}`);
            return chip;
        });
        datos.replaceChildren(...chips);
        checkTel.checked = true;
    }

    /** Devuelve true si la línea de la consola era de los ajustes y no hay que enseñarla. */
    function alLinea(linea) {
        if (linea.startsWith('T ')) {
            telemetria(linea);
            return true;
        }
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
                sistema(`${m[1]} se aplica al reiniciar: pulsa «Guardar en el hub» y vuelve a ejecutar el programa.`);
            }
            return true;
        }
        if (linea.startsWith('OK telemetría')) return true;
        if (linea.startsWith('OK guardado')) {
            sinGuardar = false;
            pintarEstado();
            sistema('Ajustes guardados en el hub.');
            return true;
        }
        if (linea.startsWith('OK cargado')) {
            sinGuardar = false;
            pintarEstado();
            sistema('Ajustes guardados cargados.');
            return true;
        }
        if (linea.startsWith('OK valores del programa')) {
            sistema('Vueltos los valores del programa (sin guardar).');
            return true;
        }
        return false;
    }

    // ---------- Botones ----------
    $('aj-leer').addEventListener('click', leer);
    $('aj-guardar').addEventListener('click', () => void orden('SAVE'));
    $('aj-cargar').addEventListener('click', () => {
        void orden('LOAD');
        leer();
    });
    $('aj-reset').addEventListener('click', () => {
        void orden('RESET');
        sinGuardar = true;
        leer();
    });
    for (const boton of document.querySelectorAll('[data-orden]')) {
        boton.addEventListener('click', () => void enviar(boton.dataset.orden));
    }
    checkTel.addEventListener('change', () => {
        void orden(checkTel.checked ? 'TEL ON' : 'TEL OFF');
        if (!checkTel.checked) datos.replaceChildren();
    });

    return {
        alLinea,
        /** Activa o desactiva todo lo que solo tiene sentido con un hub conectado. */
        habilitar(conectado) {
            for (const el of document.querySelectorAll('[data-aj]')) el.disabled = !conectado;
            lista.disabled = !conectado;
        },
        /** El programa del hub acaba de arrancar: pide los ajustes. */
        programaEnMarcha() {
            programaCorriendo = true;
            window.setTimeout(leer, 1500);
        },
        /** Se abre la pestaña Ajustes: si el programa corre y aún no hay lista, la pide. */
        alMostrar() {
            if (programaCorriendo && ajustes.length === 0 && recibiendo === null) leer();
        },
        programaParado() {
            programaCorriendo = false;
            if (ajustes.length > 0) {
                mensaje = 'Programa parado: cuando vuelva a estar en marcha pulsa «Leer ajustes del hub».';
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
            datos.replaceChildren();
            checkTel.checked = false;
        },
    };
}
