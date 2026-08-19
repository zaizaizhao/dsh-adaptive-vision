import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const local = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      'dsh-adaptive-vision-host/protocol': local('../host/src/protocol/index.ts'),
      '@deepseek-ai/dsh-client-runtime/client': local('./tests/mocks/runtime.ts'),
      '@deepseek-ai/dsh-client-ui-attachment': local('./tests/mocks/attachment.ts'),
      '@deepseek-ai/dsh-client-ui-primitives': local('./tests/mocks/primitives.ts'),
    },
  },
})
