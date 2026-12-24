# `transfer` extension

> Transfer — built on @cldmv/rummage.

| | |
|---|---|
| **id** | `transfer` |
| **node half** | `src/api/transfer/` → `ext.<app>.transfer.*` |
| **renderer half** | `src/view/transfer/` (composed; folder presence opts in) |
| **required** | no |
| **activation** | `onStartup` |
| **soft deps** | — |

## What it does

Keeps the keys for signed zone copies: the shared secrets two DNS servers sign their messages with (TSIG, RFC 8945).

## The sectional layout

Both halves are slothlet trees mounted at `ext.<app>.transfer` — the node tree on the
ext-host, the view tree on the renderer's composed instance. Sibling leaves reach each other
through `self`; other extensions reach you through `self.ext.<app>.<slug>.*` (permission-
gated); shared non-leaf code lives in `src/lib/` (directly importable, shared across
instances). Remember the EXTENT RULE: `self`/scoped bindings only dereference inside a call
that entered through the composed api — capture what a stored closure needs during
`activate()`/your render (`context.own` is your own composed node, handed to you).

## Public API

No leaf is published. No other extension may ask for a key.

## Commands

All are for administrators. A read-only session is refused every one that writes, and `enter` and `reveal` altogether.

| command | arguments | answers |
|---|---|---|
| `transfer.key.make` | `name`, `algorithm` (optional) | `name`, `algorithm`. The secret is made here and is not in the answer. |
| `transfer.key.enter` | `name`, `algorithm` (optional), `secret` | `name`, `algorithm` |
| `transfer.key.reveal` | `name` | `name`, `algorithm`, `secret`, once per key |
| `transfer.key.list` | none | `name`, `algorithm`, `made`, `origin`, `revealed`, `usable` for every key |
| `transfer.key.remove` | `name` | `name` |

A command registered by the extension is not in the manifest's `contributes.commands`: none of these belongs on a command palette.

## Keys

- **Name:** a domain name, not the root. Letter case is kept and does not count: two keys cannot differ only in case.
- **Algorithm:** `hmac-sha256` (the default), `hmac-sha384` or `hmac-sha512`. SHA-1 and MD5 are not offered. A key belongs to one algorithm: a message signed with the key's name and another algorithm is not this key.
- **Made here:** the secret is random, as long as the hash (32, 48 or 64 octets). `reveal` shows it once, to copy to the other server. A second `reveal` is refused; if the copy was lost, remove the key and make a new one.
- **Entered:** the other server made the secret. It is typed in as base64 (padded, no spaces or line breaks, 16 to 256 octets) and is never shown.
- **Remove:** the key stops working at once.
- **`usable: false`:** the record is there and its secret is gone or can no longer be decrypted, for example after the secret store or its key was lost. Remove the key and add it again.

A key is a `tsig-key` record and a secret in the secret store under `tsig-key.<record id>`. The record never holds the secret, a part of it or its length. Both are written or removed in one action, which needs the app's `actions.transactions` and a secret store that can undo a write (the file stores can). If the process dies between the two, a secret without a record can stay in the store, or a record without a secret, which `list` shows as `usable: false`. Neither works as a key. Only the extension's own code can write the record type, so a client cannot create, change or delete a key through the records command. The secret is in no log, no action journal row and no answer but `reveal`'s.

`enter` and `reveal` are credential commands: never journaled, so they are not replayed or queued, and a failure is simply told to the caller.

A backup holds the keys as they were when it was made. After a restore, a key removed since then works again, and one shown since then can be shown once more: look through `transfer.key.list` and remove what should be gone.

## Contributes

Views (with target slots), settings, action types, source types.

## Settings

`manifest.settings` — id, type, default, what it controls.

## Notes / gotchas

A secret store that cannot be read is a fault, not a missing key: it is raised, so a signed message is not answered as if the key were unknown.
