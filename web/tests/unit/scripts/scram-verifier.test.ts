import { expect, test } from 'bun:test';
import { scramVerifierOf } from '../../../scripts/scram-verifier';

// RFC 7677, section 3: user "user", password "pencil"
const salt = Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64');

test('the verifier is the one PostgreSQL keeps for the exchange RFC 7677 prints', () => {
	expect(scramVerifierOf('pencil', salt)).toBe(
		'SCRAM-SHA-256$4096:W22ZaJ0SNY7soEsUEjb6gQ==$WG5d8oPm3OtcPnkdi4Uo7BkeZkBFzpcXkuLmtbsT4qY=:wfPLwcE6nTWhTAmQ7tl2KeoiWGPlZqQxSrmfPwDl2dU='
	);
});

test('two verifiers of one password differ, and neither holds it', () => {
	const [first, second] = [scramVerifierOf('sample-password'), scramVerifierOf('sample-password')];
	expect(first).not.toBe(second);
	expect(first).not.toContain('sample-password');
});
