# ==============================================================================
# 🤸 EQUILIBRISTA · robot de dos ruedas que se levanta solo y lucha (BRICKSUMO)
# ==============================================================================
# Método: el de los bloques de SPIKE que funcionan en el robot real.
#   1. Levantarse: tirón hacia atrás 0,3 s desde la bola de apoyo y una pausa corta.
#   2. Equilibrio con un PID sobre la inclinación del hub:
#        error = inclinación − OBJETIVO
#        i = i + error × I_PASO          (con tope, para que no se dispare tras un golpe)
#        d = error − error anterior
#        velocidad de las ruedas = KP·error + KI·i + KD·d   (en %)
#   3. Si se cae hacia atrás, se vuelve a levantar solo.
#
# Montaje (como el robot amarillo, sin martillo):
#   F = rueda izquierda · E = rueda derecha · D = motor libre (sin arma) · A = sensor de distancia
#   Hub con los botones arriba y el USB al frente.
#
# Primera vez:
#   1. Sujeta el robot de pie en su punto de equilibrio y escribe CALIBRAR (o pulsa
#      «Calibrar» en el Taller): ese ángulo pasa a ser el OBJETIVO. Luego «Guardar en el robot».
#   2. Si al levantarse sale disparado hacia el lado en que cae: activa INVERTIR.
#   3. Afina: KP (fuerza), KD (freno de las oscilaciones), KI (corrige la deriva).
#   Datos para afinar: TEL RAPIDA ON manda «P …» unas 25 veces por segundo
#   (en el Taller: «📋 Copiar datos» y pégalos en el chat).
# ==============================================================================

PROGRAMA = "equilibrista"

from pybricks.hubs import PrimeHub
from pybricks.pupdevices import Motor, UltrasonicSensor, Remote
from pybricks.parameters import Port, Direction, Color, Button, Axis
from pybricks.tools import wait, StopWatch
from usys import stdin
from uselect import poll
import ustruct

# Orientación del hub EN EL ROBOT DE PIE (ejes del robot: X delante, Z arriba).
# De pie el hub queda vertical: la cara de arriba (botones) mira hacia atrás y el USB mira hacia arriba.
# Así tilt() lee ~0° de pie y no se aplana cerca de 90°.
hub = PrimeHub(top_side=-Axis.X, front_side=Axis.Z)

# ==============================================================================
# 🎚️ AJUSTES (salen como faders en el Taller)
# ==============================================================================
# (nombre, valor, mínimo, máximo, unidad, explicación, se aplica al reiniciar)
RANGOS = [
    ("OBJETIVO",          0, -900, 900, "x0,1°", "inclinación a la que está en equilibrio (CALIBRAR la mide)", False),
    ("KP",               55, 0, 300, "x0,1", "fuerza para corregir la inclinación", False),
    ("KI",               22, 0, 200, "x0,1", "corrige si se va cayendo poco a poco hacia un lado", False),
    ("KD",               50, 0, 300, "x0,1", "freno de las oscilaciones", False),
    ("I_PASO",           25, 1, 100, "x0,01", "cuánto suma el acumulado en cada vuelta", False),
    ("I_TOPE",          300, 10, 2000, "", "tope del acumulado (que no se dispare tras un golpe)", False),
    ("CICLO",            20, 5, 50, "ms", "tiempo de cada vuelta del equilibrio", False),
    ("INVERTIR",          0, 0, 1, "", "si al levantarse sale disparado, prueba a cambiarlo", False),
    ("VELOCIDAD_MAX",   900, 200, 1100, "deg/s", "velocidad de las ruedas al 100 %", False),
    ("INCLINAR_AVANCE",  40, 0, 150, "x0,1°", "cuánto se inclina para avanzar con el mando", False),
    ("GIRO_MAX",        200, 0, 600, "deg/s", "fuerza de giro", False),
    ("LEVANTAR_FUERZA", 100, 30, 100, "%", "tirón hacia atrás para ponerse de pie", False),
    ("LEVANTAR_MS",     300, 100, 1000, "ms", "duración del tirón", False),
    ("LEVANTAR_PAUSA",  100, 0, 500, "ms", "pausa tras el tirón antes de equilibrar", False),
    ("LIMITE_CAIDA",     45, 20, 80, "deg", "inclinación que cuenta como caído", False),
    ("AUTO_LEVANTAR",     1, 0, 1, "", "se levanta solo al arrancar y al caer hacia atrás", False),
    ("MOTOR_D_VEL",     800, 100, 1000, "deg/s", "motor D (sin arma): velocidad", False),
    ("MOTOR_D_ANGULO",   90, 10, 360, "deg", "motor D (sin arma): recorrido de ida y vuelta", False),
    ("VOLUMEN",           5, 0, 10, "", "volumen del hub (0 = mudo)", False),
]
AJUSTES = {r[0]: list(r[1:]) for r in RANGOS}
NOMBRES = [r[0] for r in RANGOS]
ORIGINALES = {r[0]: r[1] for r in RANGOS}

