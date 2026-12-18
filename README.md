# Blind Vault (`bb-plugin-blind-vault`)

**Zero-Knowledge Encrypted Secret Vault & Runner for [BB](https://getbb.app).**

Keep your API keys, bot tokens, and credentials encrypted locally with **AES-256-GCM** — and **completely invisible to AI agents and cloud LLM contexts**.

---

## Why Blind Vault?

Most secret managers for AI IDEs expose a `get_secret` tool — meaning the decrypted API key still enters the LLM's context window and session transcript.

**Blind Vault has NO `get_secret` endpoint.**
1. You enter secrets through a write-only **Blind Vault** UI panel or Bento widget (`••••••••`).
2. Agents can only list key **names and descriptions** (`bb blind-vault list`).
3. To use a secret, the agent runs:
   ```bash
   bb blind-vault run --with TELEGRAM_BOT_TOKEN -- python send.py
   ```
4. Blind Vault decrypts **only** the requested key(s) into the child process's memory (`env`) and **automatically redacts** any accidental leak from `stdout`/`stderr` (raw, URL-encoded, or Base64) to `***REDACTED***`.

## Features

- **AES-256-GCM encryption at rest** (`~/.bb/blind-vault/vault.enc.json` + local 256-bit `master.key`)
- **Zero-Knowledge Runner** (`bb blind-vault run --with KEY1,KEY2 -- <cmd...>`) with automatic output redaction
- **Sidebar Panel + Bento Widget** (add/update/delete keys, search, tags, 1-click copy snippet)
- **Audit Log** (`bb blind-vault audit`) — tracks which command used which key and how many leaks were blocked (never logs values)
- **Passphrase-Encrypted Backup & Restore** (`scrypt` + AES-256-GCM) for safe cloud/USB backups
- **Built-in Agent Skill** (`skills/blind-vault/SKILL.md`)

## Installation

```bash
bb plugin install git:https://github.com/TuriaArt/bb-plugin-blind-vault.git
```

Or from source:
```bash
git clone https://github.com/TuriaArt/bb-plugin-blind-vault.git
cd bb-plugin-blind-vault
npm install
bb plugin build .
bb plugin install .
```

## License

MIT © 2026 [TuriaArt](https://github.com/TuriaArt)
