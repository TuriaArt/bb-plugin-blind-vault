// bb-plugin-blind-vault — Zero-Knowledge Encrypted Secret Vault for BB.
// Agents NEVER have a "get secret" endpoint: they only see key names/descriptions
// and execute commands via `bb blind-vault run --with KEY1,KEY2 -- <cmd>` with
// in-memory env injection and automatic stdout/stderr redaction (***REDACTED***).

import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  deleteSecret,
  exportEncryptedBackup,
  importEncryptedBackup,
  listSecretMeta,
  readAudit,
  runWithSecrets,
  upsertSecret,
} from "./vault-crypto.js";

const secretMetaSchema = z.object({
  name: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const auditEntrySchema = z.object({
  at: z.string(),
  action: z.enum(["set", "delete", "run", "backup_export", "backup_import"]),
  keys: z.array(z.string()),
  detail: z.string(),
  redactedCount: z.number(),
});

export type SecretMeta = z.infer<typeof secretMetaSchema>;
export type AuditEntry = z.infer<typeof auditEntrySchema>;

// Strictly zero-knowledge RPC contract: NO `vault_get` method exists.
export const rpcContract = defineRpcContract({
  vault_list: {
    input: z.null(),
    output: z.object({ secrets: z.array(secretMetaSchema) }),
  },
  vault_set: {
    input: z.object({
      name: z.string().trim().min(2).max(64),
      value: z.string().min(1),
      description: z.string().max(300).optional(),
      tags: z.array(z.string()).optional(),
    }),
    output: secretMetaSchema,
  },
  vault_delete: {
    input: z.object({ name: z.string().trim().min(1) }),
    output: z.object({ removed: z.boolean() }),
  },
  vault_audit: {
    input: z.object({ limit: z.number().optional() }).nullable(),
    output: z.object({ entries: z.array(auditEntrySchema) }),
  },
  vault_backup_export: {
    input: z.object({ passphrase: z.string().min(6) }),
    output: z.object({ backupJson: z.string() }),
  },
  vault_backup_import: {
    input: z.object({ passphrase: z.string().min(6), backupJson: z.string().min(10) }),
    output: z.object({ imported: z.number() }),
  },
});

const VAULT_CHANGED = "vault-changed";

export default async function plugin(bb: BbPluginApi) {
  bb.log.info("Blind Vault loaded (AES-256-GCM zero-knowledge mode)");

  const notifyChanged = async () => {
    const secrets = await listSecretMeta();
    bb.realtime.publish(VAULT_CHANGED, { count: secrets.length });
  };

  bb.rpc.register(rpcContract, {
    vault_list: async () => ({ secrets: await listSecretMeta() }),
    vault_set: async (input) => {
      const meta = await upsertSecret(input);
      await notifyChanged();
      return meta;
    },
    vault_delete: async ({ name }) => {
      const removed = await deleteSecret(name);
      if (removed) await notifyChanged();
      return { removed };
    },
    vault_audit: async (input) => ({ entries: await readAudit(input?.limit ?? 50) }),
    vault_backup_export: async ({ passphrase }) => ({
      backupJson: await exportEncryptedBackup(passphrase),
    }),
    vault_backup_import: async ({ passphrase, backupJson }) => {
      const imported = await importEncryptedBackup(passphrase, backupJson);
      await notifyChanged();
      return { imported };
    },
  });

  const usage = [
    "Blind Vault — Zero-Knowledge Secret Runner (agents never see raw values)",
    "",
    "Usage:",
    "  bb blind-vault list [--json]",
    "  bb blind-vault run --with KEY1,KEY2 [--cwd <dir>] -- <command...>",
    "  bb blind-vault audit [--limit 20] [--json]",
  ].join("\n");

  bb.cli.register({
    name: "blind-vault",
    summary: "Zero-knowledge secret runner (list key names & run commands with redacted output)",
    commands: [
      {
        name: "list",
        summary: "List secret names and descriptions (never prints values)",
        usage: "bb blind-vault list [--json]",
      },
      {
        name: "run",
        summary: "Run a command with selected secrets injected into env and auto-redacted from output",
        usage: "bb blind-vault run --with KEY1,KEY2 [--cwd <dir>] -- <command...>",
      },
      {
        name: "audit",
        summary: "View recent secret usage audit log (never contains values)",
        usage: "bb blind-vault audit [--limit 20] [--json]",
      },
    ],
    async run(argv) {
      const sub = argv[0];
      if (!sub || sub === "help" || sub === "--help") {
        return { exitCode: 0, stdout: usage };
      }

      if (sub === "list") {
        const asJson = argv.includes("--json");
        const secrets = await listSecretMeta();
        if (asJson) {
          return { exitCode: 0, stdout: JSON.stringify(secrets, null, 2) };
        }
        if (secrets.length === 0) {
          return { exitCode: 0, stdout: "Blind Vault is empty. Add secrets in the Blind Vault UI panel." };
        }
        const lines = secrets.map(
          (s) => `${s.name}${s.description ? ` — ${s.description}` : ""}${s.tags.length ? ` [${s.tags.join(", ")}]` : ""}`,
        );
        return { exitCode: 0, stdout: lines.join("\n") };
      }

      if (sub === "audit") {
        const asJson = argv.includes("--json");
        const limIdx = argv.indexOf("--limit");
        const limit = limIdx >= 0 && argv[limIdx + 1] ? Number(argv[limIdx + 1]) || 20 : 20;
        const entries = await readAudit(limit);
        if (asJson) {
          return { exitCode: 0, stdout: JSON.stringify(entries, null, 2) };
        }
        const lines = entries.map(
          (e) => `${e.at} [${e.action}] keys=${e.keys.join(",")} redacted=${e.redactedCount} ${e.detail}`,
        );
        return { exitCode: 0, stdout: lines.join("\n") || "Audit log is empty." };
      }

      if (sub === "run") {
        const rest = argv.slice(1);
        const sepIdx = rest.indexOf("--");
        if (sepIdx < 0) {
          return { exitCode: 1, stderr: "Missing '--' before command.\n" + usage };
        }
        const flags = rest.slice(0, sepIdx);
        const command = rest.slice(sepIdx + 1);
        const withIdx = flags.indexOf("--with");
        if (withIdx < 0 || !flags[withIdx + 1]) {
          return { exitCode: 1, stderr: "Missing '--with KEY1,KEY2'.\n" + usage };
        }
        const keyNames = flags[withIdx + 1]
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean);
        const cwdIdx = flags.indexOf("--cwd");
        const cwd = cwdIdx >= 0 ? flags[cwdIdx + 1] : undefined;

        try {
          const res = await runWithSecrets({ keyNames, command, cwd });
          return {
            exitCode: res.exitCode,
            stdout: res.stdout,
            stderr: res.stderr,
          };
        } catch (err) {
          return {
            exitCode: 1,
            stderr: err instanceof Error ? err.message : String(err),
          };
        }
      }

      return { exitCode: 1, stderr: usage };
    },
  });

  bb.onDispose(() => {
    bb.log.info("Blind Vault disposed");
  });
}
