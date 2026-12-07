import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createSecurityMiddleware } = require('./scripts/securityMiddleware.cjs');

function facasFlowSecurityPlugin() {
  const securityMiddleware = createSecurityMiddleware();
  return {
    name: 'facasflow-security-middleware',
    configureServer(server: { middlewares: { use: (fn: any) => void } }) {
      server.middlewares.use((req: any, res: any, next: any) => {
        Promise.resolve(securityMiddleware(req, res, next)).catch(next);
      });
    },
    configurePreviewServer(server: { middlewares: { use: (fn: any) => void } }) {
      server.middlewares.use((req: any, res: any, next: any) => {
        Promise.resolve(securityMiddleware(req, res, next)).catch(next);
      });
    },
  };
}

export default defineConfig({
  base: '/qualifacas/',
  plugins: [facasFlowSecurityPlugin(), react()],
  server: {
    port: 4173,
    open: false,
  },
});