def aj(nombre):
    return AJUSTES[nombre][0]

FIRMA = 8310                                 # distinta de los otros programas: no mezcla lo guardado

def huella(k):
    return sum((ORIGINALES[n] + sum(ord(c) for c in n)) * (i + 1) for i, n in enumerate(NOMBRES[:k])) % 30000

def cargar():
    firma, hue = ustruct.unpack("<hh", hub.system.storage(0, read=4))
    k = firma - FIRMA
    if k < 1 or k > len(NOMBRES) or hue != huella(k):
        return False
    for n, v in zip(NOMBRES, ustruct.unpack("<" + "h" * k, hub.system.storage(4, read=2 * k))):
        if AJUSTES[n][1] <= v <= AJUSTES[n][2]:
            AJUSTES[n][0] = v
    return True

def guardar():
    k = len(NOMBRES)
    hub.system.storage(0, write=ustruct.pack("<" + "h" * (k + 2), FIRMA + k, huella(k), *[aj(n) for n in NOMBRES]))

print("OK usando los ajustes guardados en el hub" if cargar() else "OK usando los ajustes del programa")
hub.speaker.volume(aj("VOLUMEN") * 10)

# ==============================================================================
# 🛠️ HARDWARE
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
            wait(1000)

izq = obligatorio("F", lambda: Motor(Port.F, Direction.COUNTERCLOCKWISE))
der = obligatorio("E", lambda: Motor(Port.E, Direction.CLOCKWISE))
motor_d = None
try:
    motor_d = Motor(Port.D)
    motor_d.reset_angle(0)
except OSError:
    print("OK sin motor en D")
ojos = None
try:
    ojos = UltrasonicSensor(Port.A)
    ojos.lights.on(50)
except OSError:
    pass

def ruedas(porcentaje, giro=0):
    """Velocidad de las ruedas en % (+ hacia delante) y giro en deg/s (+ a la derecha)."""
    v = max(-100, min(100, porcentaje)) * aj("VELOCIDAD_MAX") / 100
    izq.run(v + giro)
    der.run(v - giro)

def soltar_ruedas():
    izq.stop()
    der.stop()

def inclinacion():
    """Grados respecto al punto de equilibrio. + = hacia delante. En la bola sale negativo."""
    s = -1 if aj("INVERTIR") else 1
    return s * hub.imu.tilt()[0] - aj("OBJETIVO") / 10

# ==============================================================================
# ⚙️ MOTOR D (sin arma: ida y vuelta, sin bloquear)
# ==============================================================================
golpes = 0
estado_d = None

def accion_d():
    global golpes, estado_d
    if motor_d is None or estado_d is not None:
        return
    golpes = (golpes + 1) % 1000
    motor_d.run_target(aj("MOTOR_D_VEL"), aj("MOTOR_D_ANGULO"), wait=False)
    estado_d = "ida"

def vigilar_d():
    global estado_d
    if estado_d == "ida" and motor_d.done():
        motor_d.run_target(aj("MOTOR_D_VEL"), 0, wait=False)
        estado_d = "vuelta"
    elif estado_d == "vuelta" and motor_d.done():
        estado_d = None

# ==============================================================================
# 🤸 ESTADOS: reposo → levantando → equilibrio → caido → levantando…
# ==============================================================================
estado = "reposo"
reloj_estado = StopWatch()
acumulado = 0
error_antes = 0
salida = 0

def cambiar(nuevo):
    global estado, acumulado, error_antes
    estado = nuevo
    reloj_estado.reset()
    if nuevo == "equilibrio":
        acumulado = 0
        error_antes = inclinacion()
        hub.light.on(Color.GREEN)
        hub.speaker.beep(1500, 80)
    elif nuevo == "levantando":
        hub.light.on(Color.ORANGE)
    elif nuevo == "caido":
        soltar_ruedas()
        hub.light.on(Color.RED)
        hub.speaker.beep(300, 200)
    elif nuevo == "reposo":
        soltar_ruedas()
        hub.light.on(Color.BLUE)
    print("OK estado", nuevo)

