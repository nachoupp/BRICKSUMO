// Escenario 3D: los dos robots sobre un suelo de luz blanca, en una sala simétrica.
// Lo mueven los datos reales de cada hub: inclinación, ruedas, golpe del arma, tumbado, hackeo y
// a qué distancia ve al rival. La POSICIÓN no es real (el hub no la sabe): están en la salida.

import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const ROJO = '#e60000';
const HUESO = '#f1f1ec';
const RADIO = 5.4; // del tatami
const SALIDA = 2.75; // distancia de cada robot al centro

// Caras de la matriz de luces 5x5 del hub
const CARAS = {
    normal: '0101000000100010111000000',
    golpe: '1000101010000000111010001',
    hack: '1000101010001000101010001',
    caido: '0101000000001000101000100',
    apagada: '0000000000000000000000000',
};

function materiales(color) {
    const plastico = (c, o = {}) => new T.MeshPhysicalMaterial({ color: c, roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.25, ...o });
    return {
        color: plastico(color),
        negro: plastico('#1b1b1f', { roughness: 0.5 }),
        gris: plastico('#8b8d93'),
        hueso: plastico(HUESO),
        goma: new T.MeshStandardMaterial({ color: '#111113', roughness: 0.9 }),
        hueco: new T.MeshStandardMaterial({ color: '#0a0a0b', roughness: 1 }),
    };
}

const caja = (w, h, d, m, r = 0.05) => sombra(new T.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m));
const cilindro = (r, h, m, s = 24) => sombra(new T.Mesh(new T.CylinderGeometry(r, r, h, s), m));
function sombra(o) {
    o.castShadow = o.receiveShadow = true;
    return o;
}
function pon(padre, o, x, y, z) {
    o.position.set(x, y, z);
    padre.add(o);
    return o;
}
function tetones(padre, nx, nz, y, m, cx = 0, cz = 0, paso = 0.3) {
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) pon(padre, cilindro(0.095, 0.075, m, 16), cx + (i - (nx - 1) / 2) * paso, y + 0.035, cz + (j - (nz - 1) / 2) * paso);
}
function viga(n, m, hueco) {
    const g = new T.Group();
    g.add(caja(n * 0.3, 0.28, 0.26, m, 0.12));
    for (let i = 0; i < n; i++) {
        const a = cilindro(0.085, 0.275, hueco, 14);
        a.rotation.x = Math.PI / 2;
        a.castShadow = false;
        pon(g, a, (i - (n - 1) / 2) * 0.3, 0, 0);
    }
    return g;
}

