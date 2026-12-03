/// <reference types="@sveltejs/kit" />
/// <reference lib="webworker" />

import { build, files } from '$service-worker';
import { homePath } from '$lib/home-path';
import { isShippedFile } from '$lib/offline-shell';
import { readArriving } from '$lib/notifications/arriving';
import { openedNotificationMessage } from '$lib/notifications/opened-notification';
import { keepPendingDestination } from '$lib/notifications/pending-destination';

const worker = self as unknown as ServiceWorkerGlobalScope;
const cacheName = 'internkim-assets';
const shipped = new Set([...build, ...files]);
const immutable = new Set(build.filter((path) => path.includes('/_app/immutable/')));

worker.addEventListener('install', (event) => {
	event.waitUntil(
		caches.open(cacheName).then(() => worker.skipWaiting())
	);
});

worker.addEventListener('activate', (event) => {
	legacyCacheNamesPromise = null;
	event.waitUntil(keepRequestedAssets().then(() => worker.clients.claim()));
});

async function keepRequestedAssets(): Promise<void> {
	const cache = await caches.open(cacheName);
	const held = await cache.keys();
	await Promise.all(held.filter((request) => !isShippedFile(request, location.origin, shipped)).map((request) => cache.delete(request)));
}

let legacyCacheNamesPromise: Promise<string[]> | null = null;

function legacyCacheNames(): Promise<string[]> {
	legacyCacheNamesPromise ??= caches
		.keys()
		.then((names) => names.filter((name) => name !== cacheName && name.startsWith('internkim-')))
		.catch(() => {
			legacyCacheNamesPromise = null;
			return [];
		});
	return legacyCacheNamesPromise;
}

async function previouslyCachedAsset(pathname: string): Promise<Response | undefined> {
	const names = await legacyCacheNames();
	if (names.length === 0) return undefined;
	for (const name of names) {
		const previous = await caches.open(name);
		const held = await previous.match(pathname);
		if (held) return held;
	}
	return undefined;
}

async function rememberAsset(cache: Cache, pathname: string, response: Response): Promise<void> {
	try {
		await cache.put(pathname, response);
	} catch (error) {
		console.warn('the static asset could not be cached', error);
	}
}

worker.addEventListener('fetch', (event) => {
	if (!isShippedFile(event.request, location.origin, shipped)) return;
	const backgroundWork: Promise<unknown>[] = [];
	const responsePromise = shippedFile(event.request, (work) => {
		backgroundWork.push(work);
	});
	event.respondWith(responsePromise);
	event.waitUntil(responsePromise.catch(() => undefined).then(() => Promise.all(backgroundWork)));
});

worker.addEventListener('push', (event) => {
	const arriving = readArriving(readPushedJSON(event.data));
	const options: NotificationOptions & { image?: string } = {
		body: arriving.body,
		tag: arriving.tag,
		icon: arriving.icon || '/icon-192.png',
		data: { openPath: arriving.openPath },
		...(arriving.imageURL ? { image: arriving.imageURL } : {})
	};
	event.waitUntil(worker.registration.showNotification(arriving.title, options));
});

function readPushedJSON(pushed: PushMessageData | null): unknown {
	if (!pushed) return null;
	try {
		return pushed.json();
	} catch {
		return null;
	}
}

worker.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const openPath = (event.notification.data as { openPath?: string } | null)?.openPath ?? homePath;
	event.waitUntil(openTheApp(openPath));
});

async function openTheApp(openPath: string): Promise<void> {
	await keepPendingDestination(openPath);
	const open = await worker.clients.matchAll({ type: 'window', includeUncontrolled: true });
	const here = open.find((client) => new URL(client.url).origin === location.origin);
	if (here) {
		await here.focus();
		here.postMessage({ type: openedNotificationMessage, openPath });
		return;
	}
	await worker.clients.openWindow(homePath);
}

async function shippedFile(request: Request, waitUntil: (work: Promise<unknown>) => void): Promise<Response> {
	const cache = await caches.open(cacheName);
	const pathname = new URL(request.url).pathname;
	const held = await cache.match(pathname);
	if (immutable.has(pathname)) {
		if (held) return held;
		const previous = await previouslyCachedAsset(pathname);
		if (previous) {
			waitUntil(rememberAsset(cache, pathname, previous.clone()));
			return previous;
		}
	}

	let response: Response;
	try {
		response = await fetch(request);
	} catch (error) {
		if (held) return held;
		const previous = await previouslyCachedAsset(pathname);
		if (previous) return previous;
		throw error;
	}
	if (response.ok) waitUntil(rememberAsset(cache, pathname, response.clone()));
	return response;
}
