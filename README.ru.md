<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Language-🇬🇧%20English-334155?style=for-the-badge" alt="English"></a>
  <a href="README.ru.md"><img src="https://img.shields.io/badge/Язык-🇷🇺%20Русский-10b981?style=for-the-badge" alt="Русский"></a>
</p>

# Blind Vault (`bb-plugin-blind-vault`)

**Zero-Knowledge сейф секретов с шифрованием AES-256-GCM для [BB](https://getbb.app).**

Храните API-ключи, токены ботов и пароли локально в зашифрованном виде — **AI-агенты и облачные модели никогда не видят сами значения секретов**.

![Интерфейс Blind Vault](screenshots/blind-vault.jpg)

## Чем Blind Vault отличается от обычных каталогов секретов?

Большинство менеджеров секретов дают агенту инструмент `get_secret` — в результате расшифрованный ключ всё равно попадает в контекст облачной LLM и логи чата.

**В Blind Vault вообще НЕТ команды `get_secret`.**
1. Вы добавляете ключи через защищённую панель **Blind Vault** или виджет Bento (`••••••••`).
2. Агенты видят только **названия и описания** ключей (`bb blind-vault list`).
3. Чтобы выполнить действие с ключом, агент запускает:
   ```bash
   bb blind-vault run --with TELEGRAM_BOT_TOKEN -- python send.py
   ```
4. Blind Vault подставляет **только указанные ключи** в память дочернего процесса (`env`) и **автоматически вырезает** любые случайные утечки из `stdout`/`stderr` (в обычном, URL-encoded и Base64 виде), заменяя их на `***REDACTED***`.

## Возможности

- **Локальное шифрование AES-256-GCM** (`~/.bb/blind-vault/vault.enc.json` + локальный 256-битный `master.key`)
- **Слепой раннер (`bb blind-vault run`)** с автоматической маскировкой вывода
- **Панель в левом меню + виджет Bento** (поиск, теги, копирование команды запуска в 1 клик)
- **Журнал запусков (`bb blind-vault audit`)** — видно, какая команда брала ключ и сколько утечек заблокировано
- **Зашифрованный бэкап и восстановление** (`scrypt` + AES-256-GCM) для хранения в облаке или на флешке
- **Встроенный скилл для агентов** (`skills/blind-vault/SKILL.md`)

## Установка

```bash
bb plugin install git:https://github.com/TuriaArt/bb-plugin-blind-vault.git
```

## Лицензия

MIT © 2026 [TuriaArt](https://github.com/TuriaArt)
