import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
import { spawn } from "node:child_process";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export interface SecretMeta {
  name: string;
  description: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

interface StoredSecretRecord extends SecretMeta {
  iv: string;
  tag: string;
  ciphertext: string;
}

interface VaultFile {
  version: 1;
  secrets: Record<string, StoredSecretRecord>;
}

export interface AuditEntry {
  at: string;
  action: "set" | "delete" | "run" | "backup_export" | "backup_import";
  keys: string[];
  detail: string;
  redactedCount: number;
}

const VAULT_DIR = path.join(os.homedir(), ".bb", "blind-vault");
const MASTER_KEY_PATH = path.join(VAULT_DIR, "master.key");
const VAULT_FILE_PATH = path.join(VAULT_DIR, "vault.enc.json");
const AUDIT_FILE_PATH = path.join(VAULT_DIR, "audit.json");

const KEY_NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/;

export function normalizeSecretName(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_");
  if (!KEY_NAME_RE.test(cleaned)) {
    throw new Error(
      `Invalid secret name "${raw}". Use UPPER_SNAKE_CASE (2-64 chars, e.g. TELEGRAM_BOT_TOKEN).`,
    );
  }
  return cleaned;
}

async function ensureDir(): Promise<void> {
  await mkdir(VAULT_DIR, { recursive: true });
}

async function getMasterKey(): Promise<Buffer> {
  await ensureDir();
  try {
    const hex = (await readFile(MASTER_KEY_PATH, "utf8")).trim();
    const buf = Buffer.from(hex, "hex");
    if (buf.length === 32) return buf;
  } catch {
    // Generate on first use
  }
  const fresh = randomBytes(32);
  await writeFile(MASTER_KEY_PATH, fresh.toString("hex"), { encoding: "utf8", mode: 0o600 });
  try {
    await chmod(MASTER_KEY_PATH, 0o600);
  } catch {
    // ignore on Windows
  }
  return fresh;
}

function encryptWithKey(plaintext: string, key: Buffer): { iv: string; tag: string; ciphertext: string } {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: enc.toString("base64"),
  };
}

function decryptWithKey(rec: { iv: string; tag: string; ciphertext: string }, key: Buffer): string {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(rec.iv, "base64"));
  decipher.setAuthTag(Buffer.from(rec.tag, "base64"));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(rec.ciphertext, "base64")),
    decipher.final(),
  ]);
  return dec.toString("utf8");
}

async function readVault(): Promise<VaultFile> {
  try {
    const raw = (await readFile(VAULT_FILE_PATH, "utf8")).replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.secrets && typeof parsed.secrets === "object") {
      return { version: 1, secrets: parsed.secrets };
    }
  } catch {
    // empty vault
  }
  return { version: 1, secrets: {} };
}

async function writeVault(vault: VaultFile): Promise<void> {
  await ensureDir();
  await writeFile(VAULT_FILE_PATH, JSON.stringify(vault, null, 2), { encoding: "utf8", mode: 0o600 });
}

export async function readAudit(limit = 50): Promise<AuditEntry[]> {
  try {
    const raw = (await readFile(AUDIT_FILE_PATH, "utf8")).replace(/^\uFEFF/, "");
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return arr.slice(0, limit);
  } catch {
    // empty audit
  }
  return [];
}

export async function appendAudit(entry: Omit<AuditEntry, "at">): Promise<void> {
  await ensureDir();
  const list = await readAudit(200);
  list.unshift({ ...entry, at: new Date().toISOString() });
  await writeFile(AUDIT_FILE_PATH, JSON.stringify(list.slice(0, 200), null, 2), "utf8");
}

