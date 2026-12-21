import { userFacingFailure } from '$lib/user-facing-failure';
import { getContext, setContext } from 'svelte';
import { createScopedCache } from '$lib/cache/scoped-cache';
import {
	fetchWorkspaceRoots,
	listWorkspaceDirectory,
	uploadWorkspaceFiles,
	type WorkspaceEntry,
	type WorkspaceRoot
} from './files-api';
import { workspaceBreadcrumbs, type WorkspaceBreadcrumb } from './files-path';
import { isFilesAccessDenied } from './files-read-error';
import { HostUnreachableError } from '$lib/host-bridge';

const filesStateKey = Symbol('files');

type FilesScopeCache = {
	roots: WorkspaceRoot[];
	currentRoot: WorkspaceRoot | null;
	currentPath: string;
	childrenByRoot: Map<string, Record<string, WorkspaceEntry[]>>;
};

const filesCacheByScope = createScopedCache<FilesScopeCache>({ maxEntries: 4 });

function getOrCreateScopeCache(scope: string): FilesScopeCache {
	let entry = filesCacheByScope.get(scope);
	if (!entry) {
		entry = { roots: [], currentRoot: null, currentPath: '', childrenByRoot: new Map() };
		filesCacheByScope.set(scope, entry);
	}
	return entry;
}

export function clearFilesCache(scope?: string): void {
	if (!scope) {
		filesCacheByScope.clear();
		return;
	}
	filesCacheByScope.delete(scope);
}

export class FilesState {
	roots = $state<WorkspaceRoot[]>([]);
	currentRoot = $state<WorkspaceRoot | null>(null);
	currentPath = $state<string>('');
	selectedFile = $state<WorkspaceEntry | null>(null);
	childrenCache = $state<Record<string, WorkspaceEntry[]>>({});
	loadingPaths = $state<Record<string, boolean>>({});
	isLoading = $state<boolean>(true);
	isUploading = $state<boolean>(false);
	uploadedFraction = $state<number>(0);
	errorMessage = $state<string>('');

	private loadFailedMessage: string;
	private companyComputerOfflineMessage: string;
	private cacheScope: string;
	private rootChildrenCaches = new Map<string, Record<string, WorkspaceEntry[]>>();
	private directoryGeneration = 0;
	private loadingPathGenerations: Record<string, number> = {};

	constructor(loadFailedMessage: string, companyComputerOfflineMessage = loadFailedMessage, cacheScope = '') {
		this.loadFailedMessage = loadFailedMessage;
		this.companyComputerOfflineMessage = companyComputerOfflineMessage;
		this.cacheScope = cacheScope;
		const cached = cacheScope ? filesCacheByScope.get(cacheScope) : undefined;
		if (cached && cached.roots.length > 0) {
			this.roots = cached.roots;
			this.currentRoot = cached.currentRoot ?? cached.roots[0] ?? null;
			this.currentPath = cached.currentPath || this.currentRoot?.agentPath || '';
			this.rootChildrenCaches = cached.childrenByRoot;
			const rootCache = this.currentRoot ? cached.childrenByRoot.get(this.currentRoot.agentPath) : undefined;
			this.childrenCache = rootCache ? { ...rootCache } : {};
			this.isLoading = !(this.currentPath && this.currentPath in this.childrenCache);
		}
	}

	get currentEntries(): WorkspaceEntry[] {
		return this.childrenCache[this.currentPath] ?? [];
	}

	get isAwaitingEntries(): boolean {
		if (this.currentPath in this.childrenCache) return false;
		return this.isLoading || this.isLoadingPath(this.currentPath);
	}

	get knownEntryCount(): number | undefined {
		return Object.values(this.childrenCache)
			.flat()
			.find((entry) => entry.agentPath === this.currentPath)?.entryCount;
	}

	get breadcrumbs(): WorkspaceBreadcrumb[] {
		if (!this.currentRoot) return [];
		return workspaceBreadcrumbs(this.currentRoot, this.currentPath);
	}

	private persistScopeCache(): void {
		if (!this.cacheScope) return;
		const entry = getOrCreateScopeCache(this.cacheScope);
		entry.roots = this.roots;
		entry.currentRoot = this.currentRoot;
		entry.currentPath = this.currentPath;
		entry.childrenByRoot = this.rootChildrenCaches;
	}

	private cacheForRoot(rootPath: string): Record<string, WorkspaceEntry[]> {
		let cache = this.rootChildrenCaches.get(rootPath);
		if (!cache) {
			cache = {};
			this.rootChildrenCaches.set(rootPath, cache);
		}
		return cache;
	}

