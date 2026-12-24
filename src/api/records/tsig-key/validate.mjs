/**
 *
 *	@Project: @cldmv/digby-ext-transfer
 *	@Filename: src/api/records/tsig-key/validate.mjs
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
 * The `tsig-key` record type's validate leaf, called by the framework's record apply with the mutation, the record as
 * it stands and who writes. The rules are `checkKeyWrite` (src/lib/keys.mjs). It only judges: it writes nothing, and a
 * refusal is an answer.
 */

import { checkKeyWrite } from "../../../lib/keys.mjs";

/**
 * @param {object} mutation
 * @param {object|null} current
 * @param {{ caller: object|null, module: string|null }} by
 * @returns {undefined} the fields are written as given
 */
export function validate(mutation, current, by) {
	checkKeyWrite(mutation, current, by);
}
