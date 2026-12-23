import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SourceTextModule } from 'node:vm';
import { gzipSync } from 'node:zlib';

type Size = [ bytes: number, gzip: number ];
type Chunk = { size: Size, statics: string[], dynamics: string[] };

// Measures tsbuild's minified dist as shipped. The static import graph of the root entry is what a page
// must load before its first request; import() targets (and their imports) load lazily.
const dist = new URL('../../dist/', import.meta.url);
const root = 'transportr.js';
const subpaths = { './dom': 'dom.js', './stream': 'stream.js' };
const budget = 12000;
const lazyExternals = new Set(['jsdom']);

const files = new Map<string, Chunk>();
const measure = (data: Uint8Array): Size => [ data.byteLength, gzipSync(data, { level: 9 }).byteLength ];
const inspected = (file: string): Chunk => {
	const info = files.get(file);
	assert(info, `Uninspected output: ${file}`);
	return info;
};
const sum = (graph: Iterable<string>): Size => [ ...graph ].reduce<Size>(([ bytes, gzip ], file) => {
	const { size } = inspected(file);
	return [ bytes + size[0], gzip + size[1] ];
}, [ 0, 0 ]);
const chunk = (from: string, specifier: string): string => {
	assert(specifier.startsWith('./'), `Unmeasured external import in ${from}: ${specifier}`);
	return specifier.slice(2);
};

async function inspect(file: string): Promise<Chunk> {
	if (!files.has(file)) {
		const source = await readFile(new URL(file, dist), 'utf8');
		assert(source.length, `Empty output: ${file}`);
		const statics = new SourceTextModule(source).moduleRequests.map(({ specifier }) => chunk(file, specifier));
		const dynamics = Array.from(source.matchAll(/\bimport\(\s*(["'])([^"']+)\1\s*\)/g), ([ , , specifier = '' ]) => specifier)
			.filter(specifier => !lazyExternals.has(specifier))
			.map(specifier => chunk(file, specifier));
		files.set(file, { size: measure(Buffer.from(source)), statics, dynamics });
	}

	return inspected(file);
}

async function closure(file: string, lazy: boolean, seen = new Set<string>()): Promise<Set<string>> {
	if (seen.has(file)) { return seen }
	seen.add(file);
	const { statics, dynamics } = await inspect(file);
	for (const next of lazy ? [ ...statics, ...dynamics ] : statics) { await closure(next, lazy, seen) }

	return seen;
}

const initial = await closure(root, false);
const reachable = await closure(root, true);
const groups: Record<'initial' | 'optional' | 'total', Size> = { initial: [ 0, 0 ], optional: [ 0, 0 ], total: [ 0, 0 ] };
console.log('minified bytes / gzip-9 bytes');
for (const file of reachable) {
	const group = initial.has(file) ? 'initial' : 'optional';
	const { size } = inspected(file);
	for (const total of [ groups[group], groups.total ]) {
		total[0] += size[0];
		total[1] += size[1];
	}
	console.log(`dist/${file} (${group}): ${size.join(' / ')}`);
}
for (const [ group, total ] of Object.entries(groups)) {
	console.log(`root ${group}: ${total.join(' / ')}`);
}

// Subpath entries: their own static graph, and what they add once the root's initial graph is loaded.
for (const [ subpath, file ] of Object.entries(subpaths)) {
	const graph = await closure(file, false);
	const added = [ ...graph ].filter(dependency => !initial.has(dependency));
	console.log(`${subpath} initial: ${sum(graph).join(' / ')} (beyond root initial: ${sum(added).join(' / ')})`);
}

for (const file of [ root, ...Object.values(subpaths) ]) {
	const iife = await readFile(new URL(`iife/${file}`, dist));
	assert(iife.length, `Empty distributed IIFE: ${file}`);
	console.log(`dist/iife/${file} (separate): ${measure(iife).join(' / ')}`);
}
if (groups.initial[1] > budget) {
	console.error(`FAIL: initial graph exceeds ${budget} gzip bytes by ${groups.initial[1] - budget}`);
	process.exitCode = 1;
}
