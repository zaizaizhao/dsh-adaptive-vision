import { defineConfig } from 'tsdown'

export default defineConfig({
  name: 'dsh-adaptive-vision',
  entry: { index: 'src/index.ts' },
  outDir: 'dist',
  format: 'esm',
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: true,
  sourcemap: true,
  clean: true,
  outputOptions: { codeSplitting: false },
})
