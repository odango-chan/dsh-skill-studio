// Verify that the installed Bundle loads this TypeScript build, not a POC module.
import { readFile } from 'node:fs/promises';

const clientUrl = new URL('../lib/client.js', import.meta.url);
const client = await readFile(clientUrl, 'utf8');
const id = '@odango-chan/dsh-skill-studio';
const expected = `window.__ModuleLoader__.load({ id: ${JSON.stringify(id)}, factory(require) {`;
if (!client.startsWith(expected)) {
  throw new Error('lib/client.js is not wrapped in the expected DSH module envelope');
}
if (!client.includes('module.exports = __toCommonJS(index_exports)')) {
  throw new Error('lib/client.js does not export the plugin module object');
}
if (client.includes('skill-studio-poc')) {
  throw new Error('lib/client.js still references the POC package');
}
const host = await readFile(new URL('../lib/host.js', import.meta.url), 'utf8');
if (!host.includes('export {') || !host.includes('apply')) {
  throw new Error('lib/host.js does not export a Cordis plugin');
}
console.log(`client envelope OK (${client.length} bytes), host OK (${host.length} bytes), id=${id}`);
