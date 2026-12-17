# SendSafely Crypto Skill

An agent skill that lets AI assistants send and receive SendSafely files and secure messages. All encryption and decryption happens **client-side**, inside the environment where the agent runs.

**[⬇ Download sendsafely-crypto.zip (latest)](https://github.com/SendSafely/SendSafelyMCP/releases/latest/download/sendsafely-crypto.zip)**

## What it does

The skill works alongside the [SendSafely MCP connector](https://github.com/SendSafely/SendSafelyMCP). The connector talks to the SendSafely API. The skill's bundled CLI does the cryptographic work, so the package Keycode never passes through the connector.

- **Send:** create a package, add recipients, encrypt and upload files in parts, attach an optional encrypted message, finalize, and save the keyed link to a file only you can read. SendSafely can optionally email the recipients.
- **Receive:** unlock a package from its link, then download and decrypt the files so you can work with them, and clean up afterwards.
- **Workspaces:** work with files stored in SendSafely Workspaces.

Built-in safety rules govern how Keycodes and keyed links are handled. The assistant must also warn you before it reads any decrypted content. In clients that support MCP Apps, the skill prefers a send or download view, so file contents never reach the assistant at all.

## Where it runs

The skill works with both kinds of agent:

- **Local agents** (CLI or desktop agents running on your computer): the CLI runs in a shell on your machine.
- **Cloud agents** (web or mobile assistants that run code in a hosted sandbox): the CLI runs inside the agent's cloud sandbox. The skill tells the agent how to set up the CLI there and check that SendSafely's storage host can be reached.

## Requirements

- Node.js 24 or later in the environment where the agent runs code
- Outbound HTTPS from that environment to SendSafely's storage host. Some cloud sandboxes limit network access by default, so you may need to allow this host in your agent's settings.
- An AI agent that supports skills (folders with a `SKILL.md`) and can run shell commands

## Installation

1. Download **[sendsafely-crypto.zip](https://github.com/SendSafely/SendSafelyMCP/releases/latest/download/sendsafely-crypto.zip)**.
2. Install it in your agent:
   - **Cloud agents:** upload the zip as a custom skill in the agent's skills settings.
   - **Local agents:** unzip it into the agent's skills directory, so you end up with `<skills directory>/sendsafely-crypto/SKILL.md`.
3. Connect the [SendSafely MCP connector](https://github.com/SendSafely/SendSafelyMCP) if you haven't already.

Keep the `scripts/` folder intact. The CLI (`scripts/sendsafely-crypto.mjs`) cannot run without the `scripts/vendor/` folder beside it.

## Contents

| Path | Purpose |
|---|---|
| `SKILL.md` | Instructions the agent follows |
| `scripts/sendsafely-crypto.mjs` | CLI for key generation, encryption, upload, download and cleanup |
| `scripts/vendor/` | Unmodified [OpenPGP.js](https://openpgpjs.org/) files |
| `LICENSE`, `NOTICE` | OpenPGP.js license (LGPL-3.0-or-later) and notice |