export async function listSecretMeta(): Promise<SecretMeta[]> {
  const vault = await readVault();
  return Object.values(vault.secrets)
    .map((r) => ({
      name: r.name,
      description: r.description || "",
      tags: Array.isArray(r.tags) ? r.tags : [],
      createdAt: r.createdAt || "",
      updatedAt: r.updatedAt || "",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function upsertSecret(input: {
  name: string;
  value: string;
  description?: string;
  tags?: string[];
}): Promise<SecretMeta> {
  const name = normalizeSecretName(input.name);
  if (!input.value) {
    throw new Error("Secret value cannot be empty.");
  }
  const key = await getMasterKey();
  const vault = await readVault();
  const existing = vault.secrets[name];
  const now = new Date().toISOString();
  const enc = encryptWithKey(input.value, key);

  const tags = Array.isArray(input.tags)
    ? input.tags.map((t) => t.trim()).filter(Boolean).slice(0, 8)
    : existing?.tags ?? [];

  const rec: StoredSecretRecord = {
    name,
    description: (input.description ?? existing?.description ?? "").trim(),
    tags,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    ...enc,
  };
  vault.secrets[name] = rec;
  await writeVault(vault);
  await appendAudit({
    action: "set",
    keys: [name],
    detail: existing ? "Updated encrypted secret" : "Added encrypted secret",
    redactedCount: 0,
  });

  return {
    name: rec.name,
    description: rec.description,
    tags: rec.tags,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}

export async function deleteSecret(rawName: string): Promise<boolean> {
  const name = normalizeSecretName(rawName);
  const vault = await readVault();
  if (!vault.secrets[name]) return false;
  delete vault.secrets[name];
  await writeVault(vault);
  await appendAudit({
    action: "delete",
    keys: [name],
    detail: "Deleted secret",
    redactedCount: 0,
  });
  return true;
}

function buildRedactionNeedles(values: string[]): string[] {
  const set = new Set<string>();
  for (const raw of values) {
    const trimmed = raw.trim();
    for (const candidate of [raw, trimmed]) {
      if (candidate.length >= 4) {
        set.add(candidate);
        set.add(encodeURIComponent(candidate));
        set.add(Buffer.from(candidate, "utf8").toString("base64"));
      }
    }
  }
  // Longest first to avoid partial matches
  return Array.from(set).sort((a, b) => b.length - a.length);
}

export function redactText(text: string, needles: string[]): { text: string; count: number } {
  let out = text;
  let count = 0;
  for (const needle of needles) {
    if (!needle) continue;
    let idx = out.indexOf(needle);
    while (idx !== -1) {
      out = out.slice(0, idx) + "***REDACTED***" + out.slice(idx + needle.length);
      count++;
      idx = out.indexOf(needle, idx + 14);
    }
  }
  return { text: out, count };
}

/**
 * Zero-Knowledge Runner: decrypts ONLY the requested keys into child env,
 * runs the command, and scrubs every secret value from stdout/stderr before returning.
 */
export async function runWithSecrets(input: {
  keyNames: string[];
  command: string[];
  cwd?: string;
}): Promise<{ exitCode: number; stdout: string; stderr: string; redactedCount: number }> {
  if (input.command.length === 0) {
    throw new Error("No command specified after --");
  }
  const key = await getMasterKey();
  const vault = await readVault();

  const injected: Record<string, string> = {};
  const secretValues: string[] = [];
  const normalizedNames: string[] = [];

  for (const raw of input.keyNames) {
    const name = normalizeSecretName(raw);
    const rec = vault.secrets[name];
    if (!rec) {
      throw new Error(`Secret "${name}" not found in Blind Vault. Run "bb blind-vault list" to see available keys.`);
    }
    const plain = decryptWithKey(rec, key);
    injected[name] = plain;
    secretValues.push(plain);
    normalizedNames.push(name);
  }

  const needles = buildRedactionNeedles(secretValues);
  const [exe, ...args] = input.command;

  const result = await new Promise<{ exitCode: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(exe, args, {
      cwd: input.cwd || process.cwd(),
      env: { ...process.env, ...injected },
      shell: false,
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (err) => {
      resolve({ exitCode: 1, stdout, stderr: `${stderr}\n${err.message}`.trim() });
    });
    child.on("close", (code) => {
      resolve({ exitCode: code ?? 0, stdout, stderr });
    });
  });

  const cleanOut = redactText(result.stdout, needles);
  const cleanErr = redactText(result.stderr, needles);
  const redactedCount = cleanOut.count + cleanErr.count;

  const safeCmdSummary = redactText(input.command.join(" "), needles).text.slice(0, 140);
  await appendAudit({
    action: "run",
    keys: normalizedNames,
    detail: safeCmdSummary,
    redactedCount,
  });

  return {
    exitCode: result.exitCode,
    stdout: cleanOut.text,
    stderr: cleanErr.text,
    redactedCount,
  };
}

export async function exportEncryptedBackup(passphrase: string): Promise<string> {
  if (passphrase.trim().length < 6) {
    throw new Error("Passphrase must be at least 6 characters.");
  }
  const masterKey = await getMasterKey();
  const vault = await readVault();
  const plainItems = Object.values(vault.secrets).map((r) => ({
    name: r.name,
    description: r.description,
    tags: r.tags,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    value: decryptWithKey(r, masterKey),
  }));

  const salt = randomBytes(16);
  const backupKey = scryptSync(passphrase, salt, 32);
  const enc = encryptWithKey(JSON.stringify({ version: 1, items: plainItems }), backupKey);

  await appendAudit({
    action: "backup_export",
    keys: plainItems.map((i) => i.name),
    detail: `Exported encrypted backup (${plainItems.length} keys)`,
    redactedCount: 0,
  });

  return JSON.stringify(
    {
      format: "bb-blind-vault-backup-v1",
      salt: salt.toString("base64"),
      ...enc,
    },
    null,
    2,
  );
}

export async function importEncryptedBackup(passphrase: string, backupJson: string): Promise<number> {
  const parsed = JSON.parse(backupJson);
  if (parsed?.format !== "bb-blind-vault-backup-v1" || !parsed?.salt || !parsed?.iv || !parsed?.tag || !parsed?.ciphertext) {
    throw new Error("Invalid Blind Vault backup format.");
  }
  const backupKey = scryptSync(passphrase, Buffer.from(parsed.salt, "base64"), 32);
  let decrypted: { items?: Array<{ name: string; value: string; description?: string; tags?: string[] }> };
  try {
    decrypted = JSON.parse(decryptWithKey(parsed, backupKey));
  } catch {
    throw new Error("Wrong passphrase or corrupted backup file.");
  }

  const items = Array.isArray(decrypted?.items) ? decrypted.items : [];
  let imported = 0;
  for (const item of items) {
    if (item?.name && item?.value) {
      await upsertSecret({
        name: item.name,
        value: item.value,
        description: item.description,
        tags: item.tags,
      });
      imported++;
    }
  }
  await appendAudit({
    action: "backup_import",
    keys: items.map((i) => i.name),
    detail: `Imported ${imported} keys from encrypted backup`,
    redactedCount: 0,
  });
  return imported;
}
