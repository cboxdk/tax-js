#!/usr/bin/env node
/**
 * Generates src/generated/*.ts from the Cbox Tax OpenAPI 3.1 document.
 *
 *   node scripts/generate.mjs            write the files
 *   node scripts/generate.mjs --check    exit 1 when the committed files are stale
 *
 * The spec is read from ../../openapi/cboxtax.json (the API repo layout), or from
 * CBOXTAX_SPEC / --spec=<path>. External `$ref`s to the published cadastre schema
 * (https://data.cboxtax.com/schema/<v>.json) resolve against schemas/cadastre-<v>.json
 * next to the spec, so generation never touches the network.
 *
 * Deliberately small and dependency-free: it understands the subset of JSON Schema
 * the Cbox Tax document uses, and fails loudly on anything it does not.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const check = args.includes('--check');
const specArg = args.find((a) => a.startsWith('--spec='))?.slice('--spec='.length);
const specPath = resolve(specArg ?? process.env.CBOXTAX_SPEC ?? join(root, '../../openapi/cboxtax.json'));

if (!existsSync(specPath)) {
  console.error(`Spec not found at ${specPath}. Pass --spec=<path> or set CBOXTAX_SPEC.`);
  process.exit(2);
}

const spec = JSON.parse(readFileSync(specPath, 'utf8'));
const externals = new Map();

function external(ref) {
  const match = /^https:\/\/data\.cboxtax\.com\/schema\/([\w.-]+)\.json#(.*)$/.exec(ref);
  if (!match) {
    throw new Error(`Unsupported external $ref: ${ref}`);
  }
  const [, version, pointer] = match;
  const file = join(dirname(specPath), 'schemas', `cadastre-${version}.json`);
  if (!externals.has(file)) {
    if (!existsSync(file)) {
      throw new Error(`External schema ${ref} needs ${file}, which does not exist.`);
    }
    externals.set(file, JSON.parse(readFileSync(file, 'utf8')));
  }
  return pointerGet(externals.get(file), pointer, ref);
}

function pointerGet(doc, pointer, ref) {
  let node = doc;
  for (const raw of pointer.replace(/^\//, '').split('/')) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    node = node?.[key];
  }
  if (node === undefined) {
    throw new Error(`Unresolvable $ref: ${ref}`);
  }
  return node;
}

const SCHEMA_PREFIX = '#/components/schemas/';

/** Schema names that would shadow a global type once exported. */
const RENAME = { Date: 'DateString', Error: 'ErrorEnvelope' };
const typeName = (name) => RENAME[name] ?? name;

/** Set to `S.` while writing operations.ts, which imports the schemas as `S`. */
let refPrefix = '';

function pascal(value) {
  return value.replace(/(^|[_\-.\s])(\w)/g, (_, __, c) => c.toUpperCase());
}

