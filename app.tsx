// bb-plugin-blind-vault — Frontend UI (Nav Panel + Bento Widget).
// Write-only secret entry: values are encrypted on the BB server (AES-256-GCM)
// and NEVER returned to the UI or to any LLM agent.

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { definePluginApp, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { AuditEntry, rpcContract, SecretMeta } from "./server";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";

type VaultTab = "secrets" | "audit" | "backup";

function useVaultData() {
  const rpc = useRpc<typeof rpcContract>();
  const [secrets, setSecrets] = useState<SecretMeta[] | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  const report = useCallback((cause: unknown) => {
    setError(cause instanceof Error ? cause.message : String(cause));
  }, []);

  const refetch = useCallback(() => {
    rpc.call("vault_list", null).then((res) => {
      setSecrets(res.secrets);
      setError(null);
    }, report);
    rpc.call("vault_audit", { limit: 40 }).then((res) => {
      setAudit(res.entries);
    }, () => {});
  }, [rpc, report]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  useRealtime("vault-changed", refetch);

  return { rpc, secrets, audit, error, setError, report, refetch };
}

function BlindVaultPage({ compact = false }: { compact?: boolean }) {
  const { rpc, secrets, audit, error, setError, report, refetch } = useVaultData();
  const [tab, setTab] = useState<VaultTab>("secrets");
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [description, setDescription] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Backup state
  const [passphrase, setPassphrase] = useState("");
  const [backupBlob, setBackupBlob] = useState("");

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3500);
  };

  const handleSave = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!name.trim() || !value || pending) return;
    setPending(true);
    setError(null);
    try {
      const tags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const saved = await rpc.call("vault_set", {
        name: name.trim(),
        value,
        description: description.trim(),
        tags,
      });
      setName("");
      setValue("");
      setDescription("");
      setTagsText("");
      showToast(`🔐 ${saved.name} зашифрован (AES-256-GCM)`);
      refetch();
    } catch (cause) {
      report(cause);
    } finally {
      setPending(false);
    }
  };

  const handleDelete = async (keyName: string) => {
    try {
      await rpc.call("vault_delete", { name: keyName });
      showToast(`Удалён ключ ${keyName}`);
      refetch();
    } catch (cause) {
      report(cause);
    }
  };

  const handleCopySnippet = async (keyName: string) => {
    const cmd = `bb blind-vault run --with ${keyName} -- `;
    try {
      await navigator.clipboard.writeText(cmd);
      showToast(`Скопировано: ${cmd}`);
    } catch {
      showToast(cmd);
    }
  };

  const handleExportBackup = async () => {
    if (passphrase.trim().length < 6) {
      setError("Введите пароль для бэкапа (минимум 6 символов)");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const res = await rpc.call("vault_backup_export", { passphrase });
      setBackupBlob(res.backupJson);
      try {
        await navigator.clipboard.writeText(res.backupJson);
      } catch {}
      showToast("Зашифрованный бэкап создан и скопирован в буфер");
      refetch();
    } catch (cause) {
      report(cause);
    } finally {
      setPending(false);
    }
  };

  const handleImportBackup = async () => {
    if (passphrase.trim().length < 6 || !backupBlob.trim()) {
      setError("Укажите пароль и вставьте JSON зашифрованного бэкапа");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const res = await rpc.call("vault_backup_import", {
        passphrase,
        backupJson: backupBlob,
      });
      setBackupBlob("");
      showToast(`Восстановлено ключей: ${res.imported}`);
      refetch();
    } catch (cause) {
      report(cause);
    } finally {
      setPending(false);
    }
  };

  const filteredSecrets = useMemo(() => {
    const list = secrets ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [secrets, query]);

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div
        className={
          compact
            ? "box-border w-full p-3"
            : "mx-auto box-border w-full max-w-3xl px-4 pb-6 pt-3 md:px-5 md:pt-4"
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-semibold">
              <Icon name="ShieldCheck" className="size-4 text-emerald-500" />
              <span>Blind Vault</span>
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-500">
                Zero-Knowledge · AES-256-GCM
              </span>
            </div>
            {!compact && (
              <p className="mt-1 text-xs text-muted-foreground">
                Агенты видят только названия ключей и запускают команды через{" "}
                <code>bb blind-vault run --with KEY -- ...</code> с авто-маскировкой{" "}
                <code>***REDACTED***</code>.
              </p>
            )}
          </div>
          <div className="flex items-center gap-1">
            {(
              [
                { id: "secrets", label: `Ключи (${secrets?.length ?? 0})` },
                { id: "audit", label: `Журнал (${audit.length})` },
                { id: "backup", label: "Бэкап" },
              ] as Array<{ id: VaultTab; label: string }>
            ).map((t) => (
              <Button
                key={t.id}
                type="button"
                variant={tab === t.id ? "default" : "outline"}
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </Button>
            ))}
          </div>
        </div>

        {toast && (
          <div className="mt-3 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
            {toast}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {error}
          </div>
        )}

        {tab === "secrets" && (
          <>
            <form
              onSubmit={handleSave}
              className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-border bg-card p-3 sm:grid-cols-2"
            >
              <Input
                value={name}
                onChange={(e) => setName(e.target.value.toUpperCase())}
                placeholder="ИМЯ_КЛЮЧА (напр. TELEGRAM_BOT_TOKEN)"
                className="font-mono text-xs"
                aria-label="Secret name"
              />
              <Input
                type="password"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="Секретное значение (никогда не виден агенту)"
                className="font-mono text-xs"
                aria-label="Secret value"
              />
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Для чего ключ (видно агенту)"
                className="text-xs"
                aria-label="Description"
              />
              <div className="flex items-center gap-2">
                <Input
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="Теги через запятую (telegram, api)"
                  className="text-xs"
                  aria-label="Tags"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={pending || !name.trim() || !value}
                  className="shrink-0"
                >
                  <Icon name="Lock" className="size-3.5" />
                  Сохранить
                </Button>
              </div>
            </form>

            <div className="mt-3">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск по имени, описанию или тегам..."
                className="h-8 text-xs"
              />
            </div>

            <div className="mt-3">
              {secrets === null ? (
                <div className="rounded-lg border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                  Загружаю сейф…
                </div>
              ) : filteredSecrets.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                  Ключей пока нет. Добавьте первый секрет выше — он зашифруется локально (AES-256-GCM).
                </div>
              ) : (
                <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                  {filteredSecrets.map((s) => (
                    <li key={s.name} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-semibold text-foreground">{s.name}</span>
                          <span className="font-mono text-[10px] text-muted-foreground">••••••••</span>
                          {s.tags.map((t) => (
                            <span
                              key={t}
                              className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                        {s.description && (
                          <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                            {s.description}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-[11px]"
                          title="Скопировать команду запуска с этим ключом"
                          onClick={() => void handleCopySnippet(s.name)}
                        >
                          <Icon name="Copy" className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-[11px] text-muted-foreground hover:text-destructive"
                          title={`Удалить ${s.name}`}
                          onClick={() => void handleDelete(s.name)}
                        >
                          <Icon name="Trash2" className="size-3.5" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}

        {tab === "audit" && (
          <div className="mt-3">
            {audit.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                Журнал пока пуст. Здесь отображаются все запуски команд с секретами и число заблокированных утечек.
              </div>
            ) : (
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {audit.map((entry, idx) => (
                  <li key={`${entry.at}-${idx}`} className="px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-foreground">
                        [{entry.action}] {entry.keys.join(", ")}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {new Date(entry.at).toLocaleString()}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="truncate font-mono">{entry.detail}</span>
                      {entry.redactedCount > 0 && (
                        <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-500">
                          🛡 скрыто утечек: {entry.redactedCount}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === "backup" && (
          <div className="mt-3 space-y-3 rounded-lg border border-border bg-card p-3 text-xs">
            <p className="text-muted-foreground">
              Зашифрованный бэкап (scrypt + AES-256-GCM) можно безопасно сохранить на Яндекс.Диск или флешку,
              чтобы восстановить ключи на новом ПК.
            </p>
            <Input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Мастер-пароль для бэкапа (минимум 6 символов)"
              className="text-xs"
            />
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={pending} onClick={() => void handleExportBackup()}>
                Экспортировать зашифрованный бэкап
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => void handleImportBackup()}
              >
                Восстановить из бэкапа
              </Button>
            </div>
            <textarea
              value={backupBlob}
              onChange={(e) => setBackupBlob(e.target.value)}
              rows={6}
              placeholder="Здесь появится JSON зашифрованного бэкапа (или вставьте его сюда для восстановления)..."
              className="w-full rounded-md border border-border bg-background p-2 font-mono text-[11px] text-foreground outline-none"
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "blind-vault",
    title: "Blind Vault",
    icon: "ShieldCheck",
    path: "blind-vault",
    component: () => <BlindVaultPage />,
  });

  // Also register as a Bento widget when the host supports Bento slots
  const slotsAny = app.slots as unknown as {
    bentoWidget?: (reg: Record<string, unknown>) => void;
  };
  if (typeof slotsAny.bentoWidget === "function") {
    slotsAny.bentoWidget({
      id: "blind-vault-widget",
      title: "Blind Vault",
      description:
        "Zero-Knowledge сейф секретов (AES-256-GCM): добавляйте ключи без засвета агентам, смотрите журнал и делайте зашифрованный бэкап",
      icon: "ShieldCheck",
      scopes: ["office", "project"],
      sizes: [
        [2, 2],
        [3, 3],
        [4, 3],
        [4, 4],
      ],
      minCols: 2,
      minRows: 2,
      mobilePriority: 4,
      mobileSize: [2, 3],
      render: () => <BlindVaultPage compact />,
    });
  }
});
