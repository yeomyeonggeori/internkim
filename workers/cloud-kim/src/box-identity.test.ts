import { expect, test } from 'bun:test';
import { identityDocumentOf } from './box-identity';
import fixture from './box-identity-fixture.json';

test('the document handed to the box is the one internal/box reads its keys from', () => {
	expect(identityDocumentOf(fixture.identity)).toBe(fixture.document);
});
