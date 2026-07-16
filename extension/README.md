# Job Tracker extension

Chrome MV3 extension (built with [WXT](https://wxt.dev)) that scrapes a job
posting from the current tab and saves it via the `createJobPosting` GraphQL
mutation.

This project is **deliberately standalone**: its own `package.json`, its own
lockfile and `node_modules`, its own build. It is not a pnpm workspace member,
not in the Nx graph (`/.nxignore`), and not part of the Vercel build
(`/.vercelignore`). It talks to the same API purely over HTTP.

```bash
cd extension
pnpm install
pnpm build        # production -> .output/chrome-mv3
pnpm build:dev    # development -> .output/chrome-mv3-dev
pnpm test
pnpm compile      # typecheck
```

## Configuration

Per-environment, build-time, never hardcoded. See `.env.development` and
`.env.production`:

| Variable               | Meaning                                                     |
| ---------------------- | ----------------------------------------------------------- |
| `WXT_API_URL`          | API origin. The extension POSTs to `${WXT_API_URL}/graphql`. |
| `WXT_WEB_APP_ORIGINS`  | Comma-separated web-app origins allowed to push us a token.  |

Both feed the runtime code *and* the generated manifest (`host_permissions`,
`externally_connectable`), so they cannot drift apart.

> **`.env.production` currently holds placeholders** (`*.example.invalid`). The
> real production origins are not committed anywhere in this repo — the Angular
> app gets its API URL from the `API_URL` env var at Vercel build time. Set the
> real values before shipping, or override at build time:
>
> ```bash
> WXT_API_URL=https://api.real.com WXT_WEB_APP_ORIGINS=https://app.real.com pnpm build
> ```

## The extension key / stable ID

**Extension ID: `aapedangcmjncpmgnljcifckemjfeeef`**

The web app allowlists this ID in order to push the extension a Firebase ID
token, so the ID must not change between reloads. Chrome derives the ID from
the `key` field in the manifest when one is present (otherwise it derives it
from the install path, which changes). So `wxt.config.ts` pins the **public**
key in `EXTENSION_PUBLIC_KEY`.

- `extension/key.pem` is the **private** key. It is gitignored (`*.pem`) and
  **must never be committed**. Nothing in the normal dev loop needs it —
  load-unpacked works off the manifest's public `key` alone. It is only needed
  to pack a `.crx` yourself (`chrome://extensions` → "Pack extension").
- Because the private key is not committed, the copy in a given working tree is
  disposable. **Regenerating it produces a different ID**, which then has to be
  updated in the web app allowlist and in `EXTENSION_ORIGINS`. If you need a
  durable one, store `key.pem` in a password manager / secret store.

Regenerate the keypair and re-derive everything:

```bash
cd extension

# 1. private key (gitignored)
openssl genrsa -out key.pem 2048

# 2. public key -> paste into EXTENSION_PUBLIC_KEY in wxt.config.ts
openssl rsa -in key.pem -pubout -outform DER | openssl base64 -A

# 3. derive the extension ID (sha256 of the DER public key, first 16 bytes,
#    hex digits 0-f remapped to letters a-p)
openssl rsa -in key.pem -pubout -outform DER \
  | openssl dgst -sha256 -binary \
  | xxd -p -c 32 | head -c 32 | tr '0-9a-f' 'a-p'
```

Step 3 against the committed public key reproduces
`aapedangcmjncpmgnljcifckemjfeeef`.

## Load unpacked

1. `pnpm build:dev`
2. `chrome://extensions` → enable **Developer mode** → **Load unpacked**
3. Select `extension/.output/chrome-mv3-dev`
4. Confirm the ID shown matches `aapedangcmjncpmgnljcifckemjfeeef`

The API must allow the extension's origin. Set in the API's `.env`:

```
EXTENSION_ORIGINS=chrome-extension://aapedangcmjncpmgnljcifckemjfeeef
```

## Permissions

`activeTab`, `scripting`, `storage`, plus host access to the API origin only.

There are deliberately **no host permissions for job boards**. The scraper is
not a declared content script; the popup injects it into the active tab on
demand via `chrome.scripting.executeScript`, so the extension can only ever
read a page the user explicitly opened it on.

## Layout

```
entrypoints/
  background.ts      MV3 service worker: token bridge + GraphQL call
  content.ts         scraper, injected on demand (registration: 'runtime')
  popup/             editable form (title, company, location, coin reward)
src/lib/
  scraper.ts         layered: JSON-LD -> per-site selectors -> title+URL
  site-selectors.ts  per-site CSS selector table (expect this to rot)
  token.ts           pure token/origin validation
  token-store.ts     chrome.storage.session cache
  sanitize.ts        clamping + URL validation before anything is sent
  api.ts             GraphQL client
  config.ts          build-time config
```
