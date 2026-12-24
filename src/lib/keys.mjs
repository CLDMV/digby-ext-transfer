/**
 *
 *	@Project: @cldmv/digby-ext-transfer
 *	@Filename: src/lib/keys.mjs
 *	@Date: 2026-12-24T01:39:06-08:00 (1798105146)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-24T01:39:06-08:00 (1798105146)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview The keys for signed zone copies (CLDMV/digby#27).
 *
 * A key is a `tsig-key` record (name, folded name, algorithm, when and how it came, whether its secret has been shown)
 * and a secret in the secret store under `tsig-key.<record id>`, as base64. No record field holds the secret, a part of
 * it or its length. Every change of both is made by one command, so it is one action: both happen or neither does.
 *
 * Nothing is kept in memory: every use reads the record and the secret again, so a removed key is dead at once. A
 * store that cannot be read throws; it is never "no such key".
 */

import { randomBytes } from "node:crypto";
import { UUID } from "@cldmv/rummage/uuid";
import { ALGORITHMS, DEFAULT_ALGORITHM, algorithmOf } from "./algorithms.mjs";
import { nameOf } from "./codec.mjs";
import { TransferErrorCode, refusal } from "./errors.mjs";

/** The record type. */
const TYPE = "tsig-key";
/** The writer the record type admits. */
const SELF_MODULE = "@cldmv/digby-ext-transfer";
/** The fields of a new record, sorted. */
const FIELDS = ["algorithm", "key", "made", "name", "origin", "revealed"];
/** An entered secret's length in octets. */
const SECRET_MIN = 16;
const SECRET_MAX = 256;

const secretKeyOf = (id) => `tsig-key.${id}`;

/**
 * Why this key's secret may not be shown, or null when it may. The one answer for `reveal` and for the record type's
 * gate: `revealed` goes from false to true once. An entered secret starts as shown.
 * @param {{ revealed: boolean }} record
 * @returns {Error|null}
 */
function revealRefusal(record) {
	if (record.revealed === false) return null;
	return refusal(TransferErrorCode.ALREADY_REVEALED, "This key's secret was already shown, or was typed in. It is not shown again.", "name");
}

/** Whether a new key's secret counts as shown: an entered one was typed by someone who has it. */
const startsRevealed = (origin) => origin === "entered";

/** Whether the fields of a create are a whole, well-formed key record and nothing else. */
function isKeyRecord(fields) {
	if (Object.keys(fields ?? {}).sort().join() !== FIELDS.join()) return false;
	const id = nameOf(fields.name);
	return (
		id !== null &&
		id.name === fields.name &&
		id.key === fields.key &&
		ALGORITHMS.some((entry) => entry.name === fields.algorithm) &&
		(fields.origin === "made" || fields.origin === "entered") &&
		fields.revealed === startsRevealed(fields.origin) &&
		Number.isSafeInteger(fields.made)
	);
}

/**
 * The gate of the record type: clients can write record types directly, so every write that does not come from this
 * extension is refused, an administrator's included. After creation only `revealed` changes.
 * @param {{ op: string, fields?: object }} mutation
 * @param {object|null} current
 * @param {{ module: string|null }} by
 * @throws {Error} the refusal
 */
export function checkKeyWrite(mutation, current, by) {
	if (by?.module !== SELF_MODULE) {
		throw refusal(TransferErrorCode.NOT_OURS, "Keys are made, entered, shown and removed only with the transfer extension's commands.");
	}
	const { op, fields } = mutation;
	if (op === "delete") return;
	if (op === "create" && isKeyRecord(fields)) return;
	if (op === "update" && Object.keys(fields ?? {}).join() === "revealed" && fields.revealed === true) {
		const why = revealRefusal(current);
		if (why) throw why;
		return;
	}
	throw refusal(TransferErrorCode.BAD_WRITE, "A key is created whole, and after that only marked as shown.");
}

/** The octets of a secret given as strict base64 (no white space, padded, no spare bits), or null. */
function octetsOf(text) {
	if (typeof text !== "string") return null;
	const octets = Buffer.from(text, "base64");
	return octets.toString("base64") === text ? octets : null;
}

function nameGiven(input) {
	const id = nameOf(input?.name);
	if (id === null) throw refusal(TransferErrorCode.BAD_NAME, "name: a domain name other than the root is needed.", "name");
	return id;
}

function algorithmGiven(input) {
	const algorithm = algorithmOf(input?.algorithm ?? DEFAULT_ALGORITHM);
	if (algorithm === null) {
		throw refusal(TransferErrorCode.BAD_ALGORITHM, "algorithm: hmac-sha256, hmac-sha384 or hmac-sha512 is needed.", "algorithm");
	}
	return algorithm;
}

