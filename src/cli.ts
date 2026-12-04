#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { parseArgs } from 'node:util';

import { check, generate, listRoutes, loadConfig } from './generate.ts';
import type { Route } from './render.ts';

const usage = `Usage: laravel-rust-routes <generate|check> [options]

  generate          Write typed route helpers from the app's route table.
  check             Exit 1 when the committed helpers differ from what generate would write.

Options:
  --config <file>   Config file (default: laravel-rust-routes.config.json when present).
  --routes <file>   Read the route table from a JSON file, or - for stdin, instead of running the command.
  -h, --help        Show this help.`;

try {
    const { positionals, values } = parseArgs({
        allowPositionals: true,
        options: {
            config: { type: 'string' },
            routes: { type: 'string' },
            help: { type: 'boolean', short: 'h' },
        },
    });
    const [command] = positionals;

    if (values.help || positionals.length !== 1 || (command !== 'generate' && command !== 'check')) {
        console.log(usage);
        process.exit(values.help ? 0 : 1);
    }

    const root = process.cwd();
    const config = loadConfig(root, values.config);
    const routes = values.routes
        ? (JSON.parse(readFileSync(values.routes === '-' ? 0 : values.routes, 'utf8')) as Route[])
        : listRoutes(root, config);

    if (command === 'generate') {
        console.log(`Wrote ${relative(root, generate(root, config, routes))}.`);
    } else if (!check(root, config, routes)) {
        const annotation = process.env.GITHUB_ACTIONS ? '::error::' : '';
        console.error(`${annotation}${config.output} is stale. Run \`laravel-rust-routes generate\` and commit the result.`);
        process.exit(1);
    } else {
        console.log(`${config.output} is up to date.`);
    }
} catch (error) {
    console.error(`laravel-rust-routes: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
}
