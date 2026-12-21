// Marcado que se repite para los dos robots. Se escribe una sola vez aquí y se coloca en
// los huecos [data-hueco] de index.html antes de que arranque la app.

const NOMBRE = { azul: 'Azul', amarillo: 'Amarillo' };
const TECLAS = {
    azul: 'Teclado: <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> mueven<span class="solo-sumo">, <kbd>Espacio</kbd> golpea, <kbd>G</kbd> marcha, <kbd>E</kbd> especial, <kbd>M</kbd> modo</span>.',
    amarillo: 'Teclado: <kbd>←</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>→</kbd> mueven<span class="solo-sumo">, <kbd>Intro</kbd> golpea</span>.',
};
const ATAJO = { azul: 'A', amarillo: 'L' };

/** Cabecera de color: quién es, qué hub lleva y el botón de conectar. Se ve en las dos pantallas. */
const placa = (id) => `
<section class="placa ${id}" data-robot="${id}" aria-label="Robot ${id}">
    <div class="placa-quien">
        <h2 class="nombre">${NOMBRE[id]}</h2>
        <p class="placa-estado">
            <span class="conexion" data-campo="conexion">Sin conectar</span>
            <span class="placa-lleva" data-campo="lleva"></span>
        </p>
        <p class="placa-aviso" data-campo="aviso" role="alert"></p>
    </div>
    <dl class="placa-modo">
        <div><dt>Modo</dt><dd data-campo="modo">—</dd></div>
        <div><dt>Marcha</dt><dd data-campo="marcha">—</dd></div>
    </dl>
    <div class="placa-botones">
        <button type="button" class="btn-reconectar sobre-color" hidden>Reconectar</button>
        <button type="button" class="btn-conectar">Conectar</button>
    </div>
</section>`;

const pestana = (id, clave, texto, extra = '') =>
    `<button type="button" role="tab" id="tab-${id}-${clave}" aria-controls="pan-${id}-${clave}" aria-selected="false" tabindex="-1" data-tab="${clave}" ${extra}>${texto}</button>`;
const panel = (id, clave, cuerpo) =>
    `<div role="tabpanel" class="t-panel" id="pan-${id}-${clave}" aria-labelledby="tab-${id}-${clave}" data-panel="${clave}" hidden>${cuerpo}</div>`;

const mando = (id) => `
<div class="fila modos solo-sumo" role="group" aria-label="Modo de combate">
    <button type="button" class="secundario" data-mando="MODO 1" data-modo="manual" disabled>Manual</button>
    <button type="button" class="secundario" data-mando="MODO 2" data-modo="evasion" disabled>Evasión</button>
    <button type="button" class="secundario" data-mando="MODO 3" data-modo="radar" disabled>Radar</button>
    <button type="button" class="secundario" data-mando="MODO 4" data-modo="hacker" disabled>Hacker</button>
</div>
<div class="mando">
    <div data-m="zona" class="joystick apagado" role="application" aria-label="Joystick del robot ${id}">
        <div data-m="palanca" class="palanca"></div>
    </div>
    <div class="mando-lado">
        <dl class="lecturas">
            <div><dt>Avance</dt><dd data-m="avance">0 %</dd></div>
            <div><dt>Giro</dt><dd data-m="giro">0 %</dd></div>
        </dl>
        <button type="button" class="golpe redondo solo-sumo" data-mando="B1" disabled>Golpe</button>
        <div class="fila trio solo-sumo">
            <button type="button" class="secundario" data-mando="B4" disabled>Marcha</button>
            <button type="button" class="secundario" data-mando="B3" disabled>Especial</button>
            <button type="button" class="secundario" data-mando="B2" disabled>Modo</button>
        </div>
        <button type="button" class="golpe redondo solo-eq" data-mando="B2" disabled>Arriba o abajo</button>
        <button type="button" class="secundario solo-eq" data-mando="B3" disabled>Turbo</button>
    </div>
</div>
<p class="nota">${TECLAS[id]} La primera vez, con el robot en el aire.</p>
<div class="subgrupo solo-sumo">
    <h4>Probar un hackeo en este robot</h4>
    <div class="fila">
        <button type="button" class="secundario" data-orden="HACK 1" disabled>Niebla</button>
        <button type="button" class="secundario" data-orden="HACK 2" disabled>Barro</button>
        <button type="button" class="secundario" data-orden="HACK 3" disabled>Mando loco</button>
        <button type="button" class="secundario" data-orden="HACK 4" disabled>Arma dormida</button>
        <button type="button" class="secundario" data-orden="HACK 5" disabled>Congelado</button>
    </div>
</div>`;

