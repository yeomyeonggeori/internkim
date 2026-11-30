import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { hiddenValueMarker } from '../../src/lib/server/residual-personal-data';

const substitutions = readFileSync(join(import.meta.dir, '..', '..', '..', 'internal', 'personaldata', 'substitutions.go'), 'utf8');

function markerTheModelRouteWrites(): string {
	const declared = /const HiddenValueMarker = "([^"]+)"/.exec(substitutions);
	if (!declared) throw new Error('internal/personaldata/substitutions.go no longer declares HiddenValueMarker');
	return declared[1];
}

describe('the marker for a value the model route removed', () => {
	test('is the one the residual check question explains', () => {
		expect(markerTheModelRouteWrites()).toBe(hiddenValueMarker);
	});
});
