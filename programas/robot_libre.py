# ==============================================================================
# 🤖 ROBOT LIBRE · programa genérico para robots inventados (BRICKSUMO)
# ==============================================================================
# Este programa no sabe de antemano cómo es el robot: lo lee de CONFIG, que
# rellena el asistente «Nuevo robot» de la app BRICKSUMO (Taller).
#
# Habla el mismo idioma que sumo_master_v2.py, así que en la app:
#   · sus ajustes salen como faders en el Taller (DESC / SET / SAVE / LOAD / RESET)
#   · se conduce con el joystick de la app (J avance giro, B1-B4)
#   · el Dojo enseña su telemetría (TEL ON)
#
# Montaje: hub con los botones arriba y el USB al frente. Al arrancar, cada
# motor de arma tiene que estar en su postura de reposo: esa posición es el cero.
#
# Para cambiar lo que hace el robot, abre este archivo en el asistente de la
# app (Taller › Programas › Editar con el asistente). Tocar CONFIG a mano
# también vale, pero entonces el asistente no se entera de los cambios.
# ==============================================================================

# >>> CONFIG (lo escribe el asistente)
CONFIG = {
    "nombre": "ROBOT LIBRE",
    "ruedas": {"izq": "F", "der": "E", "izq_inv": False, "der_inv": False, "diametro": 56, "eje": 112},
    "motores": [
        {"puerto": "D", "nombre": "martillo", "accion": "golpe", "sentido": 1, "velocidad": 800,
         "pos1": 0, "pos2": 90, "espera": 150, "parada": "hold", "fuerza": 80},
    ],
    "sensores": {"distancia": "A", "color": None, "fuerza": None},
    "mando": {
        "usar": True,
        "LEFT_PLUS": "adelante", "LEFT_MINUS": "atras", "RIGHT_PLUS": "derecha", "RIGHT_MINUS": "izquierda",
        "LEFT": "m:D", "RIGHT": "marcha", "CENTER": "modo",
    },
    "app": {"B1": "m:D", "B3": "pitar"},
    "reglas": [
        {"si": "cerca", "valor": 150, "hacer": "m:D", "cuando": "auto"},
    ],
    "auto": {"buscar": True, "giro": 120},
    "inicio": {"cuenta": 0},
}
# <<< CONFIG

PROGRAMA = "libre"                   # lo que responde VER (la app lo enseña como «Lleva:»)

from pybricks.hubs import PrimeHub          # PrimeHub sirve también para Robot Inventor
from pybricks.pupdevices import Motor, ColorSensor, UltrasonicSensor, ForceSensor, Remote
from pybricks.parameters import Port, Direction, Color, Button, Stop, Axis
from pybricks.robotics import DriveBase
from pybricks.tools import wait, StopWatch
from usys import stdin
from uselect import poll
import ustruct

hub = PrimeHub()
PUERTOS = {"A": Port.A, "B": Port.B, "C": Port.C, "D": Port.D, "E": Port.E, "F": Port.F}
PARADAS = {"suelto": Stop.COAST, "freno": Stop.BRAKE, "hold": Stop.HOLD}
COLORES_MODO = [Color.GREEN, Color.ORANGE]
NOMBRES_MODO = ["manual", "auto"]

# ==============================================================================
# 🎚️ AJUSTES (salen como faders en el Taller)
# ==============================================================================
# nombre: [valor, mínimo, máximo, unidad, explicación, se aplica al reiniciar]
AJUSTES = {}
NOMBRES = []

def ajuste(nombre, valor, mn, mx, unidad, texto, reinicio=False):
    valor = max(mn, min(mx, int(valor)))
    AJUSTES[nombre] = [valor, mn, mx, unidad, texto, reinicio]
    NOMBRES.append(nombre)

RUEDAS = CONFIG.get("ruedas")
if RUEDAS:
    ajuste("MARCHA_1", 150, 50, 1000, "mm/s", "marcha 1: precisión")
    ajuste("MARCHA_2", 300, 50, 1000, "mm/s", "marcha 2: normal")
    ajuste("MARCHA_3", 700, 50, 1000, "mm/s", "marcha 3: ¡a tope!")
    ajuste("ACELERACION", 500, 100, 2000, "mm/s²", "aceleración de las ruedas")

