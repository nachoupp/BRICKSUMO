// Mando en pantalla: joystick táctil/ratón, teclado y botones B1-B4 del programa del hub.
// Manda "J avance giro" (−100..100) unas 12 veces por segundo mientras haya movimiento.

const PERIODO_MS = 80;

/**
 * @param raiz     elemento del mando de este robot (data-m="zona", "palanca", "avance", "giro" y botones data-mando)
 * @param teclas   { mover: {arriba, abajo, izq, der}, botones: {tecla: orden} } en minúsculas
 * @param activo   () => boolean: si el teclado debe actuar ahora (por ejemplo, solo en el Taller)
 */
export function crearMando({ raiz, enviar, teclas: mapa, activo: visible = () => true }) {
    const $ = (nombre) => raiz.querySelector(`[data-m="${nombre}"]`);
    const zona = $('zona');
    const palanca = $('palanca');
    const lAvance = $('avance');
    const lGiro = $('giro');

    let conectado = false;
    let tactil = { avance: 0, giro: 0 };
    const teclas = new Set();
    let enviando = false;
    let ceros = 0; // envíos de "J 0 0" que faltan tras soltar

    function teclado() {
        const arriba = teclas.has(mapa.mover.arriba);
        const abajo = teclas.has(mapa.mover.abajo);
        const izq = teclas.has(mapa.mover.izq);
        const der = teclas.has(mapa.mover.der);
        return { avance: (arriba ? 100 : 0) - (abajo ? 100 : 0), giro: (der ? 100 : 0) - (izq ? 100 : 0) };
    }

    // El joystick manda; si no se toca, manda el teclado.
    function valor() {
        if (tactil.avance !== 0 || tactil.giro !== 0) return tactil;
        return teclado();
    }

    function pintar(v) {
        lAvance.textContent = `${v.avance} %`;
        lGiro.textContent = `${v.giro} %`;
        const radio = zona.clientWidth / 2 - palanca.clientWidth / 2;
        palanca.style.transform = `translate(${(v.giro / 100) * radio}px, ${(-v.avance / 100) * radio}px)`;
    }

    function ciclo() {
        const v = valor();
        pintar(v);
        if (!conectado || enviando) return;
        const quieto = v.avance === 0 && v.giro === 0;
        if (quieto) {
            if (ceros <= 0) return;
            ceros -= 1;
        } else {
            ceros = 3; // al soltar se repite "J 0 0" por si se pierde alguno
        }
        enviando = true;
        void Promise.resolve(enviar(`J ${v.avance} ${v.giro}`)).finally(() => {
            enviando = false;
        });
    }
    window.setInterval(ciclo, PERIODO_MS);

    // ---------- Joystick táctil ----------
    function mover(e) {
        const r = zona.getBoundingClientRect();
        const radio = r.width / 2;
        let dx = e.clientX - (r.left + radio);
        let dy = e.clientY - (r.top + radio);
        const largo = Math.hypot(dx, dy);
        if (largo > radio) {
            dx = (dx / largo) * radio;
            dy = (dy / largo) * radio;
        }
        const zonaMuerta = 0.08;
        const f = (n) => (Math.abs(n / radio) < zonaMuerta ? 0 : Math.round((n / radio) * 100));
        tactil = { avance: -f(dy), giro: f(dx) };
    }
    zona.addEventListener('pointerdown', (e) => {
        zona.setPointerCapture(e.pointerId);
        mover(e);
    });
    zona.addEventListener('pointermove', (e) => {
        if (zona.hasPointerCapture(e.pointerId)) mover(e);
    });
    const soltar = () => {
        tactil = { avance: 0, giro: 0 };
    };
    zona.addEventListener('pointerup', soltar);
    zona.addEventListener('pointercancel', soltar);

    // ---------- Teclado (solo si la pestaña Mando está a la vista) ----------
    const activo = (e) => {
        const t = e.target;
        if (t instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return false;
        return conectado && visible();
    };
    const MAPA_BOTON = mapa.botones;
    const MOVER = Object.values(mapa.mover);
    window.addEventListener('keydown', (e) => {
        if (!activo(e) || e.ctrlKey || e.metaKey || e.altKey) return;
        const k = e.key.toLowerCase();
        if (MOVER.includes(k)) {
            e.preventDefault();
            teclas.add(k);
        } else if (MAPA_BOTON[k] && !e.repeat) {
            e.preventDefault();
            if (conectado) void enviar(MAPA_BOTON[k]);
        }
    });
    window.addEventListener('keyup', (e) => teclas.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => teclas.clear());

    // ---------- Botones ----------
    for (const b of raiz.querySelectorAll('[data-mando]')) {
        b.addEventListener('click', () => void enviar(b.dataset.mando));
    }

    return {
        habilitar(c) {
            conectado = c;
            for (const b of raiz.querySelectorAll('[data-mando]')) b.disabled = !c;
            zona.classList.toggle('apagado', !c);
            if (!c) {
                tactil = { avance: 0, giro: 0 };
                teclas.clear();
            }
        },
    };
}
