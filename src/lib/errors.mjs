/**
 *
 *	@Project: @cldmv/digby-ext-transfer
 *	@Filename: src/lib/errors.mjs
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
 * @fileoverview The refusals of this extension. Each one is an ANSWER (rummage docs/actions.md): it goes back to the
 * caller and undoes the action, and is never retried. A message names the field and the rule. It never repeats what
 * the caller typed: a secret typed into the wrong box would otherwise be written down with the refusal.
 */

import { answer } from "@cldmv/rummage/answer";

/** The codes. A name that is already taken is refused by rummage itself (the record type's `unique`). */
export const TransferErrorCode = Object.freeze({
	BAD_NAME: "BAD_NAME",
	BAD_ALGORITHM: "BAD_ALGORITHM",
	BAD_SECRET: "BAD_SECRET",
	NOT_FOUND: "NOT_FOUND",
	ALREADY_REVEALED: "ALREADY_REVEALED",
	NO_SECRET: "NO_SECRET",
	NOT_OURS: "NOT_OURS",
	BAD_WRITE: "BAD_WRITE"
});

/**
 * @param {string} code - one of {@link TransferErrorCode}
 * @param {string} message
 * @param {string} [field] - the field the refusal is about
 * @returns {Error} the answer to throw
 */
export function refusal(code, message, field) {
	return answer(code, message, field ? { field } : {});
}