def levantar():
    if estado in ("reposo", "caido"):
        cambiar("levantando")

def sentarse():
    if estado in ("equilibrio", "levantando"):
        cambiar("reposo")                    # suelta las ruedas: cae hacia la bola

# ==============================================================================
# 🖥️ CONSOLA (app BRICKSUMO o Pybricks Code)
# ==============================================================================
teclado = poll()
teclado.register(stdin)
linea = ""
telemetria = False
rapida = False                               # datos del PID para afinar (líneas «P …»)
app_avance = app_giro = 0
app_activa = False
crono_app, reloj_app = StopWatch(), StopWatch()
turbo = False

def describir(n):
    v, mn, mx, unidad, texto, reinicio = AJUSTES[n]
    return "A {}={} min={} max={} unidad={} reinicio={} | {}".format(n, v, mn, mx, unidad or "-", int(reinicio), texto)

def ejecutar(orden):
    global telemetria, rapida, app_avance, app_giro, app_activa, turbo
    partes = orden.upper().split()
    if not partes:
        return
    cmd = partes[0]
    if cmd == "J" or cmd in ("B1", "B2", "B3", "B4"):
        app_activa = True
        crono_app.reset()
    if cmd in ("AYUDA", "?"):
        print("OK órdenes: GET | SET NOMBRE VALOR | SAVE | LOAD | RESET | DESC | TEL ON/OFF | TEL RAPIDA ON/OFF | VER | CALIBRAR | LEVANTAR | SENTAR | GOLPE")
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
        hub.speaker.volume(aj("VOLUMEN") * 10)
        print("OK {}={} (sin guardar: escribe SAVE)".format(n, valor))
    elif cmd == "SAVE":
        guardar(); hub.speaker.beep(2000, 100)
        print("OK guardado en el hub")
    elif cmd == "LOAD":
        print("OK cargado" if cargar() else "ERR no hay nada guardado")
    elif cmd == "RESET":
        for n in NOMBRES:
            AJUSTES[n][0] = ORIGINALES[n]
        print("OK valores del programa (escribe SAVE para guardarlos)")
    elif cmd == "CALIBRAR":
        # el robot está sujeto en su punto de equilibrio: ese ángulo pasa a ser el OBJETIVO
        s = -1 if aj("INVERTIR") else 1
        AJUSTES["OBJETIVO"][0] = max(-900, min(900, int(s * hub.imu.tilt()[0] * 10)))
        hub.speaker.beep(2000, 150)
        print("OK OBJETIVO={} (sin guardar: escribe SAVE)".format(aj("OBJETIVO")))
    elif cmd == "MEDIR":
        # 10 s mostrando la inclinación (+ = delante) sin mover nada: sirve para comprobar el sentido
        print("OK midiendo 10 s: inclina el robot hacia delante, tiene que salir +")
        t = StopWatch()
        while t.time() < 10000:
            print("MEDIR {:.1f} grados".format(inclinacion() + aj("OBJETIVO") / 10 - aj("OBJETIVO") / 10))
            wait(250)
        print("OK fin de la medida")
    elif cmd == "VER":
        print("OK ver equilibrista tipo=3")
    elif cmd == "TEL" and len(partes) == 3 and partes[1] == "RAPIDA":
        rapida = partes[2] == "ON"
        print("OK datos rápidos", "activados" if rapida else "desactivados")
        if rapida:
            print("P cabecera t_ms estado inclinacion error acumulado cambio salida")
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
    elif cmd in ("B1", "GOLPE"):
        accion_d(); print("OK motor D")
    elif cmd in ("B2", "LEVANTAR", "SENTAR"):
        if cmd == "SENTAR" or (cmd == "B2" and estado == "equilibrio"):
            sentarse()
        else:
            levantar()
    elif cmd == "B3":
        turbo = not turbo
        print("OK turbo", "sí" if turbo else "no")
    elif cmd == "B4":
        print("OK B4 no hace nada en el equilibrista")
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
# 🎮 MANDO LEGO: A+ / A− avanza y retrocede · B+ / B− gira
#    A rojo = motor D · B rojo = turbo · verde = levantarse / sentarse
# ==============================================================================
def conectar_mando(espera_ms):
    try:
        return Remote(timeout=espera_ms)
    except (OSError, RuntimeError):   # sin mando, o el Bluetooth falla ('Unknown error'): no tumbar el programa
        wait(200)
        return None

hub.light.on(Color.BLUE)
hub.display.char("C")
print("OK esperando el mando... (o conduce desde la app)")
mando = None
while mando is None and not app_activa:
    leer_consola()
    mando = conectar_mando(1000)
