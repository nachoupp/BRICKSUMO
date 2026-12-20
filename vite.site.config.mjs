// Construye la web de Vercel: la app (Taller y Dojo en una sola página), la página de estado del proyecto
// y las direcciones antiguas /banco/ y /combate/, que redirigen a la app.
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
                app: resolve(raiz, 'index.html'),
                estado: resolve(raiz, 'estado/index.html'),
                banco: resolve(raiz, 'banco/index.html'),
                combate: resolve(raiz, 'combate/index.html'),
            },
        },
    },
});
