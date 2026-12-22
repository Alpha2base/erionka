// Builds the chart library used by the Reports dashboard: only the parts we use, split so that the 3D part loads on demand.
// Run after changing the versions in package.json:  npm run build:charts
import { build } from 'esbuild';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..'), out = `${root}/public/vendor/charts`;
rmSync(out, { recursive: true, force: true });
// echarts-gl imports files inside echarts and zrender without the .js that their packages now ask for.
const deep = { name: 'deep', setup: (b) => b.onResolve({ filter: /^(echarts|zrender)\/(lib|core|charts|components|renderers|features)/ }, (a) => {
  const p = `${root}/node_modules/${a.path}`;
  return { path: existsSync(`${p}.js`) ? `${p}.js` : p };
}) };
// claygl works out picture sizes with new Function(), which the site's script rule (CSP) rightly forbids. Its sums are only
// products of width, height, dpr and numbers, so this reads them instead.
const sums = `function tryConvertExpr(string) {
  var m = /^expr\\((.*)\\)$/.exec(string);
  if (!m) return;
  var parts = m[1].replace(/[\\[\\]\\s]/g, '').split(',');
  if (!parts.every(function (p) { return /^(width|height|dpr|[\\d.]+)([*/](width|height|dpr|[\\d.]+))*$/.test(p); })) throw new Error('Invalid expression.');
  return function (width, height, dpr) {
    var known = { width: width, height: height, dpr: dpr };
    var out = parts.map(function (p) { return p.split(/(?=[*/])/).reduce(function (n, t) { var k = t.replace(/^[*/]/, ''), v = k in known ? known[k] : Number(k); return t[0] === '/' ? n / v : n * v; }, 1); });
    return m[1].trim()[0] === '[' ? out : out[0];
  };
}
`;
const noEval = { name: 'no-eval', setup: (b) => b.onLoad({ filter: /claygl\/src\/createCompositor\.js$/ }, (a) => {
  const src = readFileSync(a.path, 'utf8'), from = src.indexOf('function tryConvertExpr'), to = src.indexOf('export default createCompositor');
  if (from < 0 || to < from) throw new Error('claygl changed: check tools/build-charts.mjs');
  return { contents: src.slice(0, from) + sums + src.slice(to), loader: 'js' };
}) };
await build({
  absWorkingDir: root, bundle: true, minify: true, splitting: true, format: 'esm', target: 'es2020', outdir: out, plugins: [deep, noEval], legalComments: 'none',
  chunkNames: 'core', banner: { js: '/* Apache ECharts, zrender, echarts-gl and claygl. Licences: NOTICE.txt in this folder */' },
  entryPoints: { charts: `${root}/tools/charts.mjs`, charts3d: `${root}/tools/charts3d.mjs` },
});
const lic = (p) => ['LICENSE', 'NOTICE'].filter((f) => existsSync(`${root}/node_modules/${p}/${f}`)).map((f) => `==== ${p} ${f} ====\n${readFileSync(`${root}/node_modules/${p}/${f}`, 'utf8')}`).join('\n');
writeFileSync(`${out}/NOTICE.txt`, ['echarts', 'zrender', 'echarts-gl', 'claygl'].map(lic).join('\n'));
