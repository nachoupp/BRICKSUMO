// Pestaña «Datos»: enseña la telemetría (línea T ...) que manda el programa del hub con TEL ON.

const CAMPOS = [
    ['modo', 'MODO', (v) => v],
    ['marcha', 'MARCHA', (v) => v],
    ['dist', 'RADAR', (v) => (Number(v) >= 2000 ? 'nada' : `${v} mm`)],
    ['arma', 'ARMA', (v) => `${v}°`],
    ['vel', 'VELOCIDAD', (v) => `${v} mm/s`],
    ['giro', 'GIRO', (v) => `${v} deg/s`],
    ['caido', 'VOLCADO', (v) => (v === '1' ? '¡SÍ!' : 'No'), (v) => v === '1'],
    ['mando', 'MANDO', (v) => (v === '1' ? 'Sí' : 'No'), (v) => v !== '1'],
    ['imp', 'CHOQUES', (v) => v],
    ['hack', 'HACKEO', (v) => ['—', 'niebla', 'barro', 'mando loco', 'arma dormida', 'congelado'][Number(v)] ?? '—', (v) => Number(v) > 0],
];

export function crearDatos({ enviar }) {
    const rejilla = document.getElementById('datos-rejilla');
    const estado = document.getElementById('datos-estado');
    const celdas = new Map();
    for (const [clave, etiqueta] of CAMPOS) {
        const celda = document.createElement('div');
        const dt = document.createElement('dt');
        dt.textContent = etiqueta;
        const dd = document.createElement('dd');
        dd.textContent = '—';
        celda.append(dt, dd);
        rejilla.append(celda);
        celdas.set(clave, dd);
    }

    let conectado = false;
    let programaCorriendo = false;
    let telPedida = false;
    let ultimoAuto = 0;
    let ultimaT = 0;
    let temporizadorSinDatos = 0;

    function pintarEstado() {
        if (!conectado) estado.textContent = 'Conecta el hub para ver sus datos.';
        else if (!programaCorriendo) estado.textContent = 'El programa no está en marcha: envía sumo_master_v2.py desde Código.';
        else if (performance.now() - ultimaT > 2000) estado.textContent = 'Esperando datos del robot…';
        else estado.textContent = 'Datos en vivo (5 por segundo).';
    }

    function pedirTel() {
        if (!conectado || !programaCorriendo || telPedida) return;
        telPedida = true;
        ultimoAuto = performance.now();
        void enviar('TEL ON');
    }

    window.clearInterval(temporizadorSinDatos);
    temporizadorSinDatos = window.setInterval(pintarEstado, 1000);
    pintarEstado();

    return {
        alTelemetria(linea) {
            ultimaT = performance.now();
            const d = {};
            for (const par of linea.slice(2).split(' ')) {
                const i = par.indexOf('=');
                if (i > 0) d[par.slice(0, i)] = par.slice(i + 1);
            }
            for (const [clave, , formato, alerta] of CAMPOS) {
                if (d[clave] === undefined) continue;
                const dd = celdas.get(clave);
                dd.textContent = formato(d[clave]);
                dd.classList.toggle('alerta', Boolean(alerta?.(d[clave])));
            }
            const cab = document.getElementById('mando-marcha');
            if (cab && d.marcha !== undefined) cab.textContent = `MARCHA ${d.marcha} · ${d.vel ?? 0} mm/s`;
            pintarEstado();
        },
        /** True si la línea es respuesta automática a un TEL ON nuestro (no se enseña en la consola). */
        alLinea(linea) {
            if (performance.now() - ultimoAuto > 1500) return false;
            return /^> TEL ON/i.test(linea) || linea.startsWith('OK telemetría');
        },
        habilitar(c) {
            conectado = c;
            if (!c) {
                telPedida = false;
                programaCorriendo = false;
            }
            pintarEstado();
        },
        programaEnMarcha() {
            programaCorriendo = true;
            telPedida = false;
            window.setTimeout(pedirTel, 2000);
            pintarEstado();
        },
        programaParado() {
            programaCorriendo = false;
            telPedida = false;
            pintarEstado();
        },
        /** Se llama al abrir Mando o Datos: asegura que llegan datos. */
        alMostrar() {
            pedirTel();
        },
    };
}
