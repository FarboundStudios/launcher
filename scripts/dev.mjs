// Développement : serveur Vite (rechargement à chaud de l'interface) + Electron qui le charge.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const url = 'http://localhost:5173';
const run = (command, args, options = {}) => spawn(command, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', ...options });

const vite = run('npx', ['vite']);
const stop = code => { vite.kill(); process.exit(code ?? 0); };
vite.on('exit', stop);

// On attend que Vite réponde avant d'ouvrir la fenêtre.
for (let attempt = 0; attempt < 60; attempt++) {
  try { if ((await fetch(url)).ok) break; } catch { /* pas encore prêt */ }
  await new Promise(resolve => setTimeout(resolve, 500));
}
const electron = run(require('electron'), ['.'], { shell: false, env: { ...process.env, ELECTRON_RENDERER_URL: url } });
electron.on('exit', stop);
process.on('SIGINT', () => stop(0));
