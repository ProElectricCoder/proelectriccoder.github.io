// Which stored records belong to `owner`, and which need to be stamped: pure, so it can be tested
export function pickOwned(records, owner) {
	const keep = [], adopt = [];
	for (const r of records) {
		if (r.owner == null) { if (owner !== 'guest') adopt.push(r); keep.push(r); }   // legacy chat
		else if (r.owner === owner) keep.push(r);
	}
	return { keep, adopt };
}
