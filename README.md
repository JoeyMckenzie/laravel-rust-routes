# laravel-rust-routes

Typed, [Wayfinder](https://github.com/laravel/wayfinder)-style route helpers for Laravel for Rust + Inertia React apps.

It asks the app for its route table (`cargo run -- route:list --json`) and writes `resources/js/routes.ts`, with one helper per route, nested by handler module:

```ts
import { workspaces } from '@/routes';

router.visit(workspaces.channels.show({ workspace: 'acme', channel: 7 }));
// { url: '/workspaces/acme/channels/7', method: 'get' }
```

This replaces the `scripts/generate-routes.ts` copied across Laravel for Rust projects and the `setting-up-laravel-rust-baseline` skill, and their CI staleness step. With the default config it writes the same file those copies do, which `test/fixtures` checks against laravel-rust-converse-demo.

## Use

```sh
npm install --save-dev github:JoeyMckenzie/laravel-rust-routes   # or laravel-rust-routes once published
```

```json
{
    "scripts": {
        "routes:generate": "laravel-rust-routes generate",
        "routes:check": "laravel-rust-routes check"
    }
}
```

- `laravel-rust-routes generate` writes the helpers and runs the formatter on them.
- `laravel-rust-routes check` exits 1 when the committed file differs from what `generate` would write. In GitHub Actions it prints an `::error::` annotation. It writes its candidate next to the output (`routes.check-<pid>.ts`) so the formatter applies the project's settings, then deletes it.

Both take `--config <file>` and `--routes <file|->`, which reads a saved `route:list --json` table instead of running the command.

## Config

`laravel-rust-routes.config.json` in the project root is optional. Every key has a default, and unknown keys are an error.

| Key        | Default                                                     | What it does                                                                                                                                                    |
| ---------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `command`  | `["cargo", "run", "--quiet", "--", "route:list", "--json"]` | Prints the route table as JSON.                                                                                                                                 |
| `env`      | `{ "APP_ENV": "local" }`                                    | Added to the command's environment, so a `.env` saying `e2e` doesn't register the fixture routes.                                                               |
| `handlers` | `"app::http::handlers"`                                     | Only handlers under this module get helpers, named by their path below it. Framework handlers and closures are skipped.                                         |
| `naming`   | `"camel"`                                                   | `camel` turns `password_reset_links::create` into `passwordResetLinks.create`. `snake` keeps the Rust names.                                                    |
| `exclude`  | `["/e2e/**"]`                                               | URI globs to leave out. `*` matches one segment and `**` matches any number, including none. Setting this replaces the default, so keep `/e2e/**` in your list. |
| `output`   | `"resources/js/routes.ts"`                                  | The generated file.                                                                                                                                             |
| `format`   | `null`                                                      | Formatter run on the file, with its path appended, such as `["vp", "fmt"]`.                                                                                     |

The current projects need only:

```json
{ "format": ["vp", "fmt"] }
```

Two routes that would get the same helper name, such as one handler on two URIs, are an error instead of one silently replacing the other.

## Migrating a project

1. `npm install --save-dev` this package and add `laravel-rust-routes.config.json` with `{ "format": ["vp", "fmt"] }`.
2. Set `routes:generate` to `laravel-rust-routes generate` (keep `predev:vite` calling it), and add `routes:check`.
3. In CI's "Route helpers" job, replace the `npm run routes:generate` + `git diff --exit-code` step with `npm run routes:check`.
4. Delete `scripts/generate-routes.ts` and `scripts/generate-routes.test.ts`. If `vite.config.ts` `test.include` only matched them under `scripts/`, drop that pattern.
5. Run `npm run routes:check`. It passes without regenerating anything.

## Why ask the app instead of scanning Rust source

The helpers come from the app's own route table, as all the copies already did. Parsing `src/routes/*.rs` would have to reimplement the router:

- `resource!(workspaces::channels::messages::{store, update, destroy})` derives `/workspaces/{workspace}/channels/{channel}/messages/{message}` and its parameter names inside the framework. `.single()`, `.shallow()`, and `.parameters()` change those URIs, and `.prefix()` and `.group()` nest.
- Routes are registered conditionally (`if config.app.env == "e2e" { routing.web(routes::e2e::routes) }`) and named through `use` imports, so the module path in the source isn't the handler's path.

`route:list --json` reports the result of all of that, so it can't drift from what the server serves. The costs are that it compiles the app (the CI job already does), and the handler path comes from the framework's view of the function, which is Rust's `type_name`. That path is stable in practice, but Rust documents it as best effort, and closures show up as `…::{{closure}}` and get no helper. If that ever bites, the fix belongs in the framework (a route name in `route:list`), not in a source parser.

## Develop

```sh
npm ci             # npm 10's `npm install` crashes on vitest 5's peers; ci and npm 11 work
npm test           # unit tests and fixture reproduction (uses oxfmt 0.79.0, the version vite-plus 1.8.0 bundles)
npm run types:check
npm run lint       # oxlint 1.94.0, the version vite-plus 1.8.0 bundles
npm run fmt:check
npm run build
```

To refresh a fixture, run `cargo run --quiet -- route:list --json` (and again with `APP_ENV=e2e`) in the project and copy its output and `resources/js/routes.ts` into `test/fixtures/<project>/`.
