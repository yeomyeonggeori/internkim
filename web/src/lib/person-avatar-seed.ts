export type AvatarIdentityDirectory = {
	memberOfEmail: Map<string, string>;
	externalsOfMember: Map<string, string[]>;
};

export type AvatarIdentityIndex = {
	emailOfMember: Map<string, string>;
	memberOfExternal: Map<string, string>;
};

export function createAvatarIdentityIndex(directory: AvatarIdentityDirectory | null): AvatarIdentityIndex | null {
	if (!directory) return null;
	const emailOfMember = new Map<string, string>();
	for (const [email, memberID] of directory.memberOfEmail) {
		if (memberID && email && !emailOfMember.has(memberID)) {
			emailOfMember.set(memberID, email.trim().toLowerCase());
		}
	}
	const memberOfExternal = new Map<string, string>();
	for (const [memberID, externals] of directory.externalsOfMember) {
		for (const externalID of externals) {
			if (externalID && !memberOfExternal.has(externalID)) {
				memberOfExternal.set(externalID, memberID);
			}
		}
	}
	return { emailOfMember, memberOfExternal };
}

export function canonicalPersonSeed(
	person: { email?: string; memberID?: string; externalID?: string },
	index: AvatarIdentityIndex | null
): string {
	const directEmail = (person.email ?? '').trim().toLowerCase();
	if (directEmail) return directEmail;
	const externalID = (person.externalID ?? '').trim();
	const memberID = (person.memberID ?? '').trim() || (externalID ? (index?.memberOfExternal.get(externalID) ?? '') : '');
	if (memberID) {
		return index?.emailOfMember.get(memberID) || memberID;
	}
	return externalID;
}

export function personAvatarSeed(email: string, seed: string, name: string): string {
	return email.trim().toLowerCase() || seed.trim() || name.trim() || '?';
}
