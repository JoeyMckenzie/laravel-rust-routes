import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { render, type RenderOptions, type Route } from '../src/render.ts';

const routes: Route[] = [
    {
        methods: ['HEAD', 'GET'],
        uri: '/workspaces/{workspace}/channels/{channel}',
        handler: 'app::http::handlers::workspaces::channels::show',
    },
    {
        methods: ['POST'],
        uri: '/workspaces/{workspace}/channels/{channel}/messages',
        handler: 'app::http::handlers::workspaces::channels::messages::store',
    },
    { methods: ['GET', 'HEAD'], uri: '/forgot-password', handler: 'app::http::handlers::password_reset_links::create' },
    { methods: ['DELETE'], uri: '/logout', handler: 'app::http::handlers::sessions::destroy' },
    { methods: ['POST'], uri: '/e2e/database', handler: 'app::http::handlers::e2e::database::store' },
    { methods: ['GET', 'HEAD'], uri: '/up', handler: 'laravel::health::show' },
];

interface Helpers {
    [name: string]: Helpers & ((params?: Record<string, string | number>) => { url: string; method: string });
}

// Vitest only loads modules under the project root, so the generated files go in node_modules rather than /tmp.
const directory = mkdtempSync(join(import.meta.dirname, '../node_modules/.routes-test-'));
let count = 0;

// Imports the generated source as a real module, so the tests check what callers get rather than the text.
async function load(input: Route[], options?: Partial<RenderOptions>): Promise<Helpers> {
    const file = join(directory, `routes-${count++}.ts`);
    writeFileSync(file, render(input, options));
    return (await import(/* @vite-ignore */ file)) as Helpers;
}

afterAll(() => rmSync(directory, { recursive: true }));

describe('route helper generator', () => {
    let helpers: Helpers;
    beforeAll(async () => {
        helpers = await load(routes);
    });

    it('nests helpers by handler module, leaving out non-app handlers and e2e fixtures', () => {
        expect(Object.keys(helpers).sort()).toEqual(['passwordResetLinks', 'sessions', 'workspaces']);
        expect(helpers.passwordResetLinks.create()).toEqual({ url: '/forgot-password', method: 'get' });
        expect(helpers.workspaces.channels.messages.store({ workspace: 'acme', channel: 7 })).toEqual({
            url: '/workspaces/acme/channels/7/messages',
            method: 'post',
        });
    });

    it('uses the non-HEAD method in lowercase', () => {
        expect(helpers.sessions.destroy().method).toBe('delete');
        expect(helpers.workspaces.channels.show({ workspace: 'acme', channel: 1 }).method).toBe('get');
    });

    it('fills each parameter by name and percent-encodes it', () => {
        expect(helpers.workspaces.channels.show({ channel: 'a/b?c', workspace: 'r&d team' }).url).toBe(
            '/workspaces/r%26d%20team/channels/a%2Fb%3Fc',
        );
    });

    it('declares Param only when a route takes parameters', () => {
        expect(render(routes)).toContain('type Param');
        expect(render(routes.filter((route) => !route.uri.includes('{')))).not.toContain('type Param');
    });
});

describe('options', () => {
    it('reads handlers from another module path, with or without trailing colons', async () => {
        const api = [{ methods: ['GET'], uri: '/api/users', handler: 'app::api::user_accounts::index' }, ...routes];
        for (const handlers of ['app::api', 'app::api::']) {
            expect(Object.keys(await load(api, { handlers }))).toEqual(['userAccounts']);
        }
    });

    it('keeps snake_case names when asked', async () => {
        expect(Object.keys(await load(routes, { naming: 'snake' })).sort()).toEqual([
            'password_reset_links',
            'sessions',
            'workspaces',
        ]);
    });

    it('excludes by URI glob: * is one segment, ** is any number, and replacing the list drops /e2e', async () => {
        const uris = (exclude: string[]) =>
            render(routes, { exclude })
                .match(/url: `[^`]*`/g)!
                .map((url) => url.slice(6, -1))
                .sort();

        expect(uris([])).toContain('/e2e/database');
        expect(uris(['/workspaces/*'])).toContain(
            '/workspaces/${encodeURIComponent(workspace)}/channels/${encodeURIComponent(channel)}',
        );
        expect(uris(['/workspaces/**'])).toEqual(['/e2e/database', '/forgot-password', '/logout']);
        expect(uris(['/workspaces/*/channels/*'])).not.toContain(
            '/workspaces/${encodeURIComponent(workspace)}/channels/${encodeURIComponent(channel)}',
        );
        expect(uris(['/e2e'])).toContain('/e2e/database');
    });

    it('refuses two routes that would share a helper instead of dropping one', () => {
        const duplicate = { methods: ['GET'], uri: '/sign-out', handler: 'app::http::handlers::sessions::destroy' };
        expect(() => render([...routes, duplicate])).toThrow('/sign-out');
        const shadow = { methods: ['GET'], uri: '/x', handler: 'app::http::handlers::sessions::destroy::confirm' };
        expect(() => render([...routes, shadow])).toThrow('/x');
    });
});