/** Robot de sumo visto como el de clase. Mira hacia +x. tipo: 'martillo' o 'pala'. */
function crearRobot(color, tipo) {
    const M = materiales(color);
    const raiz = new T.Group();
    const cuerpo = new T.Group();
    raiz.add(cuerpo);
    pon(cuerpo, caja(2, 0.36, 1.24, M.negro), 0, 0.52, 0);
    pon(cuerpo, caja(1.86, 0.3, 1.3, M.color), 0, 0.83, 0);
    for (const z of [-0.8, 0.8]) pon(cuerpo, viga(7, M.gris, M.hueco), 0, 0.62, z);
    tetones(cuerpo, 1, 4, 0.98, M.color, 0.72, 0);

    const hub = pon(cuerpo, new T.Group(), -0.2, 1.28, 0);
    hub.add(caja(1.32, 0.6, 1.02, M.hueso, 0.09));
    pon(hub, caja(1.34, 0.18, 1.04, M.color, 0.08), 0, -0.16, 0);
    pon(hub, caja(0.92, 0.03, 0.82, M.negro, 0.01), 0.06, 0.3, 0);
    const luces = [];
    for (let f = 0; f < 5; f++) {
        for (let c = 0; c < 5; c++) {
            const m = new T.MeshStandardMaterial({ color: '#26262a', emissive: '#fff2d8', emissiveIntensity: 0, roughness: 0.6 });
            pon(hub, new T.Mesh(new RoundedBoxGeometry(0.11, 0.03, 0.11, 2, 0.02), m), 0.36 - f * 0.15, 0.325, (c - 2) * 0.15);
            luces.push(m);
        }
    }

    // Sensor de distancia: dos ojos
    pon(cuerpo, caja(0.34, 0.44, 1.02, M.negro, 0.08), 1.06, 0.86, 0);
    for (const z of [-0.26, 0.26]) {
        const aro = pon(cuerpo, cilindro(0.2, 0.16, M.hueso), 1.26, 0.88, z);
        aro.rotation.z = Math.PI / 2;
        const iris = pon(cuerpo, cilindro(0.13, 0.18, M.negro), 1.28, 0.88, z);
        iris.rotation.z = Math.PI / 2;
        pon(cuerpo, new T.Mesh(new T.SphereGeometry(0.045, 12, 8), new T.MeshBasicMaterial({ color: '#fff' })), 1.38, 0.93, z + 0.04);
    }

    const ruedas = [-1.06, 1.06].map((z) => {
        const g = pon(raiz, new T.Group(), -0.3, 0.56, z);
        g.add(sombra(new T.Mesh(new T.TorusGeometry(0.4, 0.17, 16, 36), M.goma)));
        const llanta = cilindro(0.33, 0.24, M.gris);
        llanta.rotation.x = Math.PI / 2;
        g.add(llanta);
        for (let i = 0; i < 6; i++) {
            const a = pon(g, cilindro(0.06, 0.26, M.hueco, 10), Math.cos((i * Math.PI) / 3) * 0.2, Math.sin((i * Math.PI) / 3) * 0.2, 0);
            a.rotation.x = Math.PI / 2;
        }
        return g;
    });
    pon(raiz, sombra(new T.Mesh(new T.SphereGeometry(0.2, 20, 14), M.gris)), 0.78, 0.2, 0);

    const arma = new T.Group();
    if (tipo === 'martillo') {
        for (const z of [-0.36, 0.36]) pon(cuerpo, viga(5, M.gris, M.hueco), -1.05, 1.5, z).rotation.z = Math.PI / 2;
        pon(cuerpo, arma, -1.05, 2, 0);
        const eje = cilindro(0.09, 1.1, M.color);
        eje.rotation.x = Math.PI / 2;
        arma.add(eje);
        pon(arma, viga(8, M.gris, M.hueco), 1.02, 0.02, 0);
        pon(arma, caja(0.62, 0.72, 0.92, M.color, 0.08), 2.24, -0.05, 0);
        tetones(arma, 2, 3, 0.31, M.color, 2.24, 0, 0.28);
        pon(arma, caja(0.66, 0.14, 0.96, M.negro, 0.04), 2.24, -0.42, 0);
    } else {
        for (const z of [-0.62, 0.62]) pon(cuerpo, viga(6, M.gris, M.hueco), 0.55, 1.6, z).rotation.z = Math.PI / 2;
        pon(cuerpo, arma, 0.6, 1.05, 0);
        for (const z of [-0.8, 0.8]) pon(arma, viga(5, M.gris, M.hueco), 0.75, -0.25, z);
        pon(arma, caja(0.2, 0.62, 2, M.color, 0.05), 1.55, -0.42, 0);
        const filo = pon(arma, caja(0.62, 0.1, 2, M.color, 0.03), 1.86, -0.72, 0);
        filo.rotation.z = -0.12;
    }

    // Ondas del sensor en el suelo: cuantas más, más cerca ve al rival
    const ondas = [0, 1, 2, 3, 4].map((i) => {
        const o = new T.Mesh(new T.RingGeometry(0.42 + i * 0.27, 0.5 + i * 0.27, 28, 1, -0.6, 1.2), new T.MeshBasicMaterial({ color: ROJO }));
        o.rotation.x = -Math.PI / 2;
        o.visible = false;
        return pon(raiz, o, 1.35, 0.02, 0);
    });

    const bases = Object.values(M).map((m) => [m, m.color.clone()]);
    const e = { raiz, cuerpo, ruedas, arma, tipo, cara: '', conectado: true, caido: false, hack: false, cab: 0, lad: 0, vel: 0, giro: 0, cabV: 0, ladV: 0, golpe: 0, vuelco: 0 };
    const reposo = tipo === 'martillo' ? 0.72 : 0.02;
    arma.rotation.z = reposo;

    function cara(n) {
        if (e.cara === n) return;
        e.cara = n;
        [...CARAS[n]].forEach((v, i) => {
            luces[i].emissiveIntensity = v === '1' ? 2.4 : 0;
            luces[i].emissive.set(n === 'hack' || n === 'caido' ? '#ff2a1a' : '#fff2d8');
        });
    }

    return {
        ...{ raiz },
        poner(datos) {
            Object.assign(e, datos);
            if ('conectado' in datos) for (const [m, c] of bases) m.color.copy(c).multiplyScalar(e.conectado ? 1 : 0.42);
        },
        verOndas(n) {
            ondas.forEach((o, i) => {
                o.visible = e.conectado && i < n;
            });
        },
        golpear() {
            e.golpe = 0.45;
        },
        paso(dt, t) {
            cara(!e.conectado ? 'apagada' : e.hack ? 'hack' : e.caido ? 'caido' : e.golpe > 0 ? 'golpe' : 'normal');
            const suave = Math.min(1, dt * 9);
            e.cabV += (e.cab - e.cabV) * suave;
            e.ladV += (e.lad - e.ladV) * suave;
            e.vuelco += ((e.caido ? 1 : 0) - e.vuelco) * Math.min(1, dt * 7);
            const rad = Math.PI / 180;
            // cab + = se inclina hacia delante; lad + = hacia la derecha
            cuerpo.rotation.set(e.ladV * rad * (1 - e.vuelco) + e.vuelco * 1.75, 0, -e.cabV * rad * (1 - e.vuelco));
            cuerpo.position.y = e.vuelco * 1.1;
            const tiembla = e.hack ? 0.05 : 0;
            cuerpo.position.x = Math.sin(t * 61) * tiembla;
            cuerpo.position.z = Math.cos(t * 47) * tiembla;
            if (e.conectado) {
                // vel en mm/s y giro en deg/s: ruedas de 56 mm de diámetro, separadas unos 112 mm
                const lado = e.giro * rad * 56;
                ruedas[0].rotation.z -= ((e.vel + lado) / 28) * dt;
                ruedas[1].rotation.z -= ((e.vel - lado) / 28) * dt;
            }
            if (e.golpe > 0) e.golpe -= dt;
            const fin = tipo === 'martillo' ? -0.26 : 0.75;
            const meta = e.golpe > 0.12 ? fin : reposo;
            arma.rotation.z += (meta - arma.rotation.z) * Math.min(1, dt * (e.golpe > 0.12 ? 26 : 6));
        },
    };
}

