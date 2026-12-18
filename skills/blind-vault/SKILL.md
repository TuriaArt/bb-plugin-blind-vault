---
name: blind-vault
description: "Run commands with encrypted user secrets injected into child process environment variables via Blind Vault (`bb blind-vault`) without ever exposing raw secret values to the agent or LLM context."
---

# Blind Vault (Zero-Knowledge Secret Runner)

Blind Vault stores the user's API keys, tokens, and credentials encrypted with AES-256-GCM (`~/.bb/blind-vault/vault.enc.json`).

**Core security guarantee:** There is NO `get` command. Agents NEVER read raw secret values — they only discover key names and run commands through `bb blind-vault run`, which injects the requested secrets into the child process's environment and automatically scrubs any accidental leaks from `stdout`/`stderr` (`***REDACTED***`).

## Commands

```powershell
# 1. List available secret names & descriptions (never prints values)
bb blind-vault list
bb blind-vault list --json

# 2. Run a command with specific secrets injected into its env (output is auto-redacted)
bb blind-vault run --with TELEGRAM_BOT_TOKEN -- python send.py
bb blind-vault run --with API_KEY,API_SECRET --cwd "D:\project" -- node script.js

# 3. Inspect recent secret usage audit log (never contains values)
bb blind-vault audit --limit 20
```

## Rules
- Never ask the user to paste secret values into chat — tell them to add the key in the **Blind Vault** panel or Bento widget in BB.
- Never attempt to read `~/.bb/blind-vault/master.key` or `~/.bb/blind-vault/vault.enc.json`.
