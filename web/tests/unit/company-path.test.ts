import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	companyPathOf,
	isOpenToAnyone,
	isUsableCompanyAddress,
	companySlugOf,
	formerKimMiniPath,
	kimMiniPath,
	localeOfAddress,
	privacyPolicyPath,
	reservedFirstSegments,
	routePathOf,
	termsOfServicePath,
	translatedPageAddress,
	translatedPageOf,
	translatedPages,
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

describe('the English address of a public page', () => {
	test('serves the same route as the Korean address, in English', () => {
		for (const page of translatedPages) {
			const english = translatedPageAddress(page, 'en');
			for (const path of [english, `${english}/`]) {
				expect(routePathOf(path)).toBe(page);
				expect(translatedPageOf(path)).toBe(page);
				expect(localeOfAddress(path)).toBe('en');
				expect(companySlugOf(path)).toBe('');
				expect(wantsCompanyPrefix(path)).toBe(false);
				expect(isOpenToAnyone(path)).toBe(isOpenToAnyone(page));
			}
			expect(translatedPageAddress(page, 'ko')).toBe(page);
			expect(localeOfAddress(page)).toBeUndefined();
		}
		expect(translatedPageAddress('/', 'en')).toBe('/en');
		expect(translatedPageAddress(kimMiniPath, 'en')).toBe('/en/mini');
	});

	test('is never read out of a company address or an app path', () => {
		for (const path of ['/samplecompany', '/samplecompany/mini', '/english', '/en/flow', '/flow']) {
			expect(translatedPageOf(path)).toBeUndefined();
			expect(localeOfAddress(path)).toBeUndefined();
		}
	});

	test('is listed in the sitemap beside the Korean one', () => {
		const sitemap = readFileSync(join(import.meta.dir, '../../static/sitemap.xml'), 'utf8');
		for (const page of translatedPages) {
			const korean = `https://intern.kim${page}`;
			const english = `https://intern.kim${translatedPageAddress(page, 'en')}`;
			for (const address of [korean, english]) {
				const entry = sitemap.split('<url>').find((block) => block.includes(`<loc>${address}</loc>`));
				expect(entry).toContain(`hreflang="ko" href="${korean}"`);
				expect(entry).toContain(`hreflang="en" href="${english}"`);
				expect(entry).toContain(`hreflang="x-default" href="${korean}"`);
			}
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
