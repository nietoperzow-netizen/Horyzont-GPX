import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const disableHmrWsPlugin = () => ({
  name: 'disable-hmr-ws',
  enforce: 'post' as const,
  transform(code: string, id: string) {
    if (id.includes('vite/dist/client/client.mjs')) {
      return code.replace(
        'transport.connect(createHMRHandler(handleMessage));',
        '/* HMR WebSocket disabled */'
      );
    }
    return null;
  }
});

export default defineConfig(() => {
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        hmr: false,
      },
      plugins: [react(), disableHmrWsPlugin()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
