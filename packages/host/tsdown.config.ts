import { defineConfig } from 'tsdown'

const shared = {
  outDir: 'dist',
  format: 'esm' as const,
  platform: 'node' as const,
  target: 'es2024',
  fixedExtension: false,
  dts: true,
  sourcemap: true,
  outputOptions: { codeSplitting: false },
}

export default defineConfig([
  {
    ...shared,
    name: 'dsh-adaptive-vision-host',
    entry: { index: 'src/index.ts' },
    clean: true,
  },
  {
    ...shared,
    name: 'dsh-adaptive-vision-host/protocol',
    entry: { protocol: 'src/protocol/index.ts' },
    clean: false,
  },
])
