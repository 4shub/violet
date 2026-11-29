import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      external: ['@letta-ai/letta-agent-sdk', '@letta-ai/letta-code/app-server-client'],
    },
  },
});
