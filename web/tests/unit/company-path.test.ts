import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
	companyPathOf,
	isOpenToAnyone,
	isUsableCompanyAddress,
	companySlugOf,
	formerKimMiniPath,
	kimMiniPath,
	privacyPolicyPath,
	reservedFirstSegments,
	routePathOf,
	termsOfServicePath,
	translatedPageAddress,
	translatedPageAt,
	wantsCompanyPrefix
} from '../../src/lib/company-path';

describe('the company slug in the path', () => {
	test('reads the slug a company address leads with', () => {
		expect(companySlugOf('/samplecompany/flow')).toBe('samplecompany');
		expect(companySlugOf('/samplecompany')).toBe('samplecompany');
	});

	test('does not read a route name as a slug', () => {
		expect(companySlugOf('/flow')).toBe('');
		expect(companySlugOf('/crm')).toBe('');
		expect(companySlugOf('/files/api/roots')).toBe('');
		expect(companySlugOf('/auth/claim')).toBe('');
	});

	test('does not read something the wrong shape as a slug', () => {
		expect(companySlugOf('/A')).toBe('');
		expect(companySlugOf('/-leading')).toBe('');
		expect(companySlugOf('/')).toBe('');
	});
});

describe('routing a company path to the route that serves it', () => {
	test('serves the privacy policy and the terms of service without a company or login', () => {
		expect(privacyPolicyPath).toBe('/privacy');
		expect(termsOfServicePath).toBe('/terms');
		for (const page of [privacyPolicyPath, termsOfServicePath]) {
			for (const path of [page, `${page}/`]) {
				expect(companySlugOf(path)).toBe('');
				expect(routePathOf(path)).toBe(path);
				expect(isOpenToAnyone(path)).toBe(true);
				expect(wantsCompanyPrefix(path)).toBe(false);
			}
		}
		expect(isOpenToAnyone('/privacy-export')).toBe(false);
		expect(isOpenToAnyone('/termsheet')).toBe(false);
	});

	test('serves the public Kim mini page without a company or login', () => {
		for (const path of [kimMiniPath, `${kimMiniPath}/`, formerKimMiniPath]) {
			expect(companySlugOf(path)).toBe('');
			expect(routePathOf(path)).toBe(path);
			expect(isOpenToAnyone(path)).toBe(true);
			expect(wantsCompanyPrefix(path)).toBe(false);
		}
		expect(isUsableCompanyAddress('mini')).toBe(false);
		expect(isUsableCompanyAddress('kimmini')).toBe(false);
		expect(isOpenToAnyone('/minis')).toBe(false);
	});

	test('takes the slug off the front', () => {
		expect(routePathOf('/samplecompany/flow')).toBe('/flow');
		expect(routePathOf('/samplecompany/files/api/roots')).toBe('/files/api/roots');
	});

	test('sends a bare company address to the root route', () => {
		expect(routePathOf('/samplecompany')).toBe('/');
	});

	test('leaves a path that names no company alone', () => {
		expect(routePathOf('/flow')).toBe('/flow');
		expect(routePathOf('/crm')).toBe('/crm');
		expect(routePathOf('/api/company')).toBe('/api/company');
		expect(routePathOf('/')).toBe('/');
	});
});

describe('a public page with an address for each language', () => {
	test.each([
		['/', '/', 'ko'],
		['/en', '/', 'en'],
		['/en/', '/', 'en'],
		['/mini', '/mini', 'ko'],
		['/en/mini', '/mini', 'en'],
		['/en/mini/', '/mini', 'en']
	])('%s serves %s in %s', (pathname, page, locale) => {
		expect(translatedPageAt(pathname)).toMatchObject({ page, locale });
		expect(routePathOf(pathname)).toBe(page);
		expect(companySlugOf(pathname)).toBe('');
		expect(wantsCompanyPrefix(pathname)).toBe(false);
		expect(isOpenToAnyone(pathname)).toBe(isOpenToAnyone(page));
	});

	test('is found by its page and language', () => {
		expect(translatedPageAddress('/', 'ko')).toBe('/');
		expect(translatedPageAddress('/', 'en')).toBe('/en');
		expect(translatedPageAddress(kimMiniPath, 'ko')).toBe('/mini');
		expect(translatedPageAddress(kimMiniPath, 'en')).toBe('/en/mini');
	});

	test('is never read out of a company address or an app path', () => {
		for (const path of ['/samplecompany', '/samplecompany/mini', '/english', '/en/flow', '/flow']) {
			expect(translatedPageAt(path)).toBeUndefined();
		}
	});
});

describe('building a company path', () => {
	test('puts the slug in front', () => {
		expect(companyPathOf('samplecompany', '/flow')).toBe('/samplecompany/flow');
		expect(companyPathOf('samplecompany', '/')).toBe('/samplecompany');
	});

	test('leaves the path alone when no company is known yet', () => {
		expect(companyPathOf('', '/flow')).toBe('/flow');
	});

	test('round-trips with the routing it is the inverse of', () => {
		for (const path of ['/flow', '/crm', '/files/api/roots', '/attendance']) {
			expect(routePathOf(companyPathOf('samplecompany', path))).toBe(path);
		}
	});
});

describe('the reserved segments', () => {
	test('name every top-level route, so none is mistaken for a company', () => {
		const routeDirectories = readdirSync(join(import.meta.dir, '../../src/routes'), {
			withFileTypes: true
		})
			.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
			.map((entry) => entry.name)
			.sort();

		expect(reservedFirstSegments.slice().sort()).toEqual(routeDirectories);
	});
});

describe('an address a company may take', () => {
	test('is a slug that names no route of the app', () => {
		expect(isUsableCompanyAddress('samplecompany')).toBe(true);
		expect(isUsableCompanyAddress('settings')).toBe(false);
		expect(isUsableCompanyAddress('start')).toBe(false);
	});

	test('is never the privacy policy or the terms of service', () => {
		expect(isUsableCompanyAddress('privacy')).toBe(false);
		expect(isUsableCompanyAddress('terms')).toBe(false);
	});

	test('keeps to the shape the record allows', () => {
		expect(isUsableCompanyAddress('ab')).toBe(false);
		expect(isUsableCompanyAddress('sample-')).toBe(false);
		expect(isUsableCompanyAddress('Sample')).toBe(false);
	});
});

describe('paths that still need a company in front of them', () => {
	test('asks for a prefix on an app path that has none', () => {
		expect(wantsCompanyPrefix('/flow')).toBe(true);
		expect(wantsCompanyPrefix('/files/api/roots')).toBe(true);
	});

	test('leaves a path that already names a company alone', () => {
		expect(wantsCompanyPrefix('/samplecompany/flow')).toBe(false);
	});

	test('leaves signing in and founding a company outside any company', () => {
		expect(wantsCompanyPrefix('/auth/claim')).toBe(false);
		expect(wantsCompanyPrefix('/start')).toBe(false);
		expect(wantsCompanyPrefix('/api/company')).toBe(false);
	});

	test('leaves the apple manifest outside any company', () => {
		expect(wantsCompanyPrefix('/manifest-apple.webmanifest')).toBe(false);
	});

	test('leaves the root alone, because it names no app', () => {
		expect(wantsCompanyPrefix('/')).toBe(false);
	});
});
