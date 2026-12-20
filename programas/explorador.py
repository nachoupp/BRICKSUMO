# ==============================================================================
# 🔍 EXPLORADOR · ¿qué tiene enchufado este robot? (BRICKSUMO)
# ==============================================================================
# Lo usa el asistente «Nuevo robot» de la app:
#   1. Mira los puertos A-F y dice qué hay en cada uno:  DEV A motor
#   2. Deja los motores sueltos para moverlos con la mano y manda sus ángulos
#      y las lecturas de los sensores 6 veces por segundo:
#      V A=12 D=-30 dist=340 luz=45 fuerza=0
#   Así el asistente «aprende» las posiciones moviendo el robot a mano.
#
# Antes de arrancar: pon cada arma en su postura de reposo (esa es el 0).
# Órdenes por la consola: CERO (todos los ángulos a 0) · ESCANEAR (repetir)
# ==============================================================================

from pybricks.hubs import PrimeHub
from pybricks.pupdevices import Motor, ColorSensor, UltrasonicSensor, ForceSensor
from pybricks.parameters import Port, Color
from pybricks.tools import wait, StopWatch
from usys import stdin
from uselect import poll

hub = PrimeHub()
PUERTOS = (("A", Port.A), ("B", Port.B), ("C", Port.C), ("D", Port.D), ("E", Port.E), ("F", Port.F))

motores = {}
ojos = suelo = boton = None

def escanear():
    """Prueba en cada puerto un motor y luego cada sensor: lo que no da error es lo que hay."""
    global ojos, suelo, boton
    motores.clear()
    ojos = suelo = boton = None
    for letra, puerto in PUERTOS:
        tipo = "nada"
        try:
            m = Motor(puerto)
            m.reset_angle(0)
            m.stop()                         # suelto: se puede mover con la mano
            motores[letra] = m
            tipo = "motor"
        except OSError:
            try:
                s = UltrasonicSensor(puerto)
                s.lights.on(100)
                if ojos is None:
                    ojos = s
                tipo = "distancia"
            except OSError:
                try:
                    s = ColorSensor(puerto)
                    if suelo is None:
                        suelo = s
                    tipo = "color"
                except OSError:
                    try:
                        s = ForceSensor(puerto)
                        if boton is None:
                            boton = s
                        tipo = "fuerza"
                    except OSError:
                        pass
        print("DEV", letra, tipo)
    print("OK escaneo")
    hub.light.on(Color.CYAN)
    hub.speaker.beep(1500, 100)

escanear()

teclado = poll()
teclado.register(stdin)
linea = ""
reloj = StopWatch()
while True:
    while teclado.poll(0):
        c = stdin.read(1)
        if c in ("\r", "\n"):
            orden = linea.strip().upper()
            linea = ""
            if orden == "CERO":
                for m in motores.values():
                    m.reset_angle(0)
                print("OK cero")
            elif orden == "ESCANEAR":
                escanear()
            elif orden:
                print("OK explorador: solo entiende CERO y ESCANEAR")
        elif len(linea) < 40:
            linea += c
    if reloj.time() >= 160:
        reloj.reset()
        partes = ["{}={}".format(l, m.angle()) for l, m in motores.items()]
        if ojos:
            partes.append("dist={}".format(ojos.distance()))
        if suelo:
            partes.append("luz={}".format(suelo.reflection()))
        if boton:
            partes.append("fuerza={}".format(int(boton.force() * 10)))
        print("V " + " ".join(partes))
    wait(10)