	async loadRoots() {
		const hadCachedContent = this.roots.length > 0 && Boolean(this.currentPath && this.currentPath in this.childrenCache);
		this.isLoading = !hadCachedContent;
		this.errorMessage = '';
		try {
			const loadedRoots = await fetchWorkspaceRoots();
			this.roots = loadedRoots;
			if (loadedRoots.length > 0) {
				const matchingCurrent = this.currentRoot
					? loadedRoots.find((candidate) => candidate.agentPath === this.currentRoot?.agentPath)
					: undefined;
				if (matchingCurrent && this.currentPath.startsWith(matchingCurrent.agentPath)) {
					this.currentRoot = matchingCurrent;
					this.persistScopeCache();
					await this.loadChildren(this.currentPath, true);
				} else {
					await this.openRoot(loadedRoots[0]);
				}
			} else {
				this.currentRoot = null;
				this.currentPath = '';
				this.childrenCache = {};
				this.persistScopeCache();
			}
		} catch (error) {
			if (isFilesAccessDenied(error)) {
				this.roots = [];
				this.currentRoot = null;
				this.currentPath = '';
				this.childrenCache = {};
				this.rootChildrenCaches.clear();
				this.selectedFile = null;
				if (this.cacheScope) clearFilesCache(this.cacheScope);
			}
			this.errorMessage = this.errorText(error);
		} finally {
			this.isLoading = false;
		}
	}

	async revalidate() {
		await this.loadRoots();
	}

	async openRoot(root: WorkspaceRoot) {
		this.directoryGeneration += 1;
		this.currentRoot = root;
		this.currentPath = root.agentPath;
		this.selectedFile = null;
		const rootCache = this.cacheForRoot(root.agentPath);
		this.childrenCache = { ...rootCache };
		this.persistScopeCache();
		const hasCachedRootEntries = root.agentPath in this.childrenCache;
		this.isLoading = !hasCachedRootEntries;
		try {
			await this.loadChildren(root.agentPath, true);
		} finally {
			this.isLoading = false;
		}
	}

	async loadChildren(path: string, refresh = false) {
		if ((!refresh && path in this.childrenCache) || (this.loadingPaths[path] && this.loadingPathGenerations[path] === this.directoryGeneration)) return;
		const generation = this.directoryGeneration;
		const activeRootPath = this.currentRoot?.agentPath ?? '';
		this.loadingPaths[path] = true;
		this.loadingPathGenerations[path] = generation;
		this.errorMessage = '';
		try {
			const entries = await listWorkspaceDirectory(path);
			if (generation !== this.directoryGeneration) return;
			this.childrenCache[path] = entries;
			if (activeRootPath) {
				this.cacheForRoot(activeRootPath)[path] = entries;
				this.persistScopeCache();
			}
			if (refresh && path === this.currentPath && this.selectedFile) {
				this.selectedFile = entries.find((entry) => entry.agentPath === this.selectedFile?.agentPath) ?? null;
			}
			this.errorMessage = '';
		} catch (error) {
			if (generation !== this.directoryGeneration) return;
			if (isFilesAccessDenied(error)) {
				delete this.childrenCache[path];
				if (activeRootPath) delete this.cacheForRoot(activeRootPath)[path];
				if (path === this.currentPath) {
					this.directoryGeneration += 1;
					this.childrenCache = {};
					if (activeRootPath) this.rootChildrenCaches.delete(activeRootPath);
					this.selectedFile = null;
					this.persistScopeCache();
				}
			}
			if (path === this.currentPath) this.errorMessage = this.errorText(error);
		} finally {
			if (this.loadingPathGenerations[path] === generation) {
				delete this.loadingPaths[path];
				delete this.loadingPathGenerations[path];
			}
		}
	}

	isLoadingPath(path: string): boolean {
		return this.loadingPaths[path] === true;
	}

	async openDirectory(path: string) {
		this.currentPath = path;
		this.persistScopeCache();
		await this.loadChildren(path);
	}

	selectFile(entry: WorkspaceEntry) {
		this.selectedFile = entry;
	}

	clearSelection() {
		this.selectedFile = null;
	}

	async reload() {
		if (!this.currentRoot) {
			await this.loadRoots();
			return;
		}
		await this.loadChildren(this.currentPath, true);
	}

	async upload(files: File[]) {
		if (!this.currentPath || files.length === 0) return;
		this.isUploading = true;
		this.uploadedFraction = 0;
		this.errorMessage = '';
		try {
			await uploadWorkspaceFiles(this.currentPath, files, (sentBytes, totalBytes) => {
				this.uploadedFraction = totalBytes > 0 ? sentBytes / totalBytes : 0;
			});
			await this.loadChildren(this.currentPath, true);
		} catch (error) {
			this.errorMessage = this.errorText(error);
		} finally {
			this.isUploading = false;
		}
	}

	private errorText(error: unknown): string {
		if (error instanceof HostUnreachableError) return this.companyComputerOfflineMessage;
		return userFacingFailure('The files screen could not reach the workspace', error, { failed: this.loadFailedMessage });
	}
}

export function setFilesState(state: FilesState): FilesState {
	return setContext(filesStateKey, state);
}

export function getFilesState(): FilesState {
	return getContext<FilesState>(filesStateKey);
}
