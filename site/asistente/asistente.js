// Asistente «Nuevo robot» del Taller.
// Guía paso a paso para configurar un robot inventado y genera un .py a partir de
// programas/robot_libre.py. Toda la configuración viaja dentro del propio .py (línea
// «# asistente: {...}»), así que abrir ese archivo en la app recupera el asistente.
// No guarda nada en el navegador: la foto vive solo mientras la página esté abierta.

const PUERTOS = ['A', 'B', 'C', 'D', 'E', 'F'];
const PASOS = ['Robot', 'Escanear', 'Puertos', 'Ruedas', 'Mando', 'Reglas', 'Generar'];
const MARCA_JSON = '# asistente: ';

const ACCIONES = {
    golpe: { texto: 'Golpe y vuelta', ayuda: 'Va hasta la posición de golpe, espera un poco y vuelve al reposo. Para martillos y brazos.' },
    alternar: { texto: 'Alternar dos posiciones', ayuda: 'Cada pulsación cambia entre la posición 1 y la 2. Para palas, rampas o compuertas.' },
    vaiven: { texto: 'Vaivén continuo', ayuda: 'Una pulsación lo pone a ir y volver sin parar; otra lo para. Para sierras o brazos que molestan.' },
    atasco: { texto: 'Apretar hasta atascarse', ayuda: 'Gira hasta que no puede más y se queda sujetando; la siguiente pulsación abre. Para pinzas.' },
    mientras: { texto: 'Girar mientras pulso', ayuda: 'Gira solo mientras mantienes el botón. Para cintas, rodillos o grúas.' },
};
const PARADAS = { hold: 'mantener la posición', freno: 'frenar', suelto: 'soltar (gira libre)' };
const SI = {
    cerca: { texto: 've algo cerca', sensor: 'distancia', valor: ['mm', 150, 30, 1000] },
    borde: { texto: 've el borde blanco', sensor: 'color', valor: ['% de luz', 40, 5, 95] },
    volcado: { texto: 'lo vuelcan', sensor: null },
    fuerza: { texto: 'aprietan el sensor de fuerza', sensor: 'fuerza' },
    golpe_recibido: { texto: 'recibe un golpe', sensor: null },
};
const BOTONES_MANDO = [
    ['LEFT_PLUS', 'A +'],
    ['LEFT', 'A rojo'],
    ['LEFT_MINUS', 'A −'],
    ['RIGHT_PLUS', 'B +'],
    ['RIGHT', 'B rojo'],
    ['RIGHT_MINUS', 'B −'],
    ['CENTER', 'verde'],
];
const PLANTILLAS = {
    coche: { LEFT_PLUS: 'adelante', LEFT_MINUS: 'atras', RIGHT_PLUS: 'derecha', RIGHT_MINUS: 'izquierda', CENTER: 'modo' },
    tanque: { LEFT_PLUS: 'izq_adelante', LEFT_MINUS: 'izq_atras', RIGHT_PLUS: 'der_adelante', RIGHT_MINUS: 'der_atras', CENTER: 'modo' },
};
const MOVIMIENTOS = {
    adelante: 'avanzar',
    atras: 'retroceder',
    izquierda: 'girar a la izquierda',
    derecha: 'girar a la derecha',
    izq_adelante: 'rueda izquierda adelante',
    izq_atras: 'rueda izquierda atrás',
    der_adelante: 'rueda derecha adelante',
    der_atras: 'rueda derecha atrás',
};
const OTRAS = { marcha: 'cambiar de marcha', modo: 'cambiar de modo (manual / auto)', pitar: 'pitar', parar: 'parar todo', retroceder: 'retroceder un poco', girar: 'dar media vuelta', nada: 'nada' };
const TIPO_TEXTO = { motor: 'motor', distancia: 'sensor de distancia', color: 'sensor de color', fuerza: 'sensor de fuerza', nada: 'vacío' };

function h(etiqueta, props = {}, ...hijos) {
    const el = document.createElement(etiqueta);
    for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'style') el.style.cssText = v;
        else if (k in el && typeof v !== 'string') el[k] = v;
        else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of hijos.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
    return el;
}

function estadoNuevo() {
    return {
        nombre: '',
        conexion: null,
        puertos: Object.fromEntries(PUERTOS.map((p) => [p, { tipo: 'nada', rol: 'nada' }])),
        motores: {},
        ruedas: { diametro: 56, eje: 112, izq_inv: false, der_inv: false },
        mando: { usar: true, plantilla: 'coche', ...PLANTILLAS.coche, LEFT: 'nada', RIGHT: 'marcha' },
        app: { B1: 'nada', B3: 'nada' },
        reglas: [],
        auto: { buscar: false, giro: 120 },
        inicio: { cuenta: 0 },
        escaneado: false,
    };
}

function motorNuevo(p) {
    return { puerto: p, nombre: `motor ${p}`, accion: 'golpe', sentido: 1, velocidad: 600, pos1: 0, pos2: 90, espera: 150, parada: 'hold', fuerza: 70 };
}

/** Valor de JavaScript -> literal de Python. */
function aPython(v, sangria = '') {
    if (v === null || v === undefined) return 'None';
    if (v === true) return 'True';
    if (v === false) return 'False';
    if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v)) : '0';
    if (typeof v === 'string') return JSON.stringify(v);
    const dentro = `${sangria}    `;
    if (Array.isArray(v)) {
        if (v.length === 0) return '[]';
        return `[\n${v.map((x) => dentro + aPython(x, dentro)).join(',\n')},\n${sangria}]`;
    }
    const pares = Object.entries(v).map(([k, x]) => `${dentro}${JSON.stringify(k)}: ${aPython(x, dentro)}`);
    return pares.length ? `{\n${pares.join(',\n')},\n${sangria}}` : '{}';
}