function losas() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = '#101012';
    x.fillRect(0, 0, 256, 256);
    x.fillStyle = '#fbfbf7';
    x.fillRect(5, 5, 246, 246);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(16, 26);
    t.anisotropy = 8;
    return t;
}

function sala(escena) {
    const mapa = losas();
    const suelo = new T.Mesh(
        new T.PlaneGeometry(24, 39),
        new T.MeshStandardMaterial({ map: mapa, emissiveMap: mapa, emissive: '#ffffff', emissiveIntensity: 0.22, roughness: 0.45 }),
    );
    suelo.rotation.x = -Math.PI / 2;
    suelo.position.z = -8;
    suelo.receiveShadow = true;
    escena.add(suelo);
    const negro = new T.MeshStandardMaterial({ color: '#19191c', roughness: 0.5 });
    const luz = new T.MeshBasicMaterial({ color: HUESO });
    // Costillas iguales a los dos lados: una sola fuga al fondo
    for (let i = 0; i < 9; i++) {
        const z = 3 - i * 3.6;
        for (const l of [-1, 1]) {
            pon(escena, new T.Mesh(new T.BoxGeometry(0.8, 9, 2), negro), l * 12, 4.3, z);
            pon(escena, new T.Mesh(new T.BoxGeometry(0.12, 6.4, 0.42), luz), l * 11.55, 4.1, z + 1.8);
        }
        pon(escena, new T.Mesh(new T.BoxGeometry(24, 0.5, 1), negro), 0, 8.8, z);
        pon(escena, new T.Mesh(new T.BoxGeometry(7, 0.1, 1.1), luz), 0, 9.1, z + 1.8);
    }
}

