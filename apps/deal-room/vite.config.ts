import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const WORKER_CSP =
  "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

function oawHeadersPlugin(): Plugin {
  const applyHeaders = (
    req: { url?: string; method?: string },
    res: { setHeader(k: string, v: string): void; statusCode: number; end(): void },
    next: () => void,
  ) => {
    const pathname = (req.url || '/').split('?')[0] || '/';
    const isPublicAgentArtifact =
      pathname === '/agent-manifest.json' ||
      pathname === '/links.json' ||
      pathname === '/agent-mcp.json' ||
      pathname === '/actions.js' ||
      pathname.startsWith('/.well-known/') ||
      pathname.startsWith('/runtime/') ||
      (pathname.split('/').length === 2 && pathname.endsWith('.network.json'));

    if (isPublicAgentArtifact) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.setHeader('Cache-Control', 'no-store');
    }
    if (pathname === '/runtime/sandbox-worker.js') {
      res.setHeader('Content-Security-Policy', WORKER_CSP);
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS' && isPublicAgentArtifact) {
      res.statusCode = 204;
      res.end();
      return;
    }
    next();
  };

  return {
    name: 'oaw-dev-headers',
    configureServer(server) {
      server.middlewares.use(applyHeaders);
    },
    configurePreviewServer(server) {
      server.middlewares.use(applyHeaders);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), oawHeadersPlugin()],
  worker: {
    format: 'es',
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'three-core',
              test: /node_modules[\\/]three[\\/]build[\\/]three\.core\.js$/,
              priority: 45,
            },
            {
              name: 'three-renderer',
              test: /node_modules[\\/]three[\\/]/,
              priority: 40,
            },
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: 'motion-vendor',
              test: /node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)[\\/]/,
              priority: 25,
            },
            {
              name: 'ui-vendor',
              test: /node_modules[\\/](lucide-react|sonner)[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
});
