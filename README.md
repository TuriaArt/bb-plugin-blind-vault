<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Language-🇬🇧%20English-10b981?style=for-the-badge" alt="English"></a>
  <a href="README.ru.md"><img src="https://img.shields.io/badge/Язык-🇷🇺%20Русский-2563eb?style=for-the-badge" alt="Русский"></a>
</p>

# Blind Vault (`bb-plugin-blind-vault`)

**Zero-Knowledge Encrypted Secret Vault & Runner for [BB](https://getbb.app).**

Keep your API keys, bot tokens, and credentials encrypted locally with **AES-256-GCM** — and **completely invisible to AI agents and cloud LLM contexts**.

![Blind Vault UI](screenshots/blind-vault.jpg)

## Why Blind Vault?

Most secret managers for AI IDEs expose a `get_secret` tool — meaning decrypted API keys still enter the LLM's context window and session transcript.

**Blind Vault has NO `get_secret` endpoint.**
1. Enter secrets in the write-only **Blind Vault** UI panel or Bento widget (`••••••••`).
2. Agents only see key **names and descriptions** (`bb blind-vault list`).
3. To use a secret, the agent runs:
   ```bash
   bb blind-vault run --with TELEGRAM_BOT_TOKEN -- python send.py
   ```
4. Blind Vault injects **only** the requested key(s) into the child process's memory (`env`) and **automatically redacts** any accidental leak in `stdout`/`stderr` (raw, URL-encoded, or Base64) to `***REDACTED***`.

## Features

- **AES-256-GCM encryption at rest** (`~/.bb/blind-vault/vault.enc.json` + local 256-bit `master.key`)
- **Zero-Knowledge Runner** (`bb blind-vault run --with KEY1,KEY2 -- <cmd...>`) with live output redaction
- **Sidebar Panel + Bento Widget** (search, tags, 1-click command snippet copy)
- **Audit Log** (`bb blind-vault audit`) — tracks commands, keys used, and blocked leaks (never logs values)
- **Passphrase-Encrypted Backup & Restore** (`scrypt` + AES-256-GCM)
- **Built-in Agent Skill** (`skills/blind-vault/SKILL.md`)

## Installation

```bash
bb plugin install git:https://github.com/TuriaArt/bb-plugin-blind-vault.git
```

## License

MIT © 2026 [TuriaArt](https://github.com/TuriaArt)