/** Crea el escenario. `null` si el navegador no puede dibujar en 3D. */
export function crearEscena() {
    let lienzo;
    let pintor;
    try {
        lienzo = document.createElement('canvas');
        pintor = new T.WebGLRenderer({ canvas: lienzo, antialias: true, powerPreference: 'low-power' });
    } catch {
        return null;
    }
    lienzo.setAttribute('role', 'img');
    lienzo.setAttribute('aria-label', 'Los dos robots en el tatami, en la salida');
    pintor.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    pintor.shadowMap.enabled = true;
    pintor.shadowMap.type = T.PCFSoftShadowMap;
    pintor.toneMapping = T.NeutralToneMapping;

    const escena = new T.Scene();
    escena.background = new T.Color('#050505');
    escena.fog = new T.Fog('#050505', 17, 40);
    escena.environment = new T.PMREMGenerator(pintor).fromScene(new RoomEnvironment(), 0.03).texture;
    escena.environmentIntensity = 0.42;
    const sol = new T.DirectionalLight('#ffffff', 2);
    sol.position.set(0, 14, 5);
    sol.castShadow = true;
    sol.shadow.mapSize.set(1024, 1024);
    Object.assign(sol.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
    sol.shadow.bias = -0.0004;
    sol.shadow.normalBias = 0.03;
    escena.add(sol);
    sala(escena);

    // Borde rojo del tatami: se vacía con el tiempo del combate
    const anillo = (color, y) => {
        const o = new T.Mesh(new T.RingGeometry(RADIO, RADIO + 0.34, 180, 1, Math.PI / 2, Math.PI * 2), new T.MeshBasicMaterial({ color }));
        o.rotation.x = -Math.PI / 2;
        o.position.y = y;
        escena.add(o);
        return o;
    };
    anillo('#1a1a1d', 0.008);
    const borde = anillo(ROJO, 0.014);

    const robots = { azul: crearRobot('#1f6fd0', 'pala'), amarillo: crearRobot('#eda900', 'martillo') };
    robots.azul.raiz.position.x = -SALIDA;
    robots.amarillo.raiz.position.x = SALIDA;
    robots.amarillo.raiz.rotation.y = Math.PI;
    for (const r of Object.values(robots)) escena.add(r.raiz);

    const camara = new T.PerspectiveCamera(32, 1, 0.1, 80);
    let caja3d = null;
    let ancho = 0;
    let alto = 0;
    let final = false;
    let golpeCamara = 0;

    function medir() {
        const w = caja3d?.clientWidth ?? 0;
        const h = caja3d?.clientHeight ?? 0;
        if (w === ancho && h === alto) return;
        ancho = w;
        alto = h;
        if (!w || !h) return;
        pintor.setSize(w, h, false);
        camara.aspect = w / h;
        camara.updateProjectionMatrix();
    }
    const vigia = new ResizeObserver(medir);

    let antes = 0;
    const quieto = window.matchMedia('(prefers-reduced-motion: reduce)');
    pintor.setAnimationLoop((ms) => {
        if (!ancho || !alto || lienzo.hidden || document.hidden) return;
        const dt = Math.min(0.05, (ms - antes) / 1000);
        antes = ms;
        const t = ms / 1000;
        for (const r of Object.values(robots)) r.paso(dt, t);
        borde.material.color.set(final && Math.sin(t * 12) > 0 ? '#ffffff' : ROJO);
        golpeCamara = quieto.matches ? 0 : Math.max(0, golpeCamara - dt);
        // Siempre en el eje: la cámara solo se aleja cuando el hueco es estrecho
        const lejos = Math.max(1, 1.62 / camara.aspect);
        camara.position.set((Math.random() - 0.5) * golpeCamara * 0.4, 4.7 * lejos + (Math.random() - 0.5) * golpeCamara * 0.4, 13.4 * lejos);
        camara.lookAt(0, 2.25, 0);
        pintor.render(escena, camara);
    });

    return {
        /** Lleva el escenario a otro hueco de la página (Taller o Dojo). */
        mover(contenedor) {
            if (caja3d) vigia.unobserve(caja3d);
            caja3d = contenedor;
            contenedor.prepend(lienzo);
            vigia.observe(contenedor);
            medir();
        },
        /** Oculto no se dibuja: tampoco gasta gráficos. */
        ver(visible) {
            lienzo.hidden = !visible;
        },
        robot: (id, datos) => robots[id].poner(datos),
        ondas: (id, n) => robots[id].verOndas(n),
        golpe(id) {
            robots[id].golpear();
            golpeCamara = 0.25;
        },
        tiempo(parte, apurando) {
            borde.geometry.setDrawRange(0, Math.round(180 * parte) * 6);
            final = apurando;
        },
    };
}
