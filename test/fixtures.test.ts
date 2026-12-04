// Each fixture is a project's real `route:list --json` output (captured with its default APP_ENV and with
// APP_ENV=e2e) next to the resources/js/routes.ts that project committed, formatted the way it formats it.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { check, generate, loadConfig } from '../src/generate.ts';
import type { Route } from '../src/render.ts';

const fixtures = join(import.meta.dirname, 'fixtures');
const cli = join(import.meta.dirname, '../src/cli.ts');
const roots: string[] = [];

function project(name: string): string {
    const root = mkdtempSync(join(tmpdir(), `laravel-rust-routes-${name}-`));
    cpSync(join(fixtures, name), root, { recursive: true });
    roots.push(root);
    return root;
}

function table(root: string, file: string): Route[] {
    return JSON.parse(readFileSync(join(root, file), 'utf8')) as Route[];
}

afterEach(() => {
    for (const root of roots.splice(0)) {
        rmSync(root, { recursive: true });
    }
});

describe.each(readdirSync(fixtures))('%s', (name) => {
    it('reproduces the committed helpers with the default config', () => {
        const root = project(name);
        const output = join(root, 'resources/js/routes.ts');
        const committed = readFileSync(output, 'utf8');
        rmSync(output);

        generate(root, loadConfig(root), table(root, 'routes.json'));

        expect(readFileSync(output, 'utf8')).toBe(committed);
    });

    it('leaves the e2e fixture routes out even when the app registers them', () => {
        const root = project(name);
        const e2e = table(root, 'routes.e2e.json');
        expect(e2e.some((route) => route.uri.startsWith('/e2e/'))).toBe(true);

        expect(check(root, loadConfig(root), e2e)).toBe(true);
    });
});

describe('cli', () => {
    const run = (root: string, ...args: string[]) =>
        spawnSync(process.execPath, [cli, ...args], {
            cwd: root,
            encoding: 'utf8',
            env: { ...process.env, GITHUB_ACTIONS: '' },
        });

    it('check fails on stale helpers until generate rewrites them', () => {
        const root = project('converse');
        const output = join(root, 'resources/js/routes.ts');
        writeFileSync(output, readFileSync(output, 'utf8').replace("method: 'delete'", "method: 'post'"));

        const stale = run(root, 'check', '--routes', 'routes.json');
        expect(stale.status).toBe(1);
        expect(stale.stderr).toContain('resources/js/routes.ts is stale');

        expect(run(root, 'generate', '--routes', 'routes.json').status).toBe(0);
        const fresh = run(root, 'check', '--routes', 'routes.json');
        expect(fresh.stdout).toContain('up to date');
        expect(fresh.status).toBe(0);
        expect(readdirSync(join(root, 'resources/js'))).toEqual(['routes.ts']);
    });

    it('runs the configured command for the route table, with its env', () => {
        const root = project('converse');
        // Stands in for `cargo run -- route:list --json`: prints the e2e table only when APP_ENV is e2e.
        const script = `const fs = require('node:fs'); process.stdout.write(fs.readFileSync(process.env.APP_ENV === 'e2e' ? 'routes.e2e.json' : 'routes.json'))`;
        // With exclusion off, only the env keeps the e2e routes out.
        const configure = (env: string) =>
            writeFileSync(
                join(root, 'laravel-rust-routes.config.json'),
                JSON.stringify({
                    format: ['oxfmt'],
                    exclude: [],
                    command: [process.execPath, '-e', script],
                    env: { APP_ENV: env },
                }),
            );

        configure('local');
        expect(run(root, 'check').status).toBe(0);

        configure('e2e');
        expect(run(root, 'check').status).toBe(1);
    });

    it('rejects unknown config options', () => {
        const root = project('converse');
        writeFileSync(join(root, 'laravel-rust-routes.config.json'), JSON.stringify({ outfile: 'routes.ts' }));

        const result = run(root, 'generate', '--routes', 'routes.json');
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('unknown option outfile');
    });
});
