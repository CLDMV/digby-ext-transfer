/**
 *
 *	@Project: @cldmv/digby-ext-transfer
 *	@Filename: src/lib/algorithms.mjs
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
 * @fileoverview The one table of TSIG algorithms (RFC 8945 section 6): HMAC with SHA-256, SHA-384 and SHA-512. SHA-1
 * and MD5 are left out on purpose. `length` is the output of the hash in octets, which is also the length of a secret
 * made here.
 */

import { nameOf } from "./codec.mjs";

export const ALGORITHMS = Object.freeze(
	[
		{ name: "hmac-sha256.", hash: "sha256", length: 32 },
		{ name: "hmac-sha384.", hash: "sha384", length: 48 },
		{ name: "hmac-sha512.", hash: "sha512", length: 64 }
	].map((entry) => Object.freeze(entry))
);

export const DEFAULT_ALGORITHM = ALGORITHMS[0].name;

/**
 * The algorithm a name means, compared as domain names are.
 * @param {unknown} text
 * @returns {{ name: string, hash: string, length: number }|null}
 */
export function algorithmOf(text) {
	const given = nameOf(text);
	if (given === null) return null;
	return ALGORITHMS.find((entry) => nameOf(entry.name).key === given.key) ?? null;
}
