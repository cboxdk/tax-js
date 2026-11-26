#!/usr/bin/env node
/**
 * Downloads the published OpenAPI document (and the cadastre schema it references)
 * into ./spec, for `generate.mjs --spec=spec/cboxtax.json` outside the API repo.
 *
 *   node scripts/fetch-spec.mjs [https://api.cboxtax.com]
 */
import { mkdirSync, writeFileSync } from 'node:fs';

const base = (process.argv[2] ?? 'https://api.cboxtax.com').replace(/\/+$/, '');

async function get(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`);
  }
  return response.text();
}

mkdirSync('spec/schemas', { recursive: true });
const spec = await get(`${base}/v1/openapi.json`);
writeFileSync('spec/cboxtax.json', spec);

const externals = new Map([...spec.matchAll(/https:\/\/data\.cboxtax\.com\/schema\/([\w.-]+)\.json/g)].map((m) => [m[0], m[1]]));
for (const [url, version] of externals) {
  writeFileSync(`spec/schemas/cadastre-${version}.json`, await get(url));
}
console.log('Wrote spec/cboxtax.json');
