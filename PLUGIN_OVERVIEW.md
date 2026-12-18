# Blind Vault — Zero-Knowledge Encrypted Secret Runner for BB

**Keep your API keys and tokens out of LLM context — permanently.**

Unlike traditional credential catalogs that hand decrypted secrets to agents via a `get_secret` tool, **Blind Vault** enforces a strict zero-knowledge boundary:

- **AES-256-GCM encryption at rest** in `~/.bb/blind-vault/vault.enc.json` with a local 256-bit master key.
- **Write-only UI (Sidebar panel + Bento widget):** add, update, tag, and delete secrets without ever pasting them into chat.
- **No `get` endpoint:** agents can only list secret *names and descriptions* (`bb blind-vault list`).
- **In-memory env injection + automatic redaction:** agents run commands via `bb blind-vault run --with KEY1,KEY2 -- <cmd...>`. Secrets exist only in the child process environment, and any accidental leak in `stdout`/`stderr` (raw, URL-encoded, or Base64) is scrubbed to `***REDACTED***`.
- **Audit Log & Encrypted Backup:** see every command that used a key and how many leaks were blocked; export/import passphrase-encrypted backups (`scrypt` + AES-256-GCM) to cloud storage.
