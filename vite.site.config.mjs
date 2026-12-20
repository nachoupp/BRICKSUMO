// Construye la web de Vercel: la entrada (lleva al Taller), el Taller, el Dojo y la página de estado del proyecto.
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const raiz = resolve(import.meta.dirname, 'site');

export default defineConfig({
    root: raiz,
    build: {
        outDir: resolve(import.meta.dirname, 'dist-site'),
        emptyOutDir: true,
        rollupOptions: {
            input: {
                inicio: resolve(raiz, 'index.html'),
                estado: resolve(raiz, 'estado/index.html'),
                banco: resolve(raiz, 'banco/index.html'),
                combate: resolve(raiz, 'combate/index.html'),
            },
        },
    },
});