const ajustes = (id) => `
<div class="aj-barra">
    <p data-aj="guardado" class="aj-guardado"></p>
    <button type="button" data-aj="guardar" class="principal" disabled title="Graba los valores en el robot: los usará aunque lo apagues">Guardar en el robot</button>
    <div class="fila">
        <button type="button" data-aj="cargar" class="secundario" disabled title="Vuelve a lo último guardado">Deshacer cambios</button>
        <button type="button" data-aj="leer" class="secundario" disabled title="Vuelve a pedir al robot sus ajustes">Leer del robot</button>
        <button type="button" data-aj="reset" class="secundario" disabled title="Vuelve a los valores escritos en el programa">Valores de fábrica</button>
    </div>
    <p data-aj="estado" class="nota" aria-live="polite"></p>
</div>
<fieldset data-aj="lista" class="aj-lista" disabled>
    <p class="vacio">Los ajustes salen aquí solos cuando el robot ${id} está conectado y con un programa en marcha. Cada cambio se nota al momento.</p>
</fieldset>`;

const baile = (n, titulo, cuando) => `
<div class="baile">
    <div><h4>${titulo}</h4><p class="nota">${cuando}</p></div>
    <p class="baile-cual" data-campo="baile-${n}">Conecta el robot para verlo</p>
    <div class="fila">
        <button type="button" data-orden="GRABAR ${n}" disabled><i class="punto-rojo" aria-hidden="true"></i>Grabar</button>
        <button type="button" class="secundario" data-orden="BAILE ${n}" disabled>Ver el baile</button>
        <button type="button" class="secundario" data-orden="BORRAR ${n}" disabled>Volver al de serie</button>
    </div>
</div>`;
const bailes = () => `
${baile(1, 'Entrada', 'Sale en el Dojo antes de la cuenta atrás.')}
${baile(2, 'Victoria', 'Lo baila quien gana el combate.')}
<div class="fila">
    <button type="button" class="secundario" data-orden="FIN" disabled>Terminar grabación</button>
    <button type="button" class="secundario" data-orden="BAILE 0" disabled>Parar el baile</button>
</div>
<p class="nota">Al pulsar Grabar, el hub cuenta 3, 2, 1 y pita: mueve con la mano las ruedas y el arma. Dura 4 o 5 segundos. También se termina con el botón Bluetooth del hub.</p>`;

const equilibrio = () => `
<div class="balanza" data-campo="balanza">
    <div class="balanza-via"><i class="balanza-aguja"></i></div>
    <div class="balanza-pie"><span>en la bola</span><b data-campo="medida">—</b><span>hacia delante</span></div>
</div>
<ol class="pasos">
    <li><p>Apoya el robot en la bola de atrás y no lo muevas.</p>
        <button type="button" data-orden="PASO1" disabled>Está en la bola</button></li>
    <li><p>Sujétalo de pie, justo donde casi se aguanta solo. El robot apunta ese ángulo y lo guarda.</p>
        <button type="button" data-orden="PASO2" disabled>Está en equilibrio</button></li>
    <li><p>Comprueba con la balanza de arriba: en la bola va a la izquierda, cayendo hacia delante va a la derecha.</p>
        <button type="button" class="secundario" data-orden="MEDIR" disabled>Medir 10 segundos</button></li>
    <li><p>Prueba, con la mano cerca para cogerlo.</p>
        <div class="fila"><button type="button" class="principal" data-orden="LEVANTAR" disabled>Levantarse</button>
        <button type="button" class="secundario" data-orden="SENTAR" disabled>Sentarse</button></div></li>
</ol>
<details class="subgrupo">
    <summary>Grabar datos para afinarlo</summary>
    <p class="nota">Empieza a grabar antes de levantarlo, prueba 10 o 20 segundos y copia los datos.</p>
    <div class="fila">
        <button type="button" class="secundario" data-orden="TEL RAPIDA ON" disabled>Empezar a grabar</button>
        <button type="button" class="secundario" data-orden="TEL RAPIDA OFF" disabled>Parar</button>
        <button type="button" class="secundario" data-copiar-datos>Copiar datos</button>
        <span class="nota" data-campo="datosp">0 líneas</span>
    </div>
</details>`;

const consola = (id) => `
<pre class="salida" data-consola tabindex="0" aria-label="Mensajes del robot ${id}"></pre>
<form class="fila" data-form>
    <input type="text" data-texto aria-label="Orden para el robot ${id}" placeholder="Escribe una orden, por ejemplo GET" autocomplete="off" disabled />
    <button type="submit" disabled>Enviar</button>
    <button type="button" class="secundario" data-limpiar>Limpiar</button>
</form>`;