for m in CONFIG["motores"]:
    p = m["puerto"]
    ajuste(p + "_VELOCIDAD", m.get("velocidad", 500), 50, 1000, "deg/s", m["nombre"] + ": velocidad")
    acc = m["accion"]
    if acc == "golpe":
        tope = abs(m.get("pos2", 90))
        # el recorrido se puede acortar, pero nunca pasar del final enseñado
        ajuste(p + "_RECORRIDO", tope, 10 if tope >= 10 else tope, max(tope, 10), "deg",
               m["nombre"] + ": recorrido (máximo, el enseñado)")
        ajuste(p + "_ESPERA", m.get("espera", 150), 0, 2000, "ms", m["nombre"] + ": espera antes de volver")
    if acc in ("golpe", "alternar", "vaiven"):
        # los finales de movimiento quedan fijos: protegen engranajes y piezas
        ajuste(p + "_POS1", m.get("pos1", 0), m.get("pos1", 0), m.get("pos1", 0), "deg",
               m["nombre"] + ": posición 1 (FIJO: final de movimiento)")
        ajuste(p + "_POS2", m.get("pos2", 90), m.get("pos2", 90), m.get("pos2", 90), "deg",
               m["nombre"] + ": posición 2 (FIJO: final de movimiento)")
    ajuste(p + "_FUERZA", m.get("fuerza", 80), 10, 100, "%", m["nombre"] + ": fuerza máxima", True)

for i, r in enumerate(CONFIG.get("reglas", [])):
    if r["si"] == "cerca":
        ajuste("R{}_DISTANCIA".format(i + 1), r.get("valor", 150), 30, 1000, "mm",
               "regla {}: a qué distancia reacciona".format(i + 1))
    elif r["si"] == "borde":
        ajuste("R{}_LUZ".format(i + 1), r.get("valor", 40), 5, 95, "%",
               "regla {}: luz a partir de la que hay borde".format(i + 1))

if CONFIG.get("auto", {}).get("buscar"):
    ajuste("AUTO_GIRO", CONFIG["auto"].get("giro", 120), 30, 400, "deg/s", "modo auto: giro al buscar")
ajuste("VOLUMEN", 6, 0, 10, "", "volumen del hub (0 = mudo)")
ajuste("UMBRAL_IMPACTO", 12000, 2000, 30000, "mm/s²", "choque que cuenta como golpe recibido")

ORIGINALES = {n: AJUSTES[n][0] for n in NOMBRES}

def aj(nombre):
    return AJUSTES[nombre][0]

# ==============================================================================
# 💾 MEMORIA FLASH (los ajustes sobreviven al apagado)
# ==============================================================================
FIRMA = 8200                                 # distinta de sumo_master (8100): no mezcla lo guardado

def huella(k):
    """Resumen del nombre del robot y de sus k primeros ajustes."""
    h = sum(ord(c) for c in CONFIG["nombre"])
    for i, n in enumerate(NOMBRES[:k]):
        h += (ORIGINALES[n] + sum(ord(c) for c in n)) * (i + 1)
    return h % 30000

def cargar():
    firma, hue = ustruct.unpack("<hh", hub.system.storage(0, read=4))
    k = firma - FIRMA
    if k < 1 or k > len(NOMBRES) or hue != huella(k):
        return False
    datos = ustruct.unpack("<" + "h" * k, hub.system.storage(4, read=2 * k))
    for n, v in zip(NOMBRES, datos):
        if AJUSTES[n][1] <= v <= AJUSTES[n][2]:
            AJUSTES[n][0] = v
    return True

def guardar():
    k = len(NOMBRES)
    hub.system.storage(0, write=ustruct.pack("<" + "h" * (k + 2), FIRMA + k, huella(k), *[aj(n) for n in NOMBRES]))

print("OK usando los ajustes guardados en el hub" if cargar() else "OK usando los ajustes del programa")

# ==============================================================================
# 🛠️ HARDWARE (si falta algo, el hub enseña la letra del puerto)
# ==============================================================================
def obligatorio(letra, crear):
    try:
        return crear()
    except OSError:
        hub.light.on(Color.RED)
        hub.display.char(letra)
        hub.speaker.beep(200, 500)
        print("ERR falta el dispositivo del puerto", letra)
        while True:
            wait(1000)                       # parar con el botón central del hub

db = None
if RUEDAS:
    mot_izq = obligatorio(RUEDAS["izq"], lambda: Motor(PUERTOS[RUEDAS["izq"]],
        Direction.CLOCKWISE if RUEDAS.get("izq_inv") else Direction.COUNTERCLOCKWISE))
    mot_der = obligatorio(RUEDAS["der"], lambda: Motor(PUERTOS[RUEDAS["der"]],
        Direction.COUNTERCLOCKWISE if RUEDAS.get("der_inv") else Direction.CLOCKWISE))
    db = DriveBase(mot_izq, mot_der, RUEDAS.get("diametro", 56), RUEDAS.get("eje", 112))

