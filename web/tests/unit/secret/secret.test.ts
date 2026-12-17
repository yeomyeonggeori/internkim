import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { SealedSecret } from '../../../src/lib/company/box';
import { boxSealingSuite, base64URLOf, bytesOfBase64URL } from '../../../src/lib/company/seal-to-box';
import { openedBy } from '../company/open-from-box';
import {
	SecretBindingKind,
	SecretOwner,
	boundSecretBinding,
	readSecretRequirement,
	sealSecretField,
	secretFieldsFault,
	secretPurposeOf
} from '../../../src/lib/secret/secret';

type SealedValue = { value: string; sealed: SealedSecret };

type SecretFixture = {
	boxSecretKey: string;
	companyID: string;
	memberID: string;
	name: string;
	field: string;
	binding: { kind: SecretBindingKind; target: string };
	requester: SealedValue;
	company: SealedValue;
};

const sealing = { companyID: 'company-a', memberID: 'member-a', sealingKey: '' };
const github = { kind: SecretBindingKind.Origin, target: 'https://github.com' };
const membersGitHub = { owner: SecretOwner.Requester, name: 'github', binding: github };
const companysGitHub = { ...membersGitHub, owner: SecretOwner.Company };

describe('binding a secret to the one place it may be used', () => {
	test('a site is bound by its https origin, however it was written', () => {
		expect(boundSecretBinding(SecretBindingKind.Origin, 'github.com')).toEqual(github);
		expect(boundSecretBinding(SecretBindingKind.Origin, 'https://github.com/login?next=/')).toEqual(github);
		expect(boundSecretBinding(SecretBindingKind.Origin, 'http://github.com')).toBeNull();
		expect(boundSecretBinding(SecretBindingKind.Origin, 'https://user:pass@github.com')).toBeNull();
	});

	test('a server is bound by its lowercase name and port, and an app by its name', () => {
		expect(boundSecretBinding(SecretBindingKind.Host, 'IMAP.Example.com:993')).toEqual({ kind: SecretBindingKind.Host, target: 'imap.example.com:993' });
		expect(boundSecretBinding(SecretBindingKind.Host, 'imap.example.com/inbox')).toBeNull();
		expect(boundSecretBinding(SecretBindingKind.App, ' 키체인 접근 ')).toEqual({ kind: SecretBindingKind.App, target: '키체인 접근' });
	});

	test('a secret withholds something and labels each field once', () => {
		expect(secretFieldsFault(['아이디'], ['비밀번호'])).toBeNull();
		expect(secretFieldsFault(['아이디'], [])).not.toBeNull();
		expect(secretFieldsFault(['비밀번호'], ['비밀번호'])).not.toBeNull();
	});

	test('a requirement the page cannot bind is read as none', () => {
		const offered = { name: 'naver', purpose: '네이버 메일', bindingKind: 'host', bindingTarget: 'imap.naver.com:993', plainFields: null, secretFields: ['앱 비밀번호'] };
		expect(readSecretRequirement(offered)?.plainFields).toEqual([]);
		expect(readSecretRequirement(offered)?.owner).toBe(SecretOwner.Requester);
		expect(readSecretRequirement({ ...offered, owner: 'company' })?.owner).toBe(SecretOwner.Company);
		expect(readSecretRequirement({ ...offered, owner: 'colleague' })).toBeNull();
		expect(readSecretRequirement({ ...offered, bindingKind: 'origin', bindingTarget: 'ftp://naver.com' })).toBeNull();
		expect(readSecretRequirement({ ...offered, secretFields: [] })).toBeNull();
	});
});

describe('sealing a secret in the browser', () => {
	test('the seal names the company, the member, the secret, the field and the binding', () => {
		const purpose = secretPurposeOf(sealing, membersGitHub, '비밀번호');
		const other = secretPurposeOf({ ...sealing, memberID: 'member-b' }, membersGitHub, '비밀번호');

		expect(purpose.information).toBe('internkim secret');
		expect(purpose.additionalData).toBe('9:company-a8:member-a6:secret6:github12:비밀번호6:origin18:https://github.com');
		expect(other.additionalData).not.toBe(purpose.additionalData);
	});

	test('a company secret\'s seal names the company in the member\'s place, so no member\'s seal opens it', () => {
		const purpose = secretPurposeOf(sealing, companysGitHub, '비밀번호');

		expect(purpose.additionalData).toBe('9:company-a9:company-a6:secret6:github12:비밀번호6:origin18:https://github.com');
	});

	test('the secrets the box side opens in its tests open here for the same purpose, a member\'s and the company\'s', async () => {
		const fixture: SecretFixture = JSON.parse(readFileSync(new URL('../../../../internal/box/testdata/sealed-secret.json', import.meta.url), 'utf8'));
		const fixtureSealing = { companyID: fixture.companyID, memberID: fixture.memberID, sealingKey: fixture.requester.sealed.recipient };
		const boxSecretKey = bytesOfBase64URL(fixture.boxSecretKey);
		const placeOwnedBy = (owner: SecretOwner) => ({ owner, name: fixture.name, binding: fixture.binding });

		const membersPurpose = secretPurposeOf(fixtureSealing, placeOwnedBy(SecretOwner.Requester), fixture.field);
		const companysPurpose = secretPurposeOf(fixtureSealing, placeOwnedBy(SecretOwner.Company), fixture.field);

		expect(await openedBy(boxSecretKey, fixture.requester.sealed, membersPurpose)).toBe(fixture.requester.value);
		expect(await openedBy(boxSecretKey, fixture.company.sealed, companysPurpose)).toBe(fixture.company.value);
	});

	test('a sealed field opens only under the purpose it was sealed for', async () => {
		const recipient = await boxSealingSuite.kem.generateKeyPair();
		const sealingKey = base64URLOf(new Uint8Array(await boxSealingSuite.kem.serializePublicKey(recipient.publicKey)));
		const owner = { ...sealing, sealingKey };

		const sealed = await sealSecretField('correct horse battery', owner, membersGitHub, '비밀번호');
		const purpose = secretPurposeOf(owner, membersGitHub, '비밀번호');
		const opened = await boxSealingSuite.open(
			{ recipientKey: recipient, enc: bytesOfBase64URL(sealed.enc), info: new TextEncoder().encode(purpose.information) },
			bytesOfBase64URL(sealed.ciphertext),
			new TextEncoder().encode(purpose.additionalData)
		);

		expect(sealed.recipient).toBe(sealingKey);
		expect(new TextDecoder().decode(opened)).toBe('correct horse battery');
		const elsewhere = secretPurposeOf(owner, { ...membersGitHub, binding: { kind: SecretBindingKind.Origin, target: 'https://github.example.net' } }, '비밀번호');
		await expect(
			boxSealingSuite.open(
				{ recipientKey: recipient, enc: bytesOfBase64URL(sealed.enc), info: new TextEncoder().encode(elsewhere.information) },
				bytesOfBase64URL(sealed.ciphertext),
				new TextEncoder().encode(elsewhere.additionalData)
			)
		).rejects.toThrow();
	});
});
