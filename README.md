<p align="center">
  <img src="https://cdn.simpleicons.org/cloudflare/F38020" width="120" height="120" alt="Cloudflare logo">
</p>

<h1 align="center">ProfileBadges — Worker</h1>

<p align="center">
  <a href="https://developers.cloudflare.com/workers/"><img alt="Cloudflare Workers" src="https://img.shields.io/badge/CLOUDFLARE-WORKERS-F38020?style=for-the-badge&logo=cloudflare&logoColor=white"></a>
  <a href="https://developers.cloudflare.com/kv/"><img alt="Workers KV" src="https://img.shields.io/badge/STORAGE-WORKERS%20KV-F38020?style=for-the-badge&logo=cloudflare&logoColor=white"></a>
  <a href="https://developers.cloudflare.com/workers/wrangler/"><img alt="Wrangler" src="https://img.shields.io/badge/DEPLOY-WRANGLER-F38020?style=for-the-badge&logo=cloudflare&logoColor=white"></a>
</p>

<p align="center">
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-ES2022-F7DF1E?style=flat-square&logo=javascript&logoColor=black">
  <img alt="License" src="https://img.shields.io/badge/License-MIT-blue?style=flat-square">
  <img alt="Status" src="https://img.shields.io/badge/Status-Active-brightgreen?style=flat-square">
  <img alt="Auth" src="https://img.shields.io/badge/Auth-None-lightgrey?style=flat-square">
</p>

A minimal Cloudflare Worker that stores and serves per-user "custom badge" data
(an image, a description, and optional style) using Workers KV. There's no auth,
so anyone can set or delete a badge for any `userId` they send. See
[Security](#security) below before deploying this publicly.

## Requirements

- A [Cloudflare](https://dash.cloudflare.com/sign-up) account (the free tier works)
- [Node.js](https://nodejs.org/) and npm
- [Wrangler](https://developers.cloudflare.com/workers/wrangler/), Cloudflare's CLI, installed via npm

## Setup

### 1. Install Wrangler

```bash
npm install -g wrangler
wrangler login
```

`wrangler login` opens a browser to authorize the CLI against your Cloudflare account.

### 2. Get your account ID

```bash
wrangler whoami
```

This prints your Cloudflare account ID, which you'll need for `wrangler.toml`.

### 3. Create a KV namespace

```bash
wrangler kv namespace create BADGES_KS
```

This outputs an `id`. Copy it.

### 4. Configure `wrangler.toml`

Copy the example config and fill in your own values:

```bash
cp wrangler.toml.example wrangler.toml
```

Edit `wrangler.toml`:

```toml
name = "custom-badges"
main = "worker.js"
compatibility_date = "2024-01-01"
account_id = "your-cloudflare-account-id"

[[kv_namespaces]]
binding = "BADGES_KS"
id = "your-kv-namespace-id"
```

- `account_id`: from step 2
- `id` under `kv_namespaces`: from step 3

`wrangler.toml` is git-ignored by default in this repo so you don't
accidentally commit your account ID. Keep it that way.

### 5. Deploy

```bash
wrangler deploy
```

Wrangler prints the live URL of your Worker (something like
`https://custom-badges.<your-subdomain>.workers.dev`) once it's done.

## API

### `GET /?userId=<id>`

Public, unauthenticated. Returns the user's active badge plus their full badge list.

```bash
curl "https://your-worker.workers.dev/?userId=123"
```

```json
{
  "badges": [{ "id": "srv_abc", "imageUrl": "https://...", "description": "..." }],
  "activeId": "srv_abc",
  "expiresAt": "2025-01-01T00:00:00.000Z",
  "imageUrl": "https://...",
  "description": "..."
}
```

If the user has no badges: `{ "badges": [], "activeId": null }`.

### `POST /`

Body is JSON. `userId` and `action` are required; `action` defaults to `setBadge`.

**Set (create or update) a badge:**

```json
{
  "userId": "123",
  "action": "setBadge",
  "imageUrl": "https://example.com/badge.png",
  "description": "My Badge",
  "style": { "iconShape": "circle" }
}
```

Omit `badgeId` to create a new badge (or update the currently active one if
none exists yet); include it to update a specific existing badge.

**Switch the active badge:**

```json
{ "userId": "123", "action": "setActiveBadge", "badgeId": "srv_abc" }
```

**Delete a badge:**

```json
{ "userId": "123", "action": "deleteBadge", "badgeId": "srv_abc" }
```

## Configuration

A few limits live as constants at the top of `worker.js`. Edit them for your
own deployment:

| Constant | What it controls |
|---|---|
| `MAX_URL_LENGTH` | Max length of a badge `imageUrl` |
| `MAX_DESC_LENGTH` | Max length of a badge `description` |
| `MAX_BADGES` | Max badges per user |
| `TTL_SECONDS` | How long a badge record lives in KV before expiring |

## Security

This version has no authentication: any request can set or delete a badge
for any `userId`. That's a reasonable starting point for prototyping or a
trusted/internal use case, but if you're deploying this somewhere public you
should add a layer of your own (e.g. verifying the caller actually owns that
`userId` via an OAuth flow, or gating writes behind a shared secret header)
before relying on it.

## License

# [MIT](https://opensource.org/license/mit)