const limpio = (t, largo = 24) => String(t ?? '').replace(/[\r\n|"\\]/g, ' ').trim().slice(0, largo);

/** Estado del asistente -> CONFIG que entiende robot_libre.py. */
export function aConfig(st) {
    const roles = st.puertos;
    const izq = PUERTOS.find((p) => roles[p].rol === 'rueda_izq');
    const der = PUERTOS.find((p) => roles[p].rol === 'rueda_der');
    const sensor = (tipo) => PUERTOS.find((p) => roles[p].tipo === tipo && roles[p].rol !== 'nada') ?? null;
    const motores = PUERTOS.filter((p) => roles[p].rol === 'arma').map((p) => {
        const m = st.motores[p] ?? motorNuevo(p);
        const c = { puerto: p, nombre: limpio(m.nombre) || `motor ${p}`, accion: m.accion, velocidad: m.velocidad, parada: m.parada, fuerza: m.fuerza };
        if (m.accion === 'golpe') Object.assign(c, { pos1: 0, pos2: m.pos2, espera: m.espera, sentido: m.pos2 < 0 ? -1 : 1 });
        else if (m.accion === 'alternar' || m.accion === 'vaiven') Object.assign(c, { pos1: m.pos1, pos2: m.pos2, sentido: 1 });
        else c.sentido = m.sentido < 0 ? -1 : 1;
        return c;
    });
    const mando = { usar: st.mando.usar };
    for (const [b] of BOTONES_MANDO) mando[b] = st.mando[b] ?? 'nada';
    return {
        nombre: limpio(st.nombre).toUpperCase() || 'ROBOT',
        ruedas: izq && der ? { izq, der, izq_inv: st.ruedas.izq_inv, der_inv: st.ruedas.der_inv, diametro: st.ruedas.diametro, eje: st.ruedas.eje } : null,
        motores,
        sensores: { distancia: sensor('distancia'), color: sensor('color'), fuerza: sensor('fuerza') },
        mando,
        app: { B1: st.app.B1, B3: st.app.B3 },
        reglas: st.reglas.map((r) => {
            const c = { si: r.si, hacer: r.hacer, cuando: r.cuando };
            if (SI[r.si]?.valor) c.valor = r.valor;
            return c;
        }),
        auto: { buscar: st.auto.buscar && !!sensor('distancia') && !!(izq && der), giro: st.auto.giro },
        inicio: { cuenta: st.inicio.cuenta },
    };
}

/** Problemas que impiden generar (errores) o que conviene mirar (avisos). */
export function revisar(st) {
    const errores = [];
    const avisos = [];
    const roles = st.puertos;
    if (!limpio(st.nombre)) errores.push('Ponle un nombre al robot (paso 1).');
    const izq = PUERTOS.filter((p) => roles[p].rol === 'rueda_izq');
    const der = PUERTOS.filter((p) => roles[p].rol === 'rueda_der');
    if (izq.length > 1 || der.length > 1) errores.push('Solo puede haber una rueda izquierda y una derecha.');
    if (izq.length !== der.length) errores.push('Falta una rueda: marca la izquierda y la derecha, o ninguna.');
    const armas = PUERTOS.filter((p) => roles[p].rol === 'arma');
    for (const p of armas) {
        const m = st.motores[p];
        if (!m) continue;
        if (m.accion === 'golpe' && Math.abs(m.pos2) < 5) errores.push(`${m.nombre} (${p}): enseña la posición de golpe (paso 3).`);
        if ((m.accion === 'alternar' || m.accion === 'vaiven') && Math.abs(m.pos2 - m.pos1) < 5)
            errores.push(`${m.nombre} (${p}): las dos posiciones son casi iguales (paso 3).`);
    }
    const hay = (tipo) => PUERTOS.some((p) => roles[p].tipo === tipo && roles[p].rol !== 'nada');
    st.reglas.forEach((r, i) => {
        const s = SI[r.si]?.sensor;
        if (s && !hay(s)) errores.push(`Regla ${i + 1}: necesita un ${TIPO_TEXTO[s]} y el robot no tiene.`);
        if (r.hacer === 'nada') avisos.push(`Regla ${i + 1}: no hace nada.`);
        if (r.hacer.startsWith('m:') && !armas.includes(r.hacer.slice(2))) errores.push(`Regla ${i + 1}: usa un motor que ya no es arma.`);
    });
    const acciones = [...Object.values(st.mando), st.app.B1, st.app.B3].filter((a) => typeof a === 'string');
    for (const a of acciones) {
        if (a.startsWith('m:') && !armas.includes(a.slice(2))) errores.push(`Un botón usa el motor ${a.slice(2)}, que ya no es arma (paso 5).`);
    }
    if (izq.length === 0 && armas.length === 0) avisos.push('El robot no tiene ni ruedas ni armas.');
    if (st.mando.usar && !Object.values(st.mando).includes('modo') && st.auto.buscar) avisos.push('Ningún botón del mando cambia de modo: el modo automático solo se podrá poner desde la app.');
    if (armas.length && ![...Object.values(st.mando), st.app.B1, st.app.B3].some((a) => typeof a === 'string' && a.startsWith('m:')) && !st.reglas.some((r) => r.hacer.startsWith('m:')))
        avisos.push('Ningún botón ni regla usa las armas.');
    return { errores, avisos };
}

/** Genera el .py: el motor genérico con su CONFIG y la línea del asistente para reabrirlo. */
export function generarPy(st, motorGenerico) {
    const config = aConfig(st);
    const inicio = motorGenerico.indexOf('# >>> CONFIG');
    const fin = motorGenerico.indexOf('# <<< CONFIG');
    if (inicio < 0 || fin < 0) throw new Error('robot_libre.py no tiene las marcas de CONFIG');
    const guardar = { ...st };
    delete guardar.conexion;
    const bloque =
        '# >>> CONFIG (lo escribe el asistente)\n' +
        `${MARCA_JSON}${JSON.stringify(guardar)}\n` +
        `CONFIG = ${aPython(config)}\n`;
    const cabecera = `# ${config.nombre} · generado con el asistente «Nuevo robot» de BRICKSUMO\n`;
    return cabecera + motorGenerico.slice(0, inicio) + bloque + motorGenerico.slice(fin);
}

/** Si el .py lleva la línea del asistente, devuelve su estado; si no, null. */
export function estadoDesdePy(texto) {
    const linea = texto.split('\n').find((l) => l.startsWith(MARCA_JSON));
    if (!linea) return null;
    try {
        return { ...estadoNuevo(), ...JSON.parse(linea.slice(MARCA_JSON.length)) };
    } catch {
        return null;
    }
}

/**
 * @param raiz            sección donde se pinta el asistente
 * @param robots          { azul, amarillo } de la app (session, enMarcha…)
 * @param subir           async (robot, texto, alEstado) => envía y ejecuta un programa
 * @param mandar          (robot, texto) => manda una orden por la consola del hub
 * @param anadirPrograma  (nombre, texto) => añade el .py a la lista de Programas
 * @param motorGenerico   () => texto de robot_libre.py
 * @param explorador      () => texto de explorador.py
 * @param cerrar          () => volver a las columnas del Taller
 */
export function crearAsistente({ raiz, robots, subir, mandar, anadirPrograma, motorGenerico, explorador, cerrar }) {
    let st = estadoNuevo();
    let paso = 0;
    let foto = null; // URL de la foto (solo en memoria)
    let marcas = []; // [{x, y, texto}] en % sobre la foto
    let marcando = null; // texto de la marca que se va a poner al tocar la foto
    let vivo = {}; // últimas lecturas del explorador: {A: 12, dist: 340, …}
    let empujando = null; // ángulos de las ruedas al empezar a empujar
    let mensaje = '';
    let generado = null; // { nombre, texto }

    const robotConexion = () => (st.conexion ? robots[st.conexion] : null);
    const roles = () => st.puertos;
    const armas = () => PUERTOS.filter((p) => roles()[p].rol === 'arma');
    const nombreMotor = (p) => st.motores[p]?.nombre || `motor ${p}`;
    const opcionesAccion = (incluirMov) => {
        const o = [];
        if (incluirMov) {
            const tanque = st.mando.plantilla === 'tanque';
            for (const [k, t] of Object.entries(MOVIMIENTOS)) if (tanque === k.includes('_')) o.push([k, t]);
        }
        for (const p of armas()) o.push([`m:${p}`, `${nombreMotor(p)} (${p})`]);
        for (const [k, t] of Object.entries(OTRAS)) o.push([k, t]);
        return o;
    };

    function selector(valor, opciones, alCambiar, etiqueta) {
        const s = h('select', { 'aria-label': etiqueta, onchange: (e) => alCambiar(e.target.value) });
        for (const [v, t] of opciones) s.append(h('option', { value: v }, t));
        // una acción que ya no se ofrece (por ejemplo, avanzar en un robot sin ruedas) se sigue viendo
        if (!opciones.some(([v]) => v === valor)) s.prepend(h('option', { value: valor }, etiquetaAccion(valor)));
        s.value = valor;
        return s;
    }

    function numero(valor, min, max, alCambiar, etiqueta, unidad = '') {
        const caja = h('input', {
            type: 'number',
            min: String(min),
            max: String(max),
            value: String(valor),
            'aria-label': etiqueta,
            onchange: (e) => {
                const v = Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0)));
                e.target.value = String(v);
                alCambiar(v);
            },
        });
        return h('span', { class: 'as-num' }, caja, unidad ? h('small', {}, unidad) : null);
    }

    function deslizador(valor, min, max, alCambiar, etiqueta, unidad) {
        const salida = h('b', {}, `${valor} ${unidad}`);
        const r = h('input', {
            type: 'range',
            min: String(min),
            max: String(max),
            value: String(valor),
            'aria-label': etiqueta,
            oninput: (e) => {
                salida.textContent = `${e.target.value} ${unidad}`;
                alCambiar(Number(e.target.value));
            },
        });
        return h('span', { class: 'as-desl' }, r, salida);
    }

    const campo = (texto, ...control) => h('label', { class: 'as-campo' }, h('span', {}, texto), ...control);
    const vivoDe = (clave, sufijo = '°') => h('span', { class: 'as-vivo', 'data-vivo': clave }, vivo[clave] === undefined ? '—' : `${vivo[clave]}${sufijo}`);

    // ---------- Pasos ----------
    function pasoRobot() {
        const entrada = h('input', {
            type: 'text',
            value: st.nombre,
            maxlength: '20',
            placeholder: 'Por ejemplo: PINZAS LOCAS',
            oninput: (e) => {
                st.nombre = e.target.value;
            },
        });
        const archivo = h('input', {
            type: 'file',
            accept: 'image/*',
            capture: 'environment',
            hidden: true,
            onchange: (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (foto) URL.revokeObjectURL(foto);
                foto = URL.createObjectURL(f);
                marcas = [];
                pintar();
            },
        });
        return [
            h('p', { class: 'as-ayuda' }, 'Ponle nombre a tu robot y hazle una foto desde arriba con la tablet. La foto sirve para marcar dónde está cada pieza (en el paso 3); no se guarda en ningún sitio.'),
            campo('Nombre del robot', entrada),
            h('div', { class: 'fila' }, h('button', { type: 'button', onclick: () => archivo.click() }, foto ? 'Cambiar la foto' : 'Hacer o elegir foto'), archivo),
            foto ? fotoConMarcas() : null,
        ];
    }

    function fotoConMarcas() {
        const caja = h('div', {
            class: `as-foto${marcando ? ' marcando' : ''}`,
            onclick: (e) => {
                if (!marcando) return;
                const r = e.currentTarget.getBoundingClientRect();
                marcas = marcas.filter((m) => m.texto !== marcando);
                marcas.push({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100, texto: marcando });
                marcando = null;
                pintar();
            },
        });
        caja.append(h('img', { src: foto, alt: `Foto de ${st.nombre || 'tu robot'}` }));
        for (const m of marcas) caja.append(h('span', { class: 'as-marca', style: `left:${m.x}%;top:${m.y}%` }, m.texto));
        if (marcando) caja.append(h('span', { class: 'as-foto-aviso' }, `Toca en la foto dónde está: ${marcando}`));
        return caja;
    }

    function pasoEscanear() {
        const conectados = Object.entries(robots).filter(([, r]) => r.session !== null);
        const filas = PUERTOS.map((p) => {
            const t = roles()[p].tipo;
            return h(
                'tr',
                {},
                h('th', {}, p),
                h('td', {}, selector(t, Object.entries(TIPO_TEXTO), (v) => {
                    roles()[p].tipo = v;
                    roles()[p].rol = v === 'nada' ? 'nada' : v === 'motor' ? 'arma' : 'sensor';
                    if (v === 'motor' && !st.motores[p]) st.motores[p] = motorNuevo(p);
                    pintar();
                }, `Qué hay en el puerto ${p}`)),
                h('td', {}, t === 'motor' ? vivoDe(p) : t === 'distancia' ? vivoDe('dist', ' mm') : t === 'color' ? vivoDe('luz', ' %') : t === 'fuerza' ? vivoDe('fuerza', '') : ''),
            );
        });
        return [
            h('p', { class: 'as-ayuda' }, 'Conecta el robot nuevo en una de las dos placas de arriba (azul o amarilla) y pulsa Escanear: la app le manda un programa explorador que mira qué hay en cada puerto. Antes, pon cada arma en su postura de reposo: esa será la posición 0.'),
            conectados.length === 0
                ? h('p', { class: 'as-aviso' }, 'No hay ningún robot conectado. Conéctalo arriba, o rellena la tabla a mano.')
                : h(
                      'div',
                      { class: 'fila' },
                      h('span', {}, 'Usar la conexión:'),
                      ...conectados.map(([id]) =>
                          h('button', { type: 'button', class: st.conexion === id ? '' : 'secundario', onclick: () => { st.conexion = id; pintar(); } }, id === 'azul' ? 'Azul' : 'Amarillo'),
                      ),
                      h('button', { type: 'button', disabled: !st.conexion, onclick: escanear }, 'Escanear el robot'),
                      h('button', { type: 'button', class: 'secundario', disabled: !st.conexion || !st.escaneado, onclick: () => void mandar(robotConexion(), 'CERO') }, 'Poner todo a 0'),
                  ),
            mensaje ? h('p', { class: 'as-estado' }, mensaje) : null,
            h('table', { class: 'as-tabla' }, h('thead', {}, h('tr', {}, h('th', {}, 'Puerto'), h('th', {}, 'Qué hay'), h('th', {}, 'Ahora'))), h('tbody', {}, filas)),
            h('p', { class: 'as-nota' }, 'Con el explorador en marcha puedes mover los motores con la mano: los números cambian en directo.'),
        ];
    }

    async function escanear() {
        const robot = robotConexion();
        if (!robot?.session) return;
        mensaje = 'Enviando el explorador…';
        pintar();
        try {
            await subir(robot, explorador(), (t) => {
                mensaje = t;
                pintarEstado();
            });
            mensaje = 'Explorador en marcha: mirando los puertos…';
        } catch (e) {
            mensaje = `No se pudo enviar el explorador: ${e instanceof Error ? e.message : e}`;
        }
        pintar();
    }

    function botonEnsenar(p, clave, texto) {
        return h(
            'button',
            {
                type: 'button',
                class: 'secundario',
                disabled: vivo[p] === undefined,
                'data-ensenar': '',
                title: 'Mueve el motor con la mano hasta la posición y pulsa',
                onclick: () => {
                    st.motores[p][clave] = vivo[p];
                    pintar();
                },
            },
            `${texto}`,
        );
    }

    function fichaMotor(p) {
        const m = st.motores[p] ?? (st.motores[p] = motorNuevo(p));
        const cambiar = (k) => (v) => {
            m[k] = v;
        };
        const cambiarYpintar = (k) => (v) => {
            m[k] = v;
            pintar();
        };
        const filas = [
            campo('Nombre', h('input', { type: 'text', value: m.nombre, maxlength: '20', oninput: (e) => { m.nombre = e.target.value; } })),
            campo('Qué hace', selector(m.accion, Object.entries(ACCIONES).map(([k, a]) => [k, a.texto]), cambiarYpintar('accion'), `Acción de ${m.nombre}`)),
            h('p', { class: 'as-nota' }, ACCIONES[m.accion].ayuda),
            campo('Velocidad', deslizador(m.velocidad, 50, 1000, cambiar('velocidad'), 'Velocidad', 'deg/s')),
        ];
        const ahora = h('span', { class: 'as-ahora' }, 'Ahora: ', vivoDe(p));
        if (m.accion === 'golpe') {
            filas.push(
                h('div', { class: 'as-ensenar' }, ahora, botonEnsenar(p, 'pos2', 'Aquí es el golpe'), campo('Golpe', numero(m.pos2, -720, 720, cambiar('pos2'), 'Posición de golpe', '°'))),
                campo('Espera antes de volver', numero(m.espera, 0, 2000, cambiar('espera'), 'Espera', 'ms')),
            );
        } else if (m.accion === 'alternar' || m.accion === 'vaiven') {
            filas.push(
                h(
                    'div',
                    { class: 'as-ensenar' },
                    ahora,
                    botonEnsenar(p, 'pos1', 'Aquí es la posición 1'),
                    campo('Pos. 1', numero(m.pos1, -720, 720, cambiar('pos1'), 'Posición 1', '°')),
                    botonEnsenar(p, 'pos2', 'Aquí es la posición 2'),
                    campo('Pos. 2', numero(m.pos2, -720, 720, cambiar('pos2'), 'Posición 2', '°')),
                ),
            );
        } else {
            filas.push(
                h(
                    'div',
                    { class: 'as-ensenar' },
                    ahora,
                    h('button', {
                        type: 'button',
                        class: 'secundario',
                        disabled: vivo[p] === undefined || vivo[p] === 0,
                        'data-ensenar': '',
                        title: 'Gíralo un poco con la mano hacia donde tiene que ir y pulsa',
                        onclick: () => {
                            m.sentido = vivo[p] < 0 ? -1 : 1;
                            pintar();
                        },
                    }, m.accion === 'atasco' ? 'Hacia aquí cierra' : 'Hacia aquí gira'),
                    campo('Sentido', selector(String(m.sentido), [['1', 'positivo (+)'], ['-1', 'negativo (−)']], (v) => cambiarYpintar('sentido')(Number(v)), 'Sentido')),
                ),
            );
        }
        filas.push(
            campo('Al parar', selector(m.parada, Object.entries(PARADAS), cambiar('parada'), 'Al parar')),
            campo('Fuerza máxima', deslizador(m.fuerza, 10, 100, cambiar('fuerza'), 'Fuerza máxima', '%')),
            h('p', { class: 'as-nota' }, 'Con poca fuerza, si algo se atasca el motor cede en vez de forzar engranajes. Los finales de movimiento enseñados quedan fijos en el programa.'),
        );
        return h('div', { class: 'as-ficha' }, ...filas);
    }

    function pasoPuertos() {
        const usados = PUERTOS.filter((p) => roles()[p].tipo !== 'nada');
        if (usados.length === 0) return [h('p', { class: 'as-aviso' }, 'Todavía no sabemos qué hay en los puertos: vuelve al paso 2 y escanea, o rellena la tabla a mano.')];
        const tarjetas = usados.map((p) => {
            const t = roles()[p].tipo;
            let cuerpo;
            if (t === 'motor') {
                const rol = selector(roles()[p].rol, [['arma', 'arma o mecanismo'], ['rueda_izq', 'rueda izquierda'], ['rueda_der', 'rueda derecha'], ['nada', 'no usar']], (v) => {
                    roles()[p].rol = v;
                    if (v === 'arma' && !st.motores[p]) st.motores[p] = motorNuevo(p);
                    pintar();
                }, `Para qué sirve el motor ${p}`);
                cuerpo = [campo('Para qué sirve', rol), roles()[p].rol === 'arma' ? fichaMotor(p) : null];
            } else {
                cuerpo = [
                    h('p', {}, `${TIPO_TEXTO[t]} · lectura: `, vivoDe(t === 'distancia' ? 'dist' : t === 'color' ? 'luz' : 'fuerza', t === 'distancia' ? ' mm' : t === 'color' ? ' %' : '')),
                    campo('¿Lo usa el programa?', selector(roles()[p].rol === 'nada' ? 'nada' : 'sensor', [['sensor', 'sí'], ['nada', 'no']], (v) => { roles()[p].rol = v; pintar(); }, `Usar el sensor ${p}`)),
                ];
            }
            const etiqueta = t === 'motor' ? (roles()[p].rol === 'arma' ? nombreMotor(p) : roles()[p].rol === 'rueda_izq' ? 'rueda izq.' : roles()[p].rol === 'rueda_der' ? 'rueda der.' : `motor ${p}`) : TIPO_TEXTO[t];
            return h(
                'section',
                { class: 'as-puerto' },
                h('h3', {}, `Puerto ${p}`, foto ? h('button', { type: 'button', class: 'secundario as-mini', onclick: () => { marcando = `${p} · ${etiqueta}`; pintar(); } }, 'Marcar en la foto') : null),
                ...cuerpo,
            );
        });
        return [
            h('p', { class: 'as-ayuda' }, 'Di para qué sirve cada cosa. En las armas, mueve el motor con la mano hasta cada posición y pulsa su botón: la app apunta el ángulo exacto.'),
            foto ? fotoConMarcas() : null,
            h('div', { class: 'as-puertos' }, ...tarjetas),
        ];
    }

    function pasoRuedas() {
        const izq = PUERTOS.find((p) => roles()[p].rol === 'rueda_izq');
        const der = PUERTOS.find((p) => roles()[p].rol === 'rueda_der');
        if (!izq || !der) return [h('p', { class: 'as-aviso' }, 'Este robot no tiene las dos ruedas marcadas (paso 3). Si no se mueve, sigue al paso siguiente.')];
        const r = st.ruedas;
        return [
            h('p', { class: 'as-ayuda' }, `Rueda izquierda en ${izq}, derecha en ${der}. Mide bien el ancho: de centro a centro de las dos ruedas.`),
            campo('Diámetro de la rueda', selector(String(r.diametro), [['56', '56 mm (SPIKE pequeña)'], ['88', '88 mm (SPIKE grande)'], ['62', '62 mm (Technic)'], ['44', '44 mm']], (v) => { r.diametro = Number(v); }, 'Diámetro')),
            campo('Ancho entre ruedas', numero(r.eje, 40, 300, (v) => { r.eje = v; }, 'Ancho entre ruedas', 'mm')),
            h('h3', {}, '¿Hacia dónde es adelante?'),
            h('p', { class: 'as-nota' }, 'Pulsa «Empezar», empuja el robot con la mano un palmo hacia delante y pulsa «Listo». Así la app sabe si algún motor va al revés.'),
            h(
                'div',
                { class: 'fila' },
                h('span', { class: 'as-ahora' }, `Izq. ${izq}: `, vivoDe(izq), ` · Der. ${der}: `, vivoDe(der)),
                h('button', { type: 'button', class: 'secundario', disabled: vivo[izq] === undefined, onclick: () => { empujando = { izq: vivo[izq], der: vivo[der] }; mensaje = 'Ahora empuja hacia delante y pulsa Listo.'; pintar(); } }, 'Empezar'),
                h('button', {
                    type: 'button',
                    disabled: !empujando,
                    onclick: () => {
                        const di = vivo[izq] - empujando.izq;
                        const dd = vivo[der] - empujando.der;
                        if (Math.abs(di) < 20 || Math.abs(dd) < 20) {
                            mensaje = 'Casi no se han movido las ruedas: empuja un poco más.';
                        } else {
                            r.izq_inv = di > 0; // la izquierda avanza girando al revés que la derecha
                            r.der_inv = dd < 0;
                            mensaje = `Hecho: izquierda ${r.izq_inv ? 'invertida' : 'normal'}, derecha ${r.der_inv ? 'invertida' : 'normal'}.`;
                        }
                        empujando = null;
                        pintar();
                    },
                }, 'Listo'),
            ),
            mensaje ? h('p', { class: 'as-estado' }, mensaje) : null,
            h('div', { class: 'fila' },
                h('label', { class: 'as-check' }, h('input', { type: 'checkbox', checked: r.izq_inv, onchange: (e) => { r.izq_inv = e.target.checked; } }), 'invertir la izquierda'),
                h('label', { class: 'as-check' }, h('input', { type: 'checkbox', checked: r.der_inv, onchange: (e) => { r.der_inv = e.target.checked; } }), 'invertir la derecha')),
        ];
    }

    let botonElegido = 'LEFT_PLUS';
    function pasoMando() {
        const tieneRuedas = PUERTOS.some((p) => roles()[p].rol === 'rueda_izq');
        const mando = st.mando;
        const dibujo = h('div', { class: 'as-mando', role: 'group', 'aria-label': 'Mando LEGO: toca un botón' });
        for (const lado of ['LEFT', 'RIGHT']) {
            const col = h('div', { class: 'as-mando-lado' }, h('span', { class: 'as-mando-letra' }, lado === 'LEFT' ? 'A' : 'B'));
            for (const [b, t] of BOTONES_MANDO.filter(([b]) => b.startsWith(lado))) {
                const forma = b.endsWith('PLUS') ? '+' : b.endsWith('MINUS') ? '−' : '';
                col.append(
                    h('button', {
                        type: 'button',
                        class: `as-btn-mando ${forma ? 'gris' : 'rojo'}${botonElegido === b ? ' elegido' : ''}`,
                        'aria-label': `Botón ${t}: ${etiquetaAccion(mando[b])}`,
                        onclick: () => { botonElegido = b; pintar(); },
                    }, forma),
                    h('small', {}, etiquetaAccion(mando[b])),
                );
            }
            dibujo.append(col);
            if (lado === 'LEFT') {
                dibujo.append(h('div', { class: 'as-mando-centro' }, h('button', { type: 'button', class: `as-btn-mando verde${botonElegido === 'CENTER' ? ' elegido' : ''}`, 'aria-label': `Botón verde: ${etiquetaAccion(mando.CENTER)}`, onclick: () => { botonElegido = 'CENTER'; pintar(); } }), h('small', {}, etiquetaAccion(mando.CENTER))));
            }
        }
        const nombreBoton = BOTONES_MANDO.find(([b]) => b === botonElegido)[1];
        return [
            h('p', { class: 'as-ayuda' }, 'Toca un botón del mando y elige qué hace. Empieza con una plantilla de conducción y luego cambia lo que quieras.'),
            h('label', { class: 'as-check' }, h('input', { type: 'checkbox', checked: mando.usar, onchange: (e) => { mando.usar = e.target.checked; pintar(); } }), 'Usar el mando LEGO (si no, se conduce desde la app)'),
            tieneRuedas
                ? campo('Plantilla de conducción', selector(mando.plantilla, [['coche', 'coche: A avanza y retrocede, B gira'], ['tanque', 'tanque: A rueda izquierda, B rueda derecha']], (v) => {
                      mando.plantilla = v;
                      Object.assign(mando, PLANTILLAS[v]);
                      pintar();
                  }, 'Plantilla'))
                : null,
            mando.usar ? dibujo : null,
            mando.usar ? campo(`El botón «${nombreBoton}» hace`, selector(mando[botonElegido] ?? 'nada', opcionesAccion(tieneRuedas), (v) => { mando[botonElegido] = v; pintar(); }, `Acción del botón ${nombreBoton}`)) : null,
            h('h3', {}, 'Botones de la app (Taller)'),
            campo('GOLPE', selector(st.app.B1, opcionesAccion(false), (v) => { st.app.B1 = v; }, 'Botón GOLPE de la app')),
            campo('Especial', selector(st.app.B3, opcionesAccion(false), (v) => { st.app.B3 = v; }, 'Botón Especial de la app')),
            h('p', { class: 'as-nota' }, 'En la app, Marcha y Modo hacen siempre eso mismo, y el joystick conduce.'),
        ];
    }

    function etiquetaAccion(a) {
        if (!a || a === 'nada') return '—';
        if (a.startsWith('m:')) return nombreMotor(a.slice(2));
        return MOVIMIENTOS[a] ?? OTRAS[a] ?? a;
    }

    function pasoReglas() {
        const hayDist = PUERTOS.some((p) => roles()[p].tipo === 'distancia' && roles()[p].rol !== 'nada');
        const tieneRuedas = PUERTOS.some((p) => roles()[p].rol === 'rueda_izq');
        const filas = st.reglas.map((r, i) =>
            h(
                'div',
                { class: 'as-regla' },
                h('b', {}, `${i + 1}.`),
                h('span', {}, 'Cuando'),
                selector(r.si, Object.entries(SI).map(([k, s]) => [k, s.texto]), (v) => {
                    r.si = v;
                    if (SI[v].valor) r.valor = SI[v].valor[1];
                    pintar();
                }, `Regla ${i + 1}: cuando`),
                SI[r.si].valor ? numero(r.valor ?? SI[r.si].valor[1], SI[r.si].valor[2], SI[r.si].valor[3], (v) => { r.valor = v; }, 'Valor', SI[r.si].valor[0]) : null,
                h('span', {}, 'entonces'),
                selector(r.hacer, opcionesAccion(false), (v) => { r.hacer = v; }, `Regla ${i + 1}: entonces`),
                selector(r.cuando, [['siempre', 'siempre'], ['auto', 'solo en modo auto']], (v) => { r.cuando = v; }, `Regla ${i + 1}: en qué modo`),
                h('button', { type: 'button', class: 'secundario as-mini', 'aria-label': `Quitar la regla ${i + 1}`, onclick: () => { st.reglas.splice(i, 1); pintar(); } }, 'Quitar'),
            ),
        );
        return [
            h('p', { class: 'as-ayuda' }, 'Las reglas hacen que el robot reaccione solo. Por ejemplo: cuando ve algo cerca, entonces golpea. Cada regla espera un poco antes de repetirse.'),
            ...filas,
            h('button', {
                type: 'button',
                class: 'secundario',
                onclick: () => {
                    st.reglas.push({ si: hayDist ? 'cerca' : 'volcado', valor: 150, hacer: armas()[0] ? `m:${armas()[0]}` : 'pitar', cuando: 'siempre' });
                    pintar();
                },
            }, 'Añadir regla'),
            h('h3', {}, 'Modo automático'),
            hayDist && tieneRuedas
                ? h('label', { class: 'as-check' }, h('input', { type: 'checkbox', checked: st.auto.buscar, onchange: (e) => { st.auto.buscar = e.target.checked; } }), 'En modo auto, gira buscando y va a por lo que ve')
                : h('p', { class: 'as-nota' }, 'Para buscar al rival solo necesita ruedas y un sensor de distancia.'),
            campo('Cuenta atrás al arrancar', selector(String(st.inicio.cuenta), [['0', 'sin cuenta'], ['3', '3 segundos'], ['5', '5 segundos']], (v) => { st.inicio.cuenta = Number(v); }, 'Cuenta atrás')),
        ];
    }

    function pasoGenerar() {
        const { errores, avisos } = revisar(st);
        const cfg = aConfig(st);
        const nombreArchivo = `${(limpio(st.nombre) || 'robot').toLowerCase().replace(/[^a-z0-9ñáéíóú]+/g, '_').replace(/^_|_$/g, '') || 'robot'}.py`;
        const ficha = h(
            'div',
            { class: 'as-resumen', id: 'ficha-robot' },
            h('h3', {}, `${cfg.nombre}`),
            foto ? fotoConMarcas() : null,
            h('ul', {},
                cfg.ruedas ? h('li', {}, `Ruedas: izquierda ${cfg.ruedas.izq}, derecha ${cfg.ruedas.der} · ${cfg.ruedas.diametro} mm · ${cfg.ruedas.eje} mm de ancho`) : h('li', {}, 'Sin ruedas'),
                ...cfg.motores.map((m) => h('li', {}, `${m.puerto} · ${m.nombre}: ${ACCIONES[m.accion].texto.toLowerCase()}${m.pos2 !== undefined ? ` (${m.pos1 ?? 0}° ↔ ${m.pos2}°)` : ''}, ${m.velocidad} deg/s, fuerza ${m.fuerza} %`)),
                ...Object.entries(cfg.sensores).filter(([, p]) => p).map(([t, p]) => h('li', {}, `${p} · ${TIPO_TEXTO[t]}`)),
                cfg.mando.usar
                    ? h('li', {}, 'Mando: ', BOTONES_MANDO.filter(([b]) => cfg.mando[b] !== 'nada').map(([b, t]) => `${t} → ${etiquetaAccion(cfg.mando[b])}`).join(' · '))
                    : h('li', {}, 'Sin mando LEGO: se conduce desde la app'),
                ...cfg.reglas.map((r, i) => h('li', {}, `Regla ${i + 1}: cuando ${SI[r.si].texto}${r.valor !== undefined ? ` (${r.valor} ${SI[r.si].valor[0]})` : ''} → ${etiquetaAccion(r.hacer)}${r.cuando === 'auto' ? ' (modo auto)' : ''}`)),
            ),
        );
        let texto = '';
        if (errores.length === 0) {
            try {
                texto = generarPy(st, motorGenerico());
            } catch (e) {
                errores.push(e instanceof Error ? e.message : String(e));
            }
        }
        generado = texto ? { nombre: nombreArchivo, texto } : null;
        return [
            ficha,
            errores.length ? h('div', { class: 'as-aviso' }, h('b', {}, 'Falta arreglar:'), h('ul', {}, ...errores.map((e) => h('li', {}, e)))) : null,
            avisos.length ? h('div', { class: 'as-nota' }, h('b', {}, 'Para mirar:'), h('ul', {}, ...avisos.map((e) => h('li', {}, e)))) : null,
            h(
                'div',
                { class: 'fila' },
                h('button', { type: 'button', class: 'principal', disabled: !generado, onclick: () => { anadirPrograma(generado.nombre, generado.texto); mensaje = `${generado.nombre} añadido a Programas: envíalo a un robot desde ahí.`; pintar(); } }, 'Añadir a Programas'),
                h('button', { type: 'button', class: 'secundario', disabled: !generado, onclick: () => descargar(generado.nombre, generado.texto) }, 'Descargar'),
                h('button', { type: 'button', class: 'secundario', onclick: () => window.print() }, 'Imprimir ficha'),
            ),
            mensaje ? h('p', { class: 'as-estado' }, mensaje) : null,
            generado ? h('details', { class: 'as-codigo' }, h('summary', {}, `Ver el código (${generado.texto.split('\n').length} líneas)`), h('pre', {}, generado.texto)) : null,
        ];
    }

    function descargar(nombre, texto) {
        const url = URL.createObjectURL(new Blob([texto], { type: 'text/x-python' }));
        const a = h('a', { href: url, download: nombre });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    const DIBUJAR = [pasoRobot, pasoEscanear, pasoPuertos, pasoRuedas, pasoMando, pasoReglas, pasoGenerar];

    function pintar() {
        const nav = h(
            'ol',
            { class: 'as-pasos' },
            ...PASOS.map((t, i) => h('li', {}, h('button', { type: 'button', class: i === paso ? 'actual' : '', 'aria-current': i === paso ? 'step' : null, onclick: () => ir(i) }, `${i + 1}. ${t}`))),
        );
        const pie = h(
            'div',
            { class: 'as-pie' },
            h('button', { type: 'button', class: 'secundario', onclick: () => (paso === 0 ? cerrar() : ir(paso - 1)) }, paso === 0 ? 'Salir del asistente' : 'Anterior'),
            paso < PASOS.length - 1 ? h('button', { type: 'button', class: 'principal', onclick: () => ir(paso + 1) }, 'Siguiente') : h('button', { type: 'button', class: 'secundario', onclick: cerrar }, 'Terminar'),
        );
        raiz.replaceChildren(
            h('div', { class: 'as-cab' }, h('h2', {}, 'Crear robot nuevo'), h('button', { type: 'button', class: 'secundario as-mini', onclick: cerrar }, 'Cerrar')),
            nav,
            h('div', { class: 'as-cuerpo' }, ...DIBUJAR[paso]().filter(Boolean)),
            pie,
        );
    }

    function pintarEstado() {
        const e = raiz.querySelector('.as-estado');
        if (e) e.textContent = mensaje;
    }

    function ir(n) {
        paso = Math.max(0, Math.min(PASOS.length - 1, n));
        mensaje = '';
        marcando = null;
        pintar();
        raiz.scrollIntoView({ block: 'start' });
    }

    function pintarVivo() {
        for (const el of raiz.querySelectorAll('[data-vivo]')) {
            const k = el.dataset.vivo;
            const sufijo = k === 'dist' ? ' mm' : k === 'luz' ? ' %' : k === 'fuerza' ? '' : '°';
            el.textContent = vivo[k] === undefined ? '—' : `${vivo[k]}${sufijo}`;
        }
        // los botones se activan en cuanto llegan ángulos
        for (const b of raiz.querySelectorAll('.as-ensenar button[disabled], .as-cuerpo button[disabled]')) {
            if (b.dataset.ensenar !== undefined || b.textContent === 'Empezar') b.disabled = false;
        }
    }

    return {
        /** Líneas del hub de la conexión elegida. Devuelve true si eran del explorador. */
        alLinea(robot, linea) {
            let m;
            if (linea.startsWith('V ')) {
                if (st.conexion === robot.id) {
                    for (const [, k, v] of linea.slice(2).matchAll(/(\w+)=(-?\d+)/g)) vivo[k] = Number(v);
                    if (!raiz.hidden) pintarVivo();
                }
                return true;
            }
            if ((m = linea.match(/^DEV ([A-F]) (\w+)$/))) {
                if (st.conexion !== robot.id) return true;
                const tipo = TIPO_TEXTO[m[2]] ? m[2] : 'nada';
                const anterior = st.puertos[m[1]];
                st.puertos[m[1]] = { tipo, rol: anterior.tipo === tipo ? anterior.rol : tipo === 'nada' ? 'nada' : tipo === 'motor' ? 'arma' : 'sensor' };
                if (tipo === 'motor' && !st.motores[m[1]]) st.motores[m[1]] = motorNuevo(m[1]);
                return true;
            }
            if (linea === 'OK escaneo') {
                if (st.conexion !== robot.id) return true;
                st.escaneado = true;
                vivo = {};
                const n = PUERTOS.filter((p) => st.puertos[p].tipo !== 'nada').length;
                mensaje = `Escaneo hecho: ${n} cosas enchufadas. Mueve los motores con la mano para ver sus ángulos.`;
                if (!raiz.hidden) pintar();
                return true;
            }
            return linea === 'OK cero' || linea.startsWith('OK explorador');
        },
        /** Abre el asistente: vacío, o con el estado guardado en un .py. */
        abrir(estado = null) {
            st = estado ? { ...estadoNuevo(), ...estado } : estadoNuevo();
            paso = 0;
            mensaje = '';
            vivo = {};
            marcas = [];
            const conectado = Object.entries(robots).find(([, r]) => r.session !== null);
            st.conexion = conectado ? conectado[0] : null;
            pintar();
        },
    };
}