function doc(text, indent) {
  if (!text) {
    return '';
  }
  const lines = String(text).trim().replace(/\*\//g, '*\\/').split('\n');
  if (lines.length === 1) {
    return `${indent}/** ${lines[0]} */\n`;
  }
  return `${indent}/**\n${lines.map((l) => `${indent} *${l ? ` ${l}` : ''}`).join('\n')}\n${indent} */\n`;
}

function literal(value) {
  return value === null ? 'null' : JSON.stringify(value);
}

function union(parts) {
  const unique = [...new Set(parts)];
  return unique.length === 1 ? unique[0] : unique.map((p) => (/[&|]/.test(p) && !p.startsWith('{') ? `(${p})` : p)).join(' | ');
}

function propKey(name) {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

/** The TypeScript for a schema node. `indent` is the indentation of the line it sits on. */
function ts(schema, indent = '') {
  if (schema === true || schema === undefined) {
    return 'unknown';
  }
  if (schema.$ref) {
    if (schema.$ref.startsWith(SCHEMA_PREFIX)) {
      const name = schema.$ref.slice(SCHEMA_PREFIX.length);
      return name === 'ListEnvelope' ? 'ListEnvelope' : `${refPrefix}${typeName(name)}`;
    }
    if (schema.$ref.startsWith('#')) {
      throw new Error(`Unsupported local $ref: ${schema.$ref}`);
    }
    return ts(external(schema.$ref), indent);
  }
  if ('const' in schema) {
    return literal(schema.const);
  }
  if (Array.isArray(schema.enum)) {
    return union(schema.enum.map(literal));
  }
  if (schema.oneOf || schema.anyOf) {
    return union((schema.oneOf ?? schema.anyOf).map((s) => ts(s, indent)));
  }
  if (schema.allOf) {
    const [first, ...rest] = schema.allOf;
    if (first.$ref === `${SCHEMA_PREFIX}ListEnvelope`) {
      const extra = rest.reduce((acc, s) => mergeObject(acc, s), { properties: {}, required: [] });
      const item = extra.properties.data?.items ? ts(extra.properties.data.items, indent) : 'unknown';
      delete extra.properties.data;
      const others = Object.keys(extra.properties).length > 0 ? ` & ${object(extra, indent)}` : '';
      return `ListEnvelope<${item}>${others}`;
    }
    // An allOf of a named schema plus inline additions: an intersection, where an
    // inline part that only narrows (`required`, a `const`) still reads correctly.
    return schema.allOf.map((s) => {
      const t = ts(s.properties || s.required ? { type: 'object', ...s } : s, indent);
      return t.includes('|') ? `(${t})` : t;
    }).join(' & ');
  }

  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : schema.properties ? ['object'] : [];
  if (types.length === 0) {
    return 'unknown';
  }
  return union(types.map((type) => {
    switch (type) {
      case 'string':
        return schema.format === 'binary' ? 'Blob' : 'string';
      case 'integer':
      case 'number':
        return 'number';
      case 'boolean':
        return 'boolean';
      case 'null':
        return 'null';
      case 'array': {
        const item = schema.items ? ts(schema.items, indent) : 'unknown';
        return /[|&]/.test(item) && !item.startsWith('{') ? `Array<${item}>` : `${item}[]`;
      }
      case 'object':
        return object(schema, indent);
      default:
        throw new Error(`Unsupported type: ${type}`);
    }
  }));
}

function mergeObject(acc, s) {
  return {
    properties: { ...acc.properties, ...(s.properties ?? {}) },
    required: [...acc.required, ...(s.required ?? [])],
  };
}

function object(schema, indent) {
  const props = schema.properties ?? {};
  const required = new Set(schema.required ?? []);
  const names = Object.keys(props);
  const additional = schema.additionalProperties;

  if (names.length === 0) {
    if (additional && additional !== true) {
      return `{ [key: string]: ${ts(additional, indent)} }`;
    }
    return 'Record<string, unknown>';
  }

  const inner = `${indent}  `;
  let out = '{\n';
  for (const name of names) {
    const prop = props[name];
    out += doc(prop.description, inner);
    out += `${inner}${propKey(name)}${required.has(name) ? '' : '?'}: ${ts(prop, inner)};\n`;
  }
  if (additional && additional !== true) {
    out += `${inner}[key: string]: ${ts(additional, inner)};\n`;
  }
  return `${out}${indent}}`;
}

// ---------------------------------------------------------------- schemas.ts

const header = `// Generated by scripts/generate.mjs from the Cbox Tax API ${spec.info.version}. Do not edit;
// run \`npm run generate\` after the spec changes.
/* eslint-disable */
`;

let schemas = `${header}
/** The API version these types were generated from. */
export const API_VERSION = ${JSON.stringify(spec.info.version)};

/** A page of objects, newest first. Follow it with \`starting_after\` = the last id. */
export interface ListEnvelope<T = unknown> {
  object: 'list';
  url: string;
  has_more: boolean;
  data: T[];
}
`;

for (const [name, schema] of Object.entries(spec.components.schemas)) {
  if (name === 'ListEnvelope') {
    continue;
  }
  schemas += `\n${doc(schema.description, '')}`;
  const body = ts(schema, '');
  const isPlainObject = body.startsWith('{') && body.endsWith('}') && !schema.oneOf && !schema.allOf && !(Array.isArray(schema.type) && schema.type.includes('null'));
  schemas += isPlainObject ? `export interface ${typeName(name)} ${body}\n` : `export type ${typeName(name)} = ${body};\n`;
}

// ------------------------------------------------------------- operations.ts

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function parameter(p) {
  if (p.$ref) {
    const name = p.$ref.replace('#/components/parameters/', '');
    const found = spec.components.parameters[name];
    if (!found) {
      throw new Error(`Unknown parameter ${p.$ref}`);
    }
    return found;
  }
  return p;
}

function successResponse(op) {
  for (const status of ['200', '201', '202']) {
    const content = op.responses?.[status]?.content;
    if (content) {
      return content['application/json']?.schema;
    }
  }
  return undefined;
}

const operations = [];
const seen = new Set();
for (const [path, item] of Object.entries(spec.paths)) {
  for (const method of METHODS) {
    const op = item[method];
    if (!op) {
      continue;
    }
    if (!op.operationId || seen.has(op.operationId)) {
      throw new Error(`Missing or duplicate operationId at ${method.toUpperCase()} ${path}`);
    }
    seen.add(op.operationId);
    const params = [...(item.parameters ?? []), ...(op.parameters ?? [])].map(parameter);
    const content = op.requestBody?.content ?? {};
    const bodyKind = content['application/json'] ? 'json' : content['multipart/form-data'] ? 'multipart' : 'none';
    operations.push({
      id: op.operationId,
      method: method.toUpperCase(),
      path,
      summary: op.summary,
      scope: op['x-scope'] ?? null,
      pathParams: params.filter((p) => p.in === 'path'),
      queryParams: params.filter((p) => p.in === 'query'),
      bodyKind,
      bodyRequired: op.requestBody?.required === true,
      body: content['application/json']?.schema ?? content['multipart/form-data']?.schema,
      response: successResponse(op),
      paginated: params.some((p) => p.in === 'query' && p.name === 'starting_after'),
    });
  }
}

let ops = `${header}
import type * as S from './schemas.js';
import type { ListEnvelope } from './schemas.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface OperationSpec {
  readonly method: HttpMethod;
  readonly path: string;
  readonly pathParams: readonly string[];
  readonly queryParams: readonly string[];
  readonly body: 'json' | 'multipart' | 'none';
  readonly paginated: boolean;
  readonly scope: string | null;
}

/** Every operation in the spec, by operationId. */
export const operations = {
`;
for (const o of operations) {
  ops += `  ${o.id}: { method: '${o.method}', path: '${o.path}', pathParams: ${JSON.stringify(o.pathParams.map((p) => p.name))}, queryParams: ${JSON.stringify(o.queryParams.map((p) => p.name))}, body: '${o.bodyKind}', paginated: ${o.paginated}, scope: ${o.scope === null ? 'null' : `'${o.scope}'`} },\n`;
}
ops += `} as const satisfies Record<string, OperationSpec>;

export type OperationId = keyof typeof operations;
`;

// Named request/response/query types, so resources and callers share one name.
refPrefix = 'S.';
const qualified = (t) => t;

let types = '';
let map = '\n/** The shapes of every operation. */\nexport interface OperationTypes {\n';
for (const o of operations) {
  const base = pascal(o.id);
  let query = 'never';
  if (o.queryParams.length > 0) {
    const obj = {
      type: 'object',
      required: o.queryParams.filter((p) => p.required).map((p) => p.name),
      properties: Object.fromEntries(o.queryParams.map((p) => [p.name, { ...p.schema, description: p.description ?? p.schema?.description }])),
    };
    types += `\n/** Query parameters for \`${o.id}\`. */\nexport interface ${base}Query ${qualified(ts(obj, ''))}\n`;
    query = `${base}Query`;
  }

  let body = 'never';
  if (o.body) {
    if (o.body.$ref?.startsWith(SCHEMA_PREFIX)) {
      body = `S.${typeName(o.body.$ref.slice(SCHEMA_PREFIX.length))}`;
    } else {
      const t = qualified(ts(o.body, ''));
      types += `\n/** Request body for \`${o.id}\`. */\n${t.startsWith('{') ? `export interface ${base}Body ${t}` : `export type ${base}Body = ${t};`}\n`;
      body = `${base}Body`;
    }
  }

  let response = 'unknown';
  if (o.response) {
    if (o.response.$ref?.startsWith(SCHEMA_PREFIX)) {
      response = `S.${typeName(o.response.$ref.slice(SCHEMA_PREFIX.length))}`;
    } else if (o.response.type === 'object' && !o.response.properties) {
      response = 'Record<string, unknown>';
    } else {
      types += `\n/** Response of \`${o.id}\`. */\nexport type ${base}Response = ${qualified(ts(o.response, ''))};\n`;
      response = `${base}Response`;
    }
  }

  const pathParams = o.pathParams.length > 0 ? `{ ${o.pathParams.map((p) => `${p.name}: string`).join('; ')} }` : 'never';
  map += `  ${o.id}: { pathParams: ${pathParams}; query: ${query}; body: ${body}; response: ${response} };\n`;
}
map += '}\n';
ops += types + map;

// ---------------------------------------------------------------------- write

const outDir = join(root, 'src/generated');
const files = {
  [join(outDir, 'schemas.ts')]: schemas,
  [join(outDir, 'operations.ts')]: ops,
};

if (check) {
  const stale = Object.entries(files).filter(([file, content]) => !existsSync(file) || readFileSync(file, 'utf8') !== content);
  if (stale.length > 0) {
    console.error(`Generated types are stale against ${specPath}:\n${stale.map(([f]) => `  ${f}`).join('\n')}\nRun \`npm run generate\`.`);
    process.exit(1);
  }
  console.log(`Generated types match ${specPath} (${operations.length} operations).`);
} else {
  mkdirSync(outDir, { recursive: true });
  for (const [file, content] of Object.entries(files)) {
    writeFileSync(file, content);
  }
  console.log(`Wrote src/generated from ${specPath} (${operations.length} operations).`);
}
