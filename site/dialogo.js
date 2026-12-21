// Preguntas de la app (en vez de los avisos del navegador): confirmar algo o escribir un texto.

/**
 * @returns Promise: null si se cancela; el texto escrito si se pide `valor`; true si solo se confirma.
 */
export function preguntar({ titulo, texto = '', aceptar = 'Aceptar', valor }) {
    const d = document.createElement('dialog');
    d.className = 'ventana pregunta';
    const f = document.createElement('form');
    f.method = 'dialog';
    const h = document.createElement('h2');
    h.textContent = titulo;
    f.append(h);
    if (texto) {
        const p = document.createElement('p');
        p.textContent = texto;
        f.append(p);
    }
    let caja = null;
    if (valor !== undefined) {
        caja = document.createElement('input');
        caja.type = 'text';
        caja.value = valor;
        caja.setAttribute('aria-label', titulo);
        f.append(caja);
    }
    const pie = document.createElement('div');
    pie.className = 'fila ventana-pie';
    const no = document.createElement('button');
    no.type = 'button';
    no.className = 'secundario';
    no.textContent = 'Cancelar';
    no.addEventListener('click', () => d.close());
    const si = document.createElement('button');
    si.value = 'si';
    si.className = 'principal';
    si.textContent = aceptar;
    pie.append(no, si);
    f.append(pie);
    d.append(f);
    document.body.append(d);
    d.showModal();
    if (caja) {
        caja.focus();
        caja.setSelectionRange(0, valor.replace(/\.py$/i, '').length);
    }
    return new Promise((resolver) => {
        d.addEventListener('close', () => {
            d.remove();
            if (d.returnValue !== 'si') resolver(null);
            else resolver(caja ? caja.value : true);
        });
    });
}