/**
 * The keys over a record store and a secret store. The commands among these need the administrator check of their
 * registration; nothing here asks who is calling.
 * @param {object} deps
 * @param {{ find: Function, query: Function, apply: Function }} deps.records - `self.host.records`
 * @param {{ get: Function, set: Function }} deps.secrets - `context.secrets`
 */
export function createKeys({ records, secrets }) {
	const byKey = async (key) => (await records.find(TYPE, { key }))[0] ?? null;

	/** A record's secret as base64, or null when the store has none. */
	const secretOf = async (record) => (await secrets.get(secretKeyOf(record.id), { strict: true })) ?? null;

	/**
	 * Whether a record's secret is there and can be read. One that is stored and cannot be decrypted is not usable either,
	 * and the list must still name its key, so that it can be removed. Any other fault goes on up.
	 */
	async function isUsable(record) {
		try {
			return (await secretOf(record)) !== null;
		} catch (err) {
			if (err?.code !== "secret-unreadable") throw err;
			return false;
		}
	}

	async function writeSecret(id, value) {
		if ((await secrets.set(secretKeyOf(id), value)) !== true) throw new Error("the secret store did not take the write");
	}

	async function existing(input) {
		const record = await byKey(nameGiven(input).key);
		if (record === null) throw refusal(TransferErrorCode.NOT_FOUND, "name: there is no key with this name.", "name");
		return record;
	}

	/** Record and secret of a new key. A name that is taken is refused by the record type's `unique`, before the secret. */
	async function add({ name, key }, algorithm, origin, secret) {
		const { record } = await records.apply({
			recordType: TYPE,
			op: "create",
			id: UUID.TB().toString(),
			fields: { name, key, algorithm: algorithm.name, made: Date.now(), origin, revealed: startsRevealed(origin) }
		});
		await writeSecret(record.id, secret);
		return { name, algorithm: algorithm.name };
	}

	return {
		/** A new key with a secret made here. The secret is not in the answer. */
		async make(input) {
			const id = nameGiven(input);
			const algorithm = algorithmGiven(input);
			return add(id, algorithm, "made", randomBytes(algorithm.length).toString("base64"));
		},

		/** A new key with a secret made on the other server. It is never shown. */
		async enter(input) {
			const id = nameGiven(input);
			const algorithm = algorithmGiven(input);
			const octets = octetsOf(input?.secret);
			if (octets === null) {
				throw refusal(TransferErrorCode.BAD_SECRET, "secret: base64 is needed, with its padding and without spaces or line breaks.", "secret");
			}
			if (octets.length < SECRET_MIN || octets.length > SECRET_MAX) {
				throw refusal(TransferErrorCode.BAD_SECRET, `secret: ${SECRET_MIN} to ${SECRET_MAX} octets are needed.`, "secret");
			}
			return add(id, algorithm, "entered", input.secret);
		},

		/** The secret of a made key, once. */
		async reveal(input) {
			const record = await existing(input);
			const why = revealRefusal(record);
			if (why) throw why;
			const { status } = await records.apply({ recordType: TYPE, op: "update", id: record.id, fields: { revealed: true } });
			// Two at once: the gate refuses the second when it sees the mark, and the store answers `noop` when the mark came
			// in after the gate. Either way only the write that set the mark goes on to the secret.
			if (status !== "applied") throw revealRefusal({ revealed: true });
			const secret = await secretOf(record);
			// thrown inside the action, so the mark above is undone with it
			if (secret === null) throw refusal(TransferErrorCode.NO_SECRET, "This key has no secret any more. Remove it and make a new one.", "name");
			return { name: record.name, algorithm: record.algorithm, secret };
		},

		/** Every key, without secrets. `usable` is false for a record whose secret is gone. */
		async list() {
			const rows = await records.query(TYPE, {});
			const out = [];
			for (const record of [...rows].sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1))) {
				const { name, algorithm, made, origin, revealed } = record;
				out.push({ name, algorithm, made, origin, revealed, usable: await isUsable(record) });
			}
			return out;
		},

		/** Record and secret go together. */
		async remove(input) {
			const record = await existing(input);
			await records.apply({ recordType: TYPE, op: "delete", id: record.id });
			await writeSecret(record.id, null);
			return { name: record.name };
		},

		/**
		 * The key a signed message names, for `check`. A key belongs to one name and one algorithm.
		 * @param {string} name
		 * @param {string} algorithm
		 * @returns {Promise<{ name: string, algorithm: string, secret: Buffer }|null>}
		 */
		async keyFor(name, algorithm) {
			const id = nameOf(name);
			const wanted = algorithmOf(algorithm);
			if (id === null || wanted === null) return null;
			const record = await byKey(id.key);
			if (record === null || record.algorithm !== wanted.name) return null;
			const secret = await secretOf(record);
			return secret === null ? null : { name: record.name, algorithm: record.algorithm, secret: Buffer.from(secret, "base64") };
		}
	};
}
