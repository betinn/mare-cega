// Servidor de arquivos só para abrir o protótipo na própria máquina.
// Uso: node servir.mjs [porta]   (padrão 4173)
// Sem dependências. Escuta apenas em 127.0.0.1.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('.', import.meta.url));
const porta = Number(process.argv[2] ?? process.env.PORT ?? 4173);

const tipos = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

createServer(async (pedido, resposta) => {
  try {
    const caminho = decodeURIComponent(new URL(pedido.url, 'http://x').pathname);
    if (caminho === '/') {
      resposta.writeHead(302, { Location: '/prototipo/' }).end();
      return;
    }
    let arquivo = normalize(join(raiz, caminho));
    if (!arquivo.startsWith(raiz) || caminho.split('/').some((parte) => parte.startsWith('.'))) {
      resposta.writeHead(403).end('Proibido');
      return;
    }
    const info = await stat(arquivo);
    if (info.isDirectory()) {
      if (!caminho.endsWith('/')) {
        resposta.writeHead(302, { Location: `${caminho}/` }).end();
        return;
      }
      arquivo = join(arquivo, 'index.html');
    }
    const corpo = await readFile(arquivo);
    resposta.writeHead(200, {
      'Content-Type': tipos[extname(arquivo).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    resposta.end(corpo);
  } catch {
    resposta.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
  }
}).listen(porta, '127.0.0.1', () => {
  console.log(`Maré Cega · protótipo em http://localhost:${porta}/`);
  console.log(`Pasta servida: .${sep}`);
});