print("OK mando conectado" if mando else "OK sin mando LEGO: se conduce desde la app")
hub.display.char("E")

botones, antes = (), ()
crono_reconexion, crono_tel = StopWatch(), StopWatch()
avance = giro = 0
if aj("AUTO_LEVANTAR"):
    wait(1000)
    levantar()

reloj_ciclo, reloj_datos = StopWatch(), StopWatch()
vueltas = 0
while True:
    leer_consola()
    vigilar_d()

    # MANDO (se busca de nuevo solo cuando no está equilibrando: buscarlo lo pararía)
    antes = botones
    if mando is not None:
        try:
            botones = mando.buttons.pressed()
        except OSError:
            mando, botones = None, ()
            crono_reconexion.reset()
            print("ERR mando desconectado")
    elif estado != "equilibrio" and crono_reconexion.time() > 3000 and not (app_activa and crono_app.time() < 5000):
        mando = conectar_mando(300)
        crono_reconexion.reset()
        if mando is not None:
            print("OK mando conectado")
    if Button.CENTER in botones and Button.CENTER not in antes:
        if estado == "equilibrio":
            sentarse()
        else:
            levantar()
    if Button.LEFT in botones and Button.LEFT not in antes:
        accion_d()
    if Button.RIGHT in botones and Button.RIGHT not in antes:
        turbo = not turbo
        hub.speaker.beep(1800 if turbo else 900, 80)

    avance = giro = 0
    if Button.LEFT_PLUS in botones: avance = 100
    elif Button.LEFT_MINUS in botones: avance = -100
    if Button.RIGHT_PLUS in botones: giro = 100
    elif Button.RIGHT_MINUS in botones: giro = -100
    if not (avance or giro) and reloj_app.time() < 500:
        avance, giro = app_avance, app_giro

    inc = inclinacion()
    error = cambio = 0

    if estado == "levantando":
        t = reloj_estado.time()
        if t < aj("LEVANTAR_MS"):
            ruedas(-aj("LEVANTAR_FUERZA"))           # tirón hacia atrás
        elif t < aj("LEVANTAR_MS") + aj("LEVANTAR_PAUSA"):
            soltar_ruedas()                          # pausa corta, como en los bloques
        else:
            cambiar("equilibrio")

    elif estado == "equilibrio":
        if reloj_ciclo.time() >= aj("CICLO"):        # el PID va a ritmo fijo, como en SPIKE
            reloj_ciclo.reset()
            # para avanzar, el robot se inclina un poco: se mueve el punto de equilibrio
            empuje = avance * aj("INCLINAR_AVANCE") / 1000 * (2 if turbo else 1)
            error = inc - empuje
            acumulado = max(-aj("I_TOPE"), min(aj("I_TOPE"), acumulado + error * aj("I_PASO") / 100))
            cambio = error - error_antes
            error_antes = error
            salida = aj("KP") / 10 * error + aj("KI") / 10 * acumulado + aj("KD") / 10 * cambio
            ruedas(salida, giro * aj("GIRO_MAX") / 100)
            vueltas += 1
            # datos rápidos: una de cada dos vueltas (unas 25 por segundo con CICLO 20)
            if rapida and vueltas % 2 == 0:
                print("P {} eq {:.1f} {:.1f} {:.1f} {:.1f} {:.0f}".format(
                    reloj_datos.time(), inc, error, acumulado, cambio, salida))
        if abs(inc) > aj("LIMITE_CAIDA"):
            cambiar("caido")

    elif estado == "caido":
        # caído hacia atrás (sobre la bola): se vuelve a levantar solo
        if inc < -15 and aj("AUTO_LEVANTAR") and reloj_estado.time() > 1500:
            levantar()

    if rapida and estado != "equilibrio" and reloj_ciclo.time() >= 40:
        reloj_ciclo.reset()
        print("P {} {} {:.1f} 0 0 0 0".format(reloj_datos.time(), estado[:2], inc))

    # TELEMETRÍA (5 veces por segundo, solo con TEL ON)
    if telemetria and crono_tel.time() > 200:
        crono_tel.reset()
        print("T modo={} marcha={} dist={} arma={} caido={} mando={} vel={} giro={} hack=0 imp=0 cab={} lad={} gol={}".format(
            estado, 2 if turbo else 1, ojos.distance() if ojos else 2000, motor_d.angle() if motor_d else 0,
            int(estado == "caido"), int(mando is not None), avance, giro, int(inc), int(hub.imu.tilt()[1]), golpes))

    wait(2)
