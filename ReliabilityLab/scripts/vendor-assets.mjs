import { copyFile, cp, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
for (const [name, source, nameOnDisk] of [
  ['echarts', 'dist/echarts.min.js', 'echarts.min.js'],
  ['katex', 'dist/katex.min.js', 'katex.min.js'],
  ['katex', 'dist/katex.min.css', 'katex.min.css'],
]) {
  const destination = resolve(root, 'web', 'vendor', name);
  await mkdir(destination, { recursive: true });
  await copyFile(resolve(root, 'node_modules', name, source), resolve(destination, nameOnDisk));
}
await cp(resolve(root, 'node_modules', 'katex', 'dist', 'fonts'), resolve(root, 'web', 'vendor', 'katex', 'fonts'), { recursive: true });
for (const library of ['echarts', 'katex']) {
  await copyFile(resolve(root, 'node_modules', library, 'LICENSE'), resolve(root, 'web', 'vendor', library, 'LICENSE'));
}
console.log('Local ECharts and KaTeX assets installed.');