/** Columna del Taller: enviar el programa y, debajo, una pestaña por tarea. */
const columna = (id) => `
<section class="col-robot ${id}" data-col="${id}" aria-label="Taller del robot ${id}">
    <div class="enviar-robot" data-robot="${id}">
        <button type="button" class="enviar-script principal" disabled>
            <span class="envio-texto">Enviar a ${NOMBRE[id]}</span><i class="envio-barra" aria-hidden="true"></i>
        </button>
        <button type="button" data-accion="arrancar" class="secundario" disabled>Arrancar</button>
        <button type="button" data-accion="parar" class="secundario" disabled>Parar</button>
        <label class="campo-tipo" hidden>Arma del robot
            <select class="tipo-robot">
                <option value="">La que diga el programa</option>
                <option value="1">Martillo</option>
                <option value="2">Elevador y pala</option>
            </select>
        </label>
        <span class="progreso solo-lectores" aria-live="polite"></span>
    </div>
    <div class="tabs" role="tablist" aria-label="Herramientas del robot ${id}">
        ${pestana(id, 'mando', 'Mando')}${pestana(id, 'equilibrio', 'Equilibrio', 'hidden')}${pestana(id, 'ajustes', 'Ajustes')}${pestana(id, 'bailes', 'Bailes')}${pestana(id, 'consola', 'Consola')}
    </div>
    ${panel(id, 'mando', mando(id))}
    ${panel(id, 'equilibrio', equilibrio())}
    ${panel(id, 'ajustes', ajustes(id))}
    ${panel(id, 'bailes', bailes())}
    ${panel(id, 'consola', consola(id))}
    <p class="ultima" aria-live="polite"><span>Último mensaje</span><output data-campo="ultima">Ninguno todavía</output></p>
</section>`;

const segmentos = '<i></i>'.repeat(10);
const nivel = `
<div class="nivel" data-campo="nivel">
    <svg viewBox="-60 -60 120 120" aria-hidden="true">
        <circle class="anillo" r="14" /><circle class="anillo" r="28" /><circle class="anillo limite" r="42" />
        <path class="cruz" d="M-50 0H50M0-50V50" />
        <g class="bot">
            <rect x="-13" y="-17" width="26" height="34" rx="4" />
            <rect class="rueda" x="-17" y="-12" width="4" height="12" rx="1" /><rect class="rueda" x="13" y="-12" width="4" height="12" rx="1" />
            <path class="morro" d="M -9 -17 L 0 -26 L 9 -17 Z" />
        </g>
        <path class="flecha" data-dir="adelante" d="M-5-49 0-56 5-49Z" /><path class="flecha" data-dir="atras" d="M-5 49 0 56 5 49Z" />
        <path class="flecha" data-dir="izquierda" d="M-49-5-56 0-49 5Z" /><path class="flecha" data-dir="derecha" d="M49-5 56 0 49 5Z" />
        <circle class="bola" r="7" />
    </svg>
</div>`;

/** Lado del Dojo: marcador, instrumentos en directo y botón de punto. */
const lado = (id) => `
<section class="panel ${id}" data-robot="${id}" aria-label="Robot ${id} en el combate">
    <div class="marcador">
        <b class="cifra" data-campo="puntos">0</b>
        <span class="orbes" aria-hidden="true"></span>
    </div>
    <div class="cabina">
        <div class="aura">
            <div class="aura-cab"><span>Aura <b data-campo="aura">0</b></span><span class="combo">Combo <b data-campo="combo">x1</b></span></div>
            <div class="aura-col" data-campo="aura-barra">${segmentos}</div>
            <p class="listo" data-campo="listo" hidden>¡Hackeo listo! Usa el Especial</p>
            <p class="falta"><span data-campo="falta"></span> <span data-campo="combo-hack"></span></p>
        </div>
        <div class="vivo">
            ${nivel}
            <div class="v-datos">
                <div class="v-fila"><span>Rival a</span><b data-campo="dist">—</b><div class="vu" data-campo="vu">${segmentos}</div></div>
                <div class="v-fila"><span>Posición</span><b data-campo="caido">—</b></div>
                <div class="v-fila"><span>Velocidad</span><b data-campo="vel">—</b></div>
                <div class="v-leds"><span><i class="led led-arma" data-campo="led-arma"></i>Arma</span><span><i class="led led-mando" data-campo="led-mando"></i>Mando</span></div>
            </div>
        </div>
        <div class="hack-anim" data-campo="hack-anim"><span data-campo="hack">Sin hackeo</span></div>
    </div>
    <button type="button" class="btn-arrancar sobre-color" hidden>Arrancar programa</button>
    <div class="arb-robot">
        <button type="button" id="punto-${id}" class="punto"><span>Punto ${id}</span><kbd>${ATAJO[id]}</kbd></button>
        <button type="button" id="sacado-${id}" class="sacado" hidden>Fuera del dojo</button>
    </div>
</section>`;

const PIEZAS = { placa, columna, lado };
for (const hueco of document.querySelectorAll('[data-hueco]')) {
    hueco.outerHTML = PIEZAS[hueco.dataset.hueco](hueco.dataset.robot);
}
