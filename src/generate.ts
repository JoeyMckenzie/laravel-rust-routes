import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, parse, relative, resolve } from 'node:path';

import { defaultRenderOptions, render, type RenderOptions, type Route } from './render.ts';

export interface Config extends RenderOptions {
    /**
     * Command that prints the app's route table as JSON, run from the project root.
     */
    command: string[];
    /**
     * Environment added to `command`'s. `APP_ENV=local` keeps routes registered only under other environments out.
     */
    env: Record<string, string>;
    /**
     * Generated file, relative to the project root.
     */
    output: string;
    /**
     * Formatter run on the generated file, with its path appended, such as `["vp", "fmt"]`; `null` writes it as is.
     */
    format: string[] | null;
}

export const configFile = 'laravel-rust-routes.config.json';

export const defaultConfig: Config = {
    ...defaultRenderOptions,
    command: ['cargo', 'run', '--quiet', '--', 'route:list', '--json'],
    env: { APP_ENV: 'local' },
    output: 'resources/js/routes.ts',
    format: null,
};

/**
 * Reads `laravel-rust-routes.config.json` from `root` (or `file`, which must exist) over the defaults.
 */
export function loadConfig(root: string, file?: string): Config {
    const path = resolve(root, file ?? configFile);
    if (!file && !existsSync(path)) {
        return defaultConfig;
    }

    const overrides = JSON.parse(readFileSync(path, 'utf8')) as Partial<Config>;
    const unknown = Object.keys(overrides).filter((key) => key !== '$schema' && !(key in defaultConfig));
    if (unknown.length) {
        throw new Error(`${relative(root, path)}: unknown option ${unknown.join(', ')}.`);
    }
    delete (overrides as { $schema?: string }).$schema;

    return { ...defaultConfig, ...overrides };
}

/**
 * Runs the configured command and parses its route table.
 */
export function listRoutes(root: string, config: Config): Route[] {
    const [command, ...args] = config.command;
    const json = execFileSync(command, args, {
        cwd: root,
        env: { ...process.env, ...config.env },
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'inherit'],
    });

    return JSON.parse(json) as Route[];
}

/**
 * Writes the helpers to the configured output and returns its path.
 */
export function generate(root: string, config: Config, routes: Route[]): string {
    const output = resolve(root, config.output);
    build(root, config, routes, output);

    return output;
}

/**
 * Whether the committed helpers match what `generate` would write now.
 */
export function check(root: string, config: Config, routes: Route[]): boolean {
    const output = resolve(root, config.output);
    // Next to the output, so the formatter applies the same project settings to it.
    const { dir, name, ext } = parse(output);
    const candidate = join(dir, `${name}.check-${process.pid}${ext}`);
    try {
        const expected = build(root, config, routes, candidate);
        return existsSync(output) && readFileSync(output, 'utf8') === expected;
    } finally {
        rmSync(candidate, { force: true });
    }
}

function build(root: string, config: Config, routes: Route[], file: string): string {
    if (!existsSync(dirname(file))) {
        throw new Error(`${relative(root, dirname(file))} does not exist.`);
    }
    writeFileSync(file, render(routes, config));
    if (config.format) {
        const [command, ...args] = config.format;
        execFileSync(command, [...args, relative(root, file)], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
    }

    return readFileSync(file, 'utf8');
}