SENSORES = CONFIG.get("sensores", {})
ojos = suelo = boton = None
if SENSORES.get("distancia"):
    ojos = obligatorio(SENSORES["distancia"], lambda: UltrasonicSensor(PUERTOS[SENSORES["distancia"]]))
    ojos.lights.on(50)
if SENSORES.get("color"):
    suelo = obligatorio(SENSORES["color"], lambda: ColorSensor(PUERTOS[SENSORES["color"]]))
if SENSORES.get("fuerza"):
    boton = obligatorio(SENSORES["fuerza"], lambda: ForceSensor(PUERTOS[SENSORES["fuerza"]]))

# ==============================================================================
# 🦾 ACCIONES DE LOS MOTORES (ninguna bloquea la conducción)
# ==============================================================================
golpes = 0                                   # pulsaciones del jugador (LED ARMA de la app)
crono_arma = StopWatch()                     # el detector de choques ignora los golpes propios

class Accion:
    def __init__(self, cfg):
        self.cfg = cfg
        self.p = cfg["puerto"]
        self.tipo = cfg["accion"]
        self.sentido = -1 if cfg.get("sentido", 1) < 0 else 1
        self.motor = obligatorio(self.p, lambda: Motor(PUERTOS[self.p]))
        self.motor.reset_angle(0)            # la postura de reposo al arrancar es el cero
        self.parada = PARADAS.get(cfg.get("parada", "hold"), Stop.HOLD)
        self.fase = None                     # None = quieto
        self.reloj = StopWatch()
        self.en_pos2 = False
        self.dir_atasco = 1
        self.limitar()

    def v(self):
        return aj(self.p + "_VELOCIDAD")

    def limitar(self):
        """Fuerza máxima: si algo se atasca, el motor cede en vez de forzar los engranajes."""
        try:
            vel, acel, par = self.motor.control.limits()
            self.par_max = getattr(self, "par_max", par)
            self.motor.control.limits(vel, acel, self.par_max * aj(self.p + "_FUERZA") // 100)
        except Exception:
            pass                             # firmware sin límite de par: sigue sin él

    def ir(self, angulo, parada=None):
        self.motor.run_target(self.v(), angulo, then=parada or self.parada, wait=False)

    def pulsar(self):
        """Pulsación corta (botón, app o regla)."""
        global golpes
        golpes = (golpes + 1) % 1000
        crono_arma.reset()
        t = self.tipo
        if t == "golpe":
            if self.fase is None:
                self.ir(self.sentido * aj(self.p + "_RECORRIDO"), Stop.HOLD)
                self.fase = "ida"
        elif t == "alternar":
            self.en_pos2 = not self.en_pos2
            self.ir(aj(self.p + "_POS2") if self.en_pos2 else aj(self.p + "_POS1"))
        elif t == "vaiven":
            if self.fase is None:
                self.fase = "vaiven"
                self.en_pos2 = True
                self.ir(aj(self.p + "_POS2"))
            else:
                self.fase = None
                self.en_pos2 = False
                self.ir(aj(self.p + "_POS1"))
        elif t == "atasco":
            self.motor.run(self.dir_atasco * self.sentido * self.v())
            self.fase = "apretando"
            self.reloj.reset()
            self.dir_atasco = -self.dir_atasco   # la próxima vez, al revés (abrir / cerrar)
        elif t == "mientras":
            self.motor.run(self.sentido * self.v())
            self.fase = "pulso"
            self.reloj.reset()

    def mantener(self, pulsado):
        """Para la acción «mientras pulso»: gira solo mientras el botón está apretado."""
        if self.tipo != "mientras":
            return
        if pulsado:
            if self.fase != "mantenido":         # solo al empezar a pulsar, no en cada vuelta
                self.motor.run(self.sentido * self.v())
                self.fase = "mantenido"
        elif self.fase == "mantenido":
            self.parar()

    def parar(self):
        self.fase = None
        if self.parada == Stop.COAST:
            self.motor.stop()
        elif self.parada == Stop.BRAKE:
            self.motor.brake()
        else:
            self.motor.hold()

    def vigilar(self):
        """Avanza la acción un paso: se llama en cada vuelta del bucle."""
        f = self.fase
        if f == "ida" and self.motor.done():
            self.fase = "espera"
            self.reloj.reset()
        elif f == "espera" and self.reloj.time() >= aj(self.p + "_ESPERA"):
            self.ir(aj(self.p + "_POS1"))
            self.fase = "vuelta"
        elif f == "vuelta" and self.motor.done():
            self.fase = None
        elif f == "vaiven" and self.motor.done():
            self.en_pos2 = not self.en_pos2
            self.ir(aj(self.p + "_POS2") if self.en_pos2 else aj(self.p + "_POS1"))
        elif f == "apretando" and self.reloj.time() > 200 and (self.motor.stalled() or self.reloj.time() > 4000):
            self.parar()                     # ya aprieta (o lleva 4 s): se queda quieto sujetando
        elif f == "pulso" and self.reloj.time() > 400:
            self.parar()

ACCIONES = {}
for m in CONFIG["motores"]:
    ACCIONES[m["puerto"]] = Accion(m)
ARMA = ACCIONES[CONFIG["motores"][0]["puerto"]] if CONFIG["motores"] else None

def aplicar():
    hub.speaker.volume(aj("VOLUMEN") * 10)
    if db:
        db.settings(aj("MARCHA_2"), aj("ACELERACION"), aj("MARCHA_2"), aj("ACELERACION"))

aplicar()
print("OK hardware listo:", CONFIG["nombre"])

# ==============================================================================
# 🖥️ CONSOLA (app BRICKSUMO o Pybricks Code)
# ==============================================================================
teclado = poll()
teclado.register(stdin)
linea = ""
telemetria = False
modo_actual = 1
marcha_actual = 2
HOMBRE_MUERTO = 500                          # ms sin órdenes J -> el robot se para
app_avance = app_giro = 0
app_activa = False
crono_app, reloj_app = StopWatch(), StopWatch()

def hacer(accion):
    """Ejecuta una acción con nombre (mando, app o regla). Devuelve un texto para la consola."""
    global modo_actual, marcha_actual
    if not accion or accion == "nada":
        return "nada"
    if accion.startswith("m:"):
        a = ACCIONES.get(accion[2:])
        if a:
            a.pulsar()
            return a.cfg["nombre"]
        return "sin motor " + accion[2:]
    if accion == "modo":
        set_modo(modo_actual % 2 + 1)
        return "modo " + NOMBRES_MODO[modo_actual - 1]
    if accion == "marcha":
        marcha_actual = marcha_actual % 3 + 1
        hub.speaker.beep(500 + marcha_actual * 200, 100)
        return "marcha {}".format(marcha_actual)
    if accion == "pitar":
        hub.speaker.beep(1500, 150)
        return "pitido"
    if accion == "retroceder" and db:
        db.straight(-150)                    # maniobra corta: bloquea a propósito
        return "retrocede"
    if accion == "girar" and db:
        db.turn(150)
        return "gira"
    if accion == "parar":
        if db:
            db.stop()
        for a in ACCIONES.values():
            a.parar()
        return "parado"
    return "acción desconocida " + accion

def describir(n):
    v, mn, mx, unidad, texto, reinicio = AJUSTES[n]
    return "A {}={} min={} max={} unidad={} reinicio={} | {}".format(n, v, mn, mx, unidad or "-", int(reinicio), texto)

def ejecutar(orden):
    global telemetria, app_avance, app_giro, app_activa
    partes = orden.upper().split()
    if not partes:
        return
    cmd = partes[0]
    if cmd == "J" or cmd in ("B1", "B2", "B3", "B4"):
        app_activa = True
        crono_app.reset()
    if cmd in ("AYUDA", "?"):
        print("OK órdenes: GET | SET NOMBRE VALOR | SAVE | LOAD | RESET | DESC | TEL ON/OFF | VER | MODO 1-2 | MOTOR letra | GRABAR 1-2 | BAILE 0-2 | BAILES | BORRAR 1-2")
    elif cmd == "GET":
        print("OK " + " ".join("{}={}".format(n, aj(n)) for n in NOMBRES))
    elif cmd == "DESC":
        for n in NOMBRES:
            print(describir(n))
        print("OK fin")
    elif cmd == "SET" and len(partes) == 3:
        n = partes[1]
        if n not in AJUSTES:
            print("ERR no existe", n); return
        try:
            valor = int(partes[2])
        except ValueError:
            print("ERR el valor debe ser un número entero"); return
        if valor < AJUSTES[n][1] or valor > AJUSTES[n][2]:
            print("ERR", n, "va de", AJUSTES[n][1], "a", AJUSTES[n][2]); return
        AJUSTES[n][0] = valor
        aplicar()
        if n.endswith("_FUERZA") and n[0] in ACCIONES:
            ACCIONES[n[0]].limitar()
        aviso = " (se aplica al reiniciar: SAVE y vuelve a ejecutar)" if AJUSTES[n][5] else " (sin guardar: escribe SAVE)"
        print("OK {}={}{}".format(n, valor, aviso))
    elif cmd == "SAVE":
        guardar(); hub.speaker.beep(2000, 100)
        print("OK guardado en el hub")
    elif cmd == "LOAD":
        print("OK cargado" if cargar() else "ERR no hay nada guardado")
        aplicar()
    elif cmd == "RESET":
        for n in NOMBRES:
            AJUSTES[n][0] = ORIGINALES[n]
        aplicar()
        print("OK valores del programa (escribe SAVE para guardarlos)")
    elif cmd == "VER":
        print("OK ver {} tipo=0 nombre={}".format(PROGRAMA, CONFIG["nombre"].replace(" ", "_")))
    elif cmd == "TEL" and len(partes) == 2:
        telemetria = partes[1] == "ON"
        print("OK telemetría", "activada" if telemetria else "desactivada")
    elif cmd == "J" and len(partes) == 3:
        try:
            app_avance = max(-100, min(100, int(partes[1])))
            app_giro = max(-100, min(100, int(partes[2])))
            reloj_app.reset()
        except ValueError:
            print("ERR J necesita dos números enteros")
    elif cmd in ("B1", "B2", "B3", "B4"):
        por_defecto = {"B1": "", "B2": "modo", "B3": "", "B4": "marcha"}
        accion = CONFIG.get("app", {}).get(cmd) or por_defecto[cmd]
        print("OK", cmd, hacer(accion))
    elif cmd == "GOLPE":
        print("OK", hacer("m:" + ARMA.p) if ARMA else "sin motores")
    elif cmd == "MOTOR" and len(partes) == 2:
        print("OK", hacer("m:" + partes[1]))
    elif cmd == "MODO" and len(partes) == 2 and partes[1] in ("1", "2"):
        set_modo(int(partes[1])); print("OK modo", NOMBRES_MODO[modo_actual - 1])
    elif cmd == "GRABAR" and len(partes) == 2 and partes[1] in ("1", "2"):
        grabar_baile(int(partes[1]))
    elif cmd == "BAILE" and len(partes) == 2 and partes[1] in ("0", "1", "2"):
        if partes[1] == "0":
            parar_baile(); print("OK baile parado")
        else:
            bailar(int(partes[1]))
    elif cmd == "BAILES":
        info_bailes()
    elif cmd == "BORRAR" and len(partes) == 2 and partes[1] in ("1", "2"):
        hub.system.storage(BAILE_INICIO + (int(partes[1]) - 1) * BAILE_HUECO, write=bytes([0, 0, 0]))
        print("OK baile", partes[1], "borrado: vuelve el de serie")
        info_bailes()
    else:
        print("ERR orden desconocida:", orden, "(escribe AYUDA)")

def leer_consola():
    global linea
    while teclado.poll(0):
        c = stdin.read(1)
        if c in ("\r", "\n"):
            if linea:
                if not linea.upper().startswith("J "):
                    print(">", linea)
                ejecutar(linea)
            linea = ""
        elif len(linea) < 60:
            linea += c

# ==============================================================================
# 🎮 MANDO LEGO
# ==============================================================================
MANDO = CONFIG.get("mando", {})
BOTONES = {}                                 # Button.X -> acción
for nombre in ("LEFT_PLUS", "LEFT", "LEFT_MINUS", "RIGHT_PLUS", "RIGHT", "RIGHT_MINUS", "CENTER"):
    if MANDO.get(nombre) and MANDO[nombre] != "nada":
        BOTONES[getattr(Button, nombre)] = MANDO[nombre]
MOVIMIENTOS = ("adelante", "atras", "izquierda", "derecha", "izq_adelante", "izq_atras", "der_adelante", "der_atras")

def conectar_mando(espera_ms):
    try:
        return Remote(timeout=espera_ms)
    except (OSError, RuntimeError):   # sin mando, o el Bluetooth falla ('Unknown error'): no tumbar el programa
        wait(200)
        return None

mando = None

def set_modo(n):
    global modo_actual
    modo_actual = n
    hub.light.on(COLORES_MODO[n - 1])
    hub.display.number(n)
    try:
        mando.light.on(COLORES_MODO[n - 1])
    except (OSError, AttributeError):
        pass

def velocidades(pulsados, v):
    """Convierte los botones de movimiento en (avance mm/s, giro deg/s)."""
    avance = giro = 0
    izq = der = 0                            # modo tanque: cada lado por separado
    tanque = False
    for b in pulsados:
        acc = BOTONES.get(b)
        if acc == "adelante": avance = v
        elif acc == "atras": avance = -v
        elif acc == "derecha": giro = v
        elif acc == "izquierda": giro = -v
        elif acc == "izq_adelante": izq, tanque = v, True
        elif acc == "izq_atras": izq, tanque = -v, True
        elif acc == "der_adelante": der, tanque = v, True
        elif acc == "der_atras": der, tanque = -v, True
    if tanque and RUEDAS:
        avance = (izq + der) // 2
        giro = (izq - der) * 57 // max(1, RUEDAS.get("eje", 112))
    return avance, giro

# ==============================================================================
# 📏 REGLAS «CUANDO… ENTONCES…»
# ==============================================================================
REGLAS = CONFIG.get("reglas", [])
cronos_regla = [StopWatch() for _ in REGLAS]
impactos = 0
caido = False

def condicion(i, r, distancia, impacto):
    si = r["si"]
    if si == "cerca":
        return distancia < aj("R{}_DISTANCIA".format(i + 1))
    if si == "borde":
        return suelo is not None and suelo.reflection() > aj("R{}_LUZ".format(i + 1))
    if si == "volcado":
        return caido
    if si == "fuerza":
        return boton is not None and boton.pressed()
    if si == "golpe_recibido":
        return impacto
    return False

def reglas(distancia, impacto):
    for i, r in enumerate(REGLAS):
        if r.get("cuando") == "auto" and modo_actual != 2:
            continue
        if cronos_regla[i].time() > 800 and condicion(i, r, distancia, impacto):
            cronos_regla[i].reset()
            print("OK regla {}: {}".format(i + 1, hacer(r["hacer"])))

# ==============================================================================
# 💃 BAILES · se graban moviendo el robot con la mano y el hub los repite
# ==============================================================================
# Baile 1 = inicio de pelea · Baile 2 = victoria. Se guardan en la memoria del hub
# (después de los ajustes) y aguantan apagados. Cada baile dura unos 4-5 s.
# Sin baile grabado se usa el de serie: saludo y vuelta de 360° / tembleque. BORRAR 1-2 lo recupera.
# Grabar: orden GRABAR 1/2 desde la app (Taller › BAILES).
# Terminar la grabación: botón Bluetooth del hub u orden FIN.
BAILE_INICIO = 200                           # byte de la memoria donde empieza el baile 1
BAILE_HUECO = 156                            # bytes por baile (dos bailes caben en los 512)
BAILE_PASO = 100                             # ms entre muestras
BAILE_MOTORES = ([mot_izq, mot_der] if db else []) + [ACCIONES[m["puerto"]].motor for m in CONFIG["motores"]]
MAGIA_BAILE = 0xB1
BAILE_GIRO = 360 * RUEDAS.get("eje", 112) // RUEDAS.get("diametro", 56) if RUEDAS else 0
_m0 = CONFIG["motores"][0] if CONFIG["motores"] else {}
# el arma principal saluda un poco hacia su posición de trabajo (las que giran sin tope, no)
BAILE_SALUDO = (25 if _m0.get("pos2", 0) >= 0 else -25) if _m0.get("accion") in ("golpe", "alternar", "vaiven") else 0
if _m0.get("pos2") and abs(_m0["pos2"]) < 25:
    BAILE_SALUDO = _m0["pos2"]
baile = None                                 # baile en marcha: {"datos", "n", "i", "obj", "inicio", "reloj"}

def motores_baile():
    """Ruedas y armas, siempre en el mismo orden."""
    return BAILE_MOTORES

def leer_baile(n):
    d = hub.system.storage(BAILE_INICIO + (n - 1) * BAILE_HUECO, read=BAILE_HUECO)
    nm = len(motores_baile())
    if d[0] != MAGIA_BAILE or d[1] != nm or d[2] == 0:
        return None                          # vacío, o grabado con otros motores
    return d[3:3 + nm * d[2]], d[2]

def grabar_baile(n):
    """Graba los ángulos de ruedas y armas mientras se mueve el robot con la mano."""
    global baile
    baile = None
    motores = motores_baile()
    if not motores:
        print("ERR este robot no tiene motores para bailar")
        return
    if db:
        db.stop()                            # ruedas sueltas
    for m in motores:
        m.stop()
    for s in (3, 2, 1):
        hub.display.number(s); hub.speaker.beep(800, 100); wait(700)
    hub.light.on(Color.RED)
    hub.speaker.beep(1500, 200)
    print("OK grabando baile", n, "(mueve el robot · FIN o botón Bluetooth para terminar)")
    for m in motores:
        m.stop()
    maximo = (BAILE_HUECO - 3) // len(motores)
    antes = [m.angle() for m in motores]
    datos = bytearray()
    reloj = StopWatch()
    muestras = 0
    texto = ""
    while muestras < maximo:
        if Button.BLUETOOTH in hub.buttons.pressed():
            while Button.BLUETOOTH in hub.buttons.pressed():
                wait(10)
            break
        fin = False
        while teclado.poll(0):               # la app puede terminar con FIN
            c = stdin.read(1)
            if c in ("\r", "\n"):
                fin = fin or texto.strip().upper() == "FIN"
                texto = ""
            elif len(texto) < 20:
                texto += c
        if fin:
            break
        if reloj.time() >= BAILE_PASO:
            reloj.reset()
            for i, m in enumerate(motores):
                d = max(-127, min(127, m.angle() - antes[i]))
                antes[i] += d
                datos.append(d & 0xFF)
            muestras += 1
            hub.display.number(muestras * BAILE_PASO // 1000)
        wait(5)
    hub.system.storage(BAILE_INICIO + (n - 1) * BAILE_HUECO, write=bytes([MAGIA_BAILE, len(motores), muestras]) + bytes(datos))
    hub.speaker.beep(2000, 150)
    print("OK baile {} grabado: {} ms".format(n, muestras * BAILE_PASO))

def baile_defecto(n):
    """Baile de serie si no hay uno grabado: 1 = saludo de respeto y vuelta de 360°,
    2 = tembleque de victoria. Devuelve (datos, muestras) como un baile grabado."""
    nm = len(BAILE_MOTORES)
    ruedas = 2 if db else 0
    g = BAILE_GIRO                           # grados de rueda para que el robot dé una vuelta entera
    w = g // 8                               # tembleque: 1/8 de vuelta a cada lado
    a = BAILE_SALUDO                         # cuánto inclina el arma al saludar
    if n == 1:
        claves = [(0, 0, 0, 0), (5, 0, 0, a), (10, 0, 0, 0), (12, 0, 0, 0), (32, g, -g, 0), (35, g, -g, 0)]
    else:
        claves = [(0, 0, 0, 0), (3, -w, w, a), (6, w, -w, 0), (9, -w, w, a), (12, w, -w, 0), (15, 0, 0, a), (18, 0, 0, 0)]
    if not ruedas:
        claves = [(t, 0, 0, x) for t, _, _, x in claves]
    antes = [0] * nm
    datos = bytearray()
    for i in range(claves[-1][0] + 1):
        for k in range(len(claves) - 1):     # interpolación entre las dos claves que rodean la muestra i
            c0, c1 = claves[k], claves[k + 1]
            if c0[0] <= i <= c1[0]:
                f = (i - c0[0]) / (c1[0] - c0[0])
                pose = [int(round(c0[j] + (c1[j] - c0[j]) * f)) for j in (1, 2, 3)]
                break
        objetivo = [0] * nm
        if ruedas:
            objetivo[0], objetivo[1] = pose[0], pose[1]
        if nm > ruedas:
            objetivo[ruedas] = pose[2]       # solo el arma principal saluda
        for k in range(nm):
            d = max(-127, min(127, objetivo[k] - antes[k]))
            antes[k] += d
            datos.append(d & 0xFF)
    return bytes(datos), claves[-1][0] + 1

def bailar(n):
    """Empieza a repetir un baile sin bloquear. Si no está grabado, no hace nada."""
    global baile
    b = leer_baile(n)
    de_serie = b is None
    if de_serie:
        b = baile_defecto(n)                 # no hay baile grabado: el de serie
    if db:
        db.stop()
    motores = motores_baile()
    baile = {"datos": b[0], "n": b[1], "i": 0, "obj": [m.angle() for m in motores],
             "inicio": [m.angle() for m in motores], "reloj": StopWatch()}
    print("OK bailando {} {}{}".format(n, b[1] * BAILE_PASO, " de serie" if de_serie else ""))
    return True

def vigilar_baile():
    """Se llama en cada vuelta. Devuelve True mientras baila (el bucle no conduce)."""
    global baile
    if baile is None:
        return False
    motores = motores_baile()
    nm = len(motores)
    while baile["i"] < baile["n"] and baile["reloj"].time() >= baile["i"] * BAILE_PASO:
        base = baile["i"] * nm
        for k, m in enumerate(motores):
            d = baile["datos"][base + k]
            baile["obj"][k] += d - 256 if d > 127 else d
            m.track_target(baile["obj"][k])  # sigue el ángulo suavemente
        baile["i"] += 1
    if baile["i"] >= baile["n"] and baile["reloj"].time() >= baile["n"] * BAILE_PASO + 300:
        parar_baile()
        print("OK fin baile")
    return baile is not None

def parar_baile():
    """Termina el baile: ruedas sueltas y armas de vuelta a donde estaban al empezar."""
    global baile
    if baile is None:
        return
    for k, m in enumerate(motores_baile()):
        if k < 2 and db:
            m.stop()
        else:
            m.run_target(300, baile["inicio"][k], wait=False)
    baile = None

def info_bailes():
    partes = []
    for n in (1, 2):
        b = leer_baile(n)
        partes.append("{}={}".format(n, b[1] * BAILE_PASO if b else 0))
    print("OK bailes", " ".join(partes))

# ==============================================================================
# 🔄 BUCLE PRINCIPAL
# ==============================================================================
if MANDO.get("usar"):
    hub.display.char("C")                    # C = conectando: pulsa el botón verde del mando
    print("OK esperando el mando... (o conduce desde la app)")
    while mando is None and not app_activa:
        leer_consola()
        mando = conectar_mando(1000)
    print("OK mando conectado" if mando else "OK sin mando LEGO: se conduce desde la app")

for s in range(CONFIG.get("inicio", {}).get("cuenta", 0), 0, -1):
    hub.display.number(s)
    hub.speaker.beep(800, 100)
    wait(900)
hub.speaker.beep(1200, 200)
set_modo(1)

botones, antes = (), ()
posicion_normal = hub.imu.up()
crono_reconexion, crono_tel, crono_impacto = StopWatch(), StopWatch(), StopWatch()
ax0, ay0, az0 = hub.imu.acceleration(Axis.X), hub.imu.acceleration(Axis.Y), hub.imu.acceleration(Axis.Z)
velocidad = giro = 0

while True:
    leer_consola()
    if vigilar_baile():                      # bailando: nada de conducir ni de armas
        wait(10)
        continue
    for a in ACCIONES.values():
        a.vigilar()

    # 1. MANDO (se reconecta cada 2 s si se pierde)
    antes = botones
    if mando is not None:
        try:
            botones = mando.buttons.pressed()
        except OSError:
            mando, botones = None, ()
            crono_reconexion.reset()
            print("ERR mando desconectado")
    elif MANDO.get("usar") and crono_reconexion.time() > 2000 and not (app_activa and crono_app.time() < 5000):
        if db:
            db.stop()
        mando = conectar_mando(500)
        crono_reconexion.reset()
        if mando is not None:
            set_modo(modo_actual); print("OK mando conectado")

    # 2. BOTONES DEL MANDO: pulsaciones nuevas y «mientras pulso»
    for b, acc in BOTONES.items():
        if acc in MOVIMIENTOS:
            continue
        if acc.startswith("m:") and acc[2:] in ACCIONES and ACCIONES[acc[2:]].tipo == "mientras":
            ACCIONES[acc[2:]].mantener(b in botones)
        elif b in botones and b not in antes:
            hacer(acc)

    # 3. SENSORES (se leen SIEMPRE dentro del bucle)
    distancia = ojos.distance() if ojos else 2000
    if hub.imu.up() != posicion_normal:
        caido = True
    else:
        caido = False
    ax, ay, az = hub.imu.acceleration(Axis.X), hub.imu.acceleration(Axis.Y), hub.imu.acceleration(Axis.Z)
    salto = abs(ax - ax0) + abs(ay - ay0) + abs(az - az0)
    ax0, ay0, az0 = ax, ay, az
    impacto = salto > aj("UMBRAL_IMPACTO") and crono_impacto.time() > 300 and crono_arma.time() > 400
    if impacto:
        crono_impacto.reset()
        impactos = (impactos + 1) % 1000

    reglas(distancia, impacto)

    # 4. CONDUCCIÓN
    if db:
        v = aj("MARCHA_" + str(marcha_actual))
        velocidad, giro = velocidades(botones, v)
        if not (velocidad or giro) and reloj_app.time() < HOMBRE_MUERTO:
            velocidad = app_avance * v // 100
            giro = app_giro * v // 100
        if modo_actual == 2 and not (velocidad or giro) and CONFIG.get("auto", {}).get("buscar") and ojos:
            if distancia < 600:
                velocidad, giro = aj("MARCHA_3"), 0          # lo ve: ¡a por él!
            else:
                velocidad, giro = 0, aj("AUTO_GIRO")         # no lo ve: gira buscando
        db.drive(velocidad, giro)

    # 5. TELEMETRÍA (5 veces por segundo, solo con TEL ON)
    if telemetria and crono_tel.time() > 200:
        crono_tel.reset()
        cabeceo, lado = hub.imu.tilt()
        print("T modo={} marcha={} dist={} arma={} caido={} mando={} vel={} giro={} hack=0 imp={} cab={} lad={} gol={}".format(
            NOMBRES_MODO[modo_actual - 1], marcha_actual, distancia, ARMA.motor.angle() if ARMA else 0,
            int(caido), int(mando is not None), velocidad, giro, impactos, int(cabeceo), int(lado), golpes))

    wait(10)
