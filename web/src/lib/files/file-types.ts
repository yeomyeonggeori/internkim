export type FileCategory =
	| 'archive'
	| 'audio'
	| 'code'
	| 'design'
	| 'document'
	| 'executable'
	| 'file'
	| 'font'
	| 'image'
	| 'presentation'
	| 'spreadsheet'
	| 'video';

type KnownExtension = {
	category: FileCategory;
	color: string;
	label?: string;
};

export type FileType = {
	category: FileCategory;
	color: string;
	label: string;
};

const NEUTRAL = 'text-zinc-500';
const YELLOW = 'text-yellow-500 [--file-type-foreground:#422006]';

// Extension table and colors from ReUI File Type (MIT), https://reui.io/components/file-type
const knownExtensions: Record<string, KnownExtension> = {
	pdf: { category: 'document', color: 'text-orange-600' },
	hwp: { category: 'document', color: 'text-sky-600' },
	hwpx: { category: 'document', color: 'text-sky-600' },
	doc: { category: 'document', color: 'text-blue-600' },
	docx: { category: 'document', color: 'text-blue-600' },
	odt: { category: 'document', color: 'text-blue-600' },
	rtf: { category: 'document', color: 'text-blue-600' },
	pages: { category: 'document', color: 'text-amber-600' },
	txt: { category: 'document', color: NEUTRAL },
	md: { category: 'document', color: NEUTRAL },
	log: { category: 'document', color: NEUTRAL },
	mdx: { category: 'document', color: YELLOW },
	mdc: { category: 'document', color: NEUTRAL },
	eml: { category: 'document', color: NEUTRAL },
	srt: { category: 'document', color: NEUTRAL },
	vtt: { category: 'document', color: NEUTRAL },
	xls: { category: 'spreadsheet', color: 'text-green-600' },
	xlsx: { category: 'spreadsheet', color: 'text-green-600' },
	xlsm: { category: 'spreadsheet', color: 'text-green-600' },
	ods: { category: 'spreadsheet', color: 'text-green-600' },
	csv: { category: 'spreadsheet', color: 'text-green-600' },
	tsv: { category: 'spreadsheet', color: 'text-green-600' },
	numbers: { category: 'spreadsheet', color: 'text-green-600', label: 'NUM' },
	parquet: { category: 'spreadsheet', color: NEUTRAL, label: 'PARQ' },
	sqlite: { category: 'spreadsheet', color: 'text-sky-600' },
	db: { category: 'spreadsheet', color: NEUTRAL },
	ppt: { category: 'presentation', color: 'text-red-600' },
	pptx: { category: 'presentation', color: 'text-red-600' },
	odp: { category: 'presentation', color: 'text-red-600' },
	key: { category: 'presentation', color: 'text-blue-600' },
	png: { category: 'image', color: YELLOW },
	jpg: { category: 'image', color: 'text-violet-600' },
	jpeg: { category: 'image', color: 'text-violet-600' },
	gif: { category: 'image', color: 'text-violet-600' },
	webp: { category: 'image', color: 'text-violet-600' },
	avif: { category: 'image', color: 'text-violet-600' },
	heic: { category: 'image', color: 'text-violet-600' },
	bmp: { category: 'image', color: 'text-violet-600' },
	tif: { category: 'image', color: 'text-violet-600' },
	tiff: { category: 'image', color: 'text-violet-600' },
	ico: { category: 'image', color: 'text-violet-600' },
	raw: { category: 'image', color: NEUTRAL },
	svg: { category: 'image', color: YELLOW },
	jxl: { category: 'image', color: 'text-violet-600' },
	mp4: { category: 'video', color: 'text-blue-600' },
	mov: { category: 'video', color: 'text-blue-600' },
	avi: { category: 'video', color: 'text-blue-600' },
	mkv: { category: 'video', color: 'text-blue-600' },
	webm: { category: 'video', color: 'text-blue-600' },
	mpeg: { category: 'video', color: 'text-blue-600' },
	mpg: { category: 'video', color: 'text-blue-600' },
	wmv: { category: 'video', color: 'text-blue-600' },
	m3u8: { category: 'video', color: 'text-blue-600' },
	mp3: { category: 'audio', color: 'text-pink-600' },
	wav: { category: 'audio', color: 'text-pink-600' },
	aac: { category: 'audio', color: 'text-pink-600' },
	flac: { category: 'audio', color: 'text-pink-600' },
	ogg: { category: 'audio', color: 'text-pink-600' },
	m4a: { category: 'audio', color: 'text-pink-600' },
	aiff: { category: 'audio', color: 'text-pink-600' },
	opus: { category: 'audio', color: 'text-pink-600' },
	js: { category: 'code', color: YELLOW },
	jsx: { category: 'code', color: YELLOW },
	mjs: { category: 'code', color: YELLOW },
	ts: { category: 'code', color: 'text-blue-600' },
	tsx: { category: 'code', color: 'text-blue-600' },
	html: { category: 'code', color: 'text-orange-600' },
	htm: { category: 'code', color: 'text-orange-600' },
	css: { category: 'code', color: 'text-purple-600' },
	scss: { category: 'code', color: 'text-pink-600' },
	json: { category: 'code', color: NEUTRAL },
	xml: { category: 'code', color: NEUTRAL },
	yaml: { category: 'code', color: NEUTRAL },
	yml: { category: 'code', color: NEUTRAL },
	sql: { category: 'code', color: NEUTRAL },
	py: { category: 'code', color: 'text-blue-600' },
	java: { category: 'code', color: 'text-orange-600' },
	php: { category: 'code', color: 'text-indigo-600' },
	rb: { category: 'code', color: 'text-red-600' },
	go: { category: 'code', color: 'text-cyan-600' },
	rs: { category: 'code', color: 'text-orange-600' },
	c: { category: 'code', color: NEUTRAL },
	cpp: { category: 'code', color: 'text-blue-600' },
	h: { category: 'code', color: NEUTRAL },
	cs: { category: 'code', color: 'text-purple-600' },
	sh: { category: 'code', color: 'text-green-600' },
	rss: { category: 'code', color: 'text-orange-600' },
	cjs: { category: 'code', color: YELLOW },
	mts: { category: 'code', color: 'text-blue-600' },
	vue: { category: 'code', color: 'text-emerald-600' },
	svelte: { category: 'code', color: 'text-orange-600' },
	astro: { category: 'code', color: 'text-orange-600' },
	graphql: { category: 'code', color: 'text-pink-600', label: 'GQL' },
	gql: { category: 'code', color: 'text-pink-600' },
	prisma: { category: 'code', color: 'text-sky-600' },
	wasm: { category: 'code', color: 'text-indigo-600' },
	map: { category: 'code', color: NEUTRAL },
	kt: { category: 'code', color: 'text-violet-600' },
	kts: { category: 'code', color: 'text-violet-600' },
	swift: { category: 'code', color: 'text-red-600' },
	dart: { category: 'code', color: 'text-teal-600' },
	lua: { category: 'code', color: 'text-blue-600' },
	r: { category: 'code', color: 'text-sky-600' },
	scala: { category: 'code', color: 'text-rose-600' },
	ex: { category: 'code', color: 'text-purple-600' },
	exs: { category: 'code', color: 'text-purple-600' },
	hpp: { category: 'code', color: 'text-blue-600' },
	cc: { category: 'code', color: 'text-blue-600' },
	cu: { category: 'code', color: 'text-green-600' },
	ps1: { category: 'code', color: 'text-blue-600' },
	bat: { category: 'code', color: 'text-green-600' },
	bash: { category: 'code', color: 'text-green-600' },
	zsh: { category: 'code', color: 'text-green-600' },
	gradle: { category: 'code', color: 'text-cyan-600' },
	ipynb: { category: 'code', color: 'text-orange-600' },
	env: { category: 'code', color: NEUTRAL },
	toml: { category: 'code', color: NEUTRAL },
	ini: { category: 'code', color: NEUTRAL },
	conf: { category: 'code', color: NEUTRAL },
	jsonc: { category: 'code', color: NEUTRAL },
	lock: { category: 'code', color: NEUTRAL },
	git: { category: 'code', color: 'text-red-600' },
	ignore: { category: 'code', color: NEUTRAL },
	dockerfile: { category: 'code', color: 'text-blue-600', label: 'DOCK' },
	makefile: { category: 'code', color: 'text-green-600', label: 'MAKE' },
	tf: { category: 'code', color: 'text-purple-600' },
	tfvars: { category: 'code', color: 'text-purple-600' },
	hcl: { category: 'code', color: 'text-purple-600' },
	proto: { category: 'code', color: 'text-blue-600' },
	jsonl: { category: 'code', color: NEUTRAL },
	ndjson: { category: 'code', color: NEUTRAL },
	diff: { category: 'code', color: NEUTRAL },
	patch: { category: 'code', color: NEUTRAL },
	pem: { category: 'code', color: NEUTRAL },
	crt: { category: 'code', color: NEUTRAL },
	zip: { category: 'archive', color: NEUTRAL },
	rar: { category: 'archive', color: NEUTRAL },
	'7z': { category: 'archive', color: NEUTRAL },
	tar: { category: 'archive', color: NEUTRAL },
	gz: { category: 'archive', color: NEUTRAL },
	tgz: { category: 'archive', color: NEUTRAL },
	bz2: { category: 'archive', color: NEUTRAL },
	xz: { category: 'archive', color: NEUTRAL },
	zst: { category: 'archive', color: NEUTRAL },
	jar: { category: 'archive', color: 'text-orange-600' },
	whl: { category: 'archive', color: 'text-blue-600' },
	safetensors: { category: 'archive', color: NEUTRAL, label: 'SAFE' },
	gguf: { category: 'archive', color: NEUTRAL },
	onnx: { category: 'archive', color: NEUTRAL },
	pt: { category: 'archive', color: 'text-red-600' },
	fig: { category: 'design', color: 'text-purple-600' },
	sketch: { category: 'design', color: 'text-amber-600' },
	psd: { category: 'design', color: 'text-sky-600' },
	ai: { category: 'design', color: 'text-orange-600' },
	eps: { category: 'design', color: 'text-purple-600' },
	indd: { category: 'design', color: 'text-pink-600' },
	aep: { category: 'design', color: 'text-violet-600' },
	xd: { category: 'design', color: 'text-fuchsia-600' },
	exe: { category: 'executable', color: NEUTRAL },
	msi: { category: 'executable', color: NEUTRAL },
	dmg: { category: 'executable', color: NEUTRAL },
	apk: { category: 'executable', color: 'text-green-600' },
	deb: { category: 'executable', color: 'text-rose-600' },
	iso: { category: 'executable', color: NEUTRAL },
	app: { category: 'executable', color: NEUTRAL },
	pkg: { category: 'executable', color: NEUTRAL },
	ipa: { category: 'executable', color: NEUTRAL },
	aab: { category: 'executable', color: 'text-green-600' },
	rpm: { category: 'executable', color: 'text-red-600' },
	ttf: { category: 'font', color: NEUTRAL },
	otf: { category: 'font', color: NEUTRAL },
	woff: { category: 'font', color: NEUTRAL },
	woff2: { category: 'font', color: NEUTRAL }
};

function extensionOf(fileName: string): string {
	const baseName = fileName.trim().toLowerCase().split(/[\\/]/).pop() ?? '';
	const dotIndex = baseName.lastIndexOf('.');
	if (dotIndex <= 0) return '';
	return baseName.slice(dotIndex + 1);
}

export function fileTypeOf(fileName: string): FileType {
	const extension = extensionOf(fileName);
	if (!extension) return { category: 'file', color: NEUTRAL, label: '' };
	const known = Object.hasOwn(knownExtensions, extension) ? knownExtensions[extension] : undefined;
	if (!known) return { category: 'file', color: NEUTRAL, label: extension.toUpperCase() };
	return {
		category: known.category,
		color: known.color,
		label: known.label ?? extension.toUpperCase()
	};
}
