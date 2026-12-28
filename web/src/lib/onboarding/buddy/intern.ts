import { FORM_NAMES, FORMS, getTargets, outlined, placed, silhouette, type FormName, type PlacedParts } from './forms';
import { limb, shore, within, type Point } from './limbs';
import { SHAPES } from './shapes';

export type InternActName = 'bow' | 'wave' | 'cheer' | 'dance' | 'giggle' | 'think' | 'sleep' | 'spin';

export type InternPose = {
	squash: number;
	lean: number;
	turn: number;
	nod: number;
	lookX: number;
	lookY: number;
	sway: number;
	leftLeaf: number;
	rightLeaf: number;
	lid: number;
	open: number;
	down: number;
};

type InternTrip = {
	kind: 'run' | 'leap';
	fromX: number;
	fromY: number;
	x: number;
	y: number;
	seconds: number;
	time: number;
	arc: number;
	done: (arrived: boolean) => void;
};

type InternAct = {
	name: InternActName;
	seconds: number;
	time: number;
};

type Footing = {
	x: number;
	y: number;
	rate: number;
};

type HandState = Point & {
	vx: number;
	vy: number;
	ready?: boolean;
};

const BLUE = '#0e59b3';
const CENTRE = 512;
const HALF = 392;
const BOTTOM = 1400;
const GROUND = 1500;
const EYE_LINE = 698;
const RIM = 141.75;
const RIM_WIDTH = 33.5;
const OUTER = RIM + RIM_WIDTH / 2;
const BRIDGE = { left: 337.25 + OUTER, width: 349.5 - OUTER * 2 };
const ROUND = 372;
const RING_ANGLE = Math.asin(174.75 / ROUND);
const EAR_ANGLE = 2.4;
const ARM_ANGLE = 1.4;
const LEAF_ROOT = { x: 512, y: 264 };
const LEAF_SWING = 0.6;
const STEM_FOOT = { x: 511, y: 368 };
const EDGE = 30;
const STRIDE = 88;
const ARM = { length: 124, waist: 46, tip: 56, web: 50, joint: 40, edge: EDGE / 2 };
const LEG = { length: 112, waist: 52, tip: 54, web: 36, joint: 200, edge: 0 };
const WALK_LONGEST_STEP = 0.05;

export const NEUTRAL: InternPose = {
	squash: 0,
	lean: 0,
	turn: 0,
	nod: 0,
	lookX: 0,
	lookY: 0,
	sway: 0,
	leftLeaf: 0,
	rightLeaf: 0,
	lid: 1,
	open: 0,
	down: 0
};

let nextClipSequence = 0;

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const ease = (from: number, to: number, rate: number, dt: number): number => from + (to - from) * (1 - Math.exp(-rate * dt));
const smooth = (value: number): number => {
	const part = clamp(value, 0, 1);
	return part * part * (3 - 2 * part);
};
const degrees = (radians: number): string => ((radians * 180) / Math.PI).toFixed(2);

const legMarkup = (name: 'left' | 'right') => ({
	edge: `<path data-p="${name}LegEdge"/>`,
	line: `<path data-p="${name}Leg"/>`
});

const armMarkup = (name: 'left' | 'right') => ({
	edge: `<path data-p="${name}Edge" fill="${BLUE}" stroke="${BLUE}" stroke-width="${EDGE}"/>`,
	top: `<g data-p="${name}Arm"><path data-p="${name}Halo" fill="${BLUE}"/><path data-p="${name}Line" fill="#fff"/></g>`
});

const shadeMarkup = (x: number): string =>
	`<g data-shade><circle cx="${x}" cy="${EYE_LINE}" r="${RIM}"/><path d="M${x - 62} ${EYE_LINE + 8}L${x + 4} ${EYE_LINE - 72}M${x - 14} ${EYE_LINE + 28}L${x + 40} ${EYE_LINE - 38}" fill="none" stroke="#fff" stroke-width="26" stroke-linecap="round"/></g>`;

const SPROUT = `<path d="${SHAPES.stem}"/><path data-p="LEFT" d="${SHAPES.leftLeaf}"/><path data-p="RIGHT" d="${SHAPES.rightLeaf}"/>`;
const LEFT_LEG = legMarkup('left');
const RIGHT_LEG = legMarkup('right');
const LEFT_ARM = armMarkup('left');
const RIGHT_ARM = armMarkup('right');

const behindMarkup = (layer: string, colour: string, wider: number): string =>
	FORM_NAMES.filter((name) => FORMS[name].behind)
		.map((name) => `<g data-p="${name}${layer}">${FORMS[name].behind?.(colour, wider) ?? ''}</g>`)
		.join('');

const overMarkup = (): string =>
	FORM_NAMES.filter((name) => FORMS[name].over)
		.map((name) => `<g data-p="${name}Over">${FORMS[name].over ?? ''}</g>`)
		.join('');

function buildMarkup(clipId: string): string {
	return `
		<defs><clipPath id="${clipId}"><path data-p="clip"/></clipPath></defs>
		<g data-p="root">
			<g data-p="behindBody"></g>
			<g data-p="bodyBack">
				<g data-p="sproutEdge" fill="${BLUE}" stroke="${BLUE}" stroke-width="${EDGE}" stroke-linejoin="round">${SPROUT.replace('LEFT', 'leftLeafEdge').replace('RIGHT', 'rightLeafEdge')}</g>
				${behindMarkup('BehindEdge', BLUE, EDGE)}${behindMarkup('Behind', '#fff', 0)}
			</g>
			<g fill="${BLUE}" stroke="${BLUE}" stroke-width="${EDGE}">${LEFT_LEG.edge}${RIGHT_LEG.edge}<g data-p="bodyEdge"><path data-p="rim"/></g></g>
			<g data-p="armEdges">${LEFT_ARM.edge}${RIGHT_ARM.edge}</g>
			<g fill="#fff">${LEFT_LEG.line}${RIGHT_LEG.line}</g>
			<g data-p="body">
				<path data-p="skin" fill="#fff"/>
				<g data-p="sprout" fill="#fff">${SPROUT.replace('LEFT', 'leftLeaf').replace('RIGHT', 'rightLeaf')}</g>
				<g clip-path="url(#${clipId})" fill="${BLUE}">
					${overMarkup()}
					<g data-p="face">
						<path data-p="leftTemple"/><path data-p="rightTemple"/>
						<g data-p="bridge"><path d="${SHAPES.bridge}"/></g>
						<g data-p="leftRing"><circle cx="337.25" cy="${EYE_LINE}" r="${RIM}" fill="none" stroke="${BLUE}" stroke-width="${RIM_WIDTH}"/><path data-p="leftEye" d="${SHAPES.leftEye}"/>${shadeMarkup(337.25)}</g>
						<g data-p="rightRing"><circle cx="686.75" cy="${EYE_LINE}" r="${RIM}" fill="none" stroke="${BLUE}" stroke-width="${RIM_WIDTH}"/><path data-p="rightEye" d="${SHAPES.rightEye}"/>${shadeMarkup(686.75)}</g>
						<g data-p="mouth"><path d="${SHAPES.mouth}"/><path data-p="lip"/></g>
					</g>
				</g>
			</g>
			<g data-p="beforeBody">${LEFT_ARM.top}${RIGHT_ARM.top}</g>
			<circle data-p="flash" fill="#fff" opacity="0"/>
			<g data-p="ring" fill="none" stroke="#fff" stroke-width="40" stroke-linecap="round"><path d="M-120 560Q-190 700-120 840M-230 480Q-340 700-230 920M1144 560Q1214 700 1144 840M1254 480Q1364 700 1254 920"/></g>
		</g>`;
}

export class Intern {
	readonly box: HTMLElement;
	readonly shadow: HTMLElement;
	readonly svg: SVGSVGElement;
	readonly bubble: HTMLParagraphElement;
	private readonly parts: Record<string, SVGElement>;
	private readonly shades: SVGElement[];
	private readonly resizeObserver: ResizeObserver;
	private readonly targets: Record<FormName, Float64Array>;

	x = 0;
	y = 0;
	width = 0;
	height = 0;
	scale: number;
	wantScale: number;
	ceiling = 8;
	look: Point = { x: 0, y: 0 };
	gaze: Point | null = null;
	pose: InternPose = { ...NEUTRAL };
	squash = 0;
	squashSpeed = 0;
	sway = 0;
	swaySpeed = 0;
	blink = 2;
	stride = 0;
	clock = 0;
	act: InternAct | null = null;
	trip: InternTrip | null = null;
	chase: Point | null = null;
	point: Point | null = null;
	speed = 0;
	running = 0;
	lift = 0;
	hop = 0;
	bend = 0;
	placed = false;
	form: FormName = 'stand';
	numbers: Float64Array;
	speeds: Float64Array;
	shown: Record<FormName, number>;
	since = 0;
	latch = 0;
	dark = 0;
	secured = false;
	talking = false;
	feet: [Point, Point] = [
		{ x: 0, y: 0 },
		{ x: 0, y: 0 }
	];
	hands: [HandState, HandState] = [
		{ x: 0, y: 0, vx: 0, vy: 0 },
		{ x: 0, y: 0, vx: 0, vy: 0 }
	];
	layout: PlacedParts;
	footing: [Footing, Footing] = [
		{ x: 0, y: 0, rate: 32 },
		{ x: 0, y: 0, rate: 32 }
	];
	onresize?: () => void;

	private typing: ReturnType<typeof setInterval> | undefined;
	private saidDone: ((finished: boolean) => void) | null = null;

	constructor(box: HTMLElement, { scale }: { scale: number }) {
		this.box = box;
		this.targets = getTargets();
		this.shadow = document.createElement('i');
		this.shadow.className = 'intern-shadow';
		this.shadow.style.visibility = 'hidden';
		this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		this.svg.setAttribute('class', 'intern');
		this.svg.setAttribute('aria-hidden', 'true');
		this.svg.style.visibility = 'hidden';
		nextClipSequence += 1;
		const clipId = `intern-body-${box.id || 'guide'}-${nextClipSequence}`;
		this.svg.innerHTML = buildMarkup(clipId);
		this.parts = {};
		for (const part of this.svg.querySelectorAll<SVGElement>('[data-p]')) {
			const name = part.dataset.p;
			if (name) this.parts[name] = part;
		}
		this.shades = Array.from(this.svg.querySelectorAll<SVGElement>('[data-shade]'));
		this.bubble = document.createElement('p');
		this.bubble.className = 'intern-bubble';
		this.bubble.setAttribute('role', 'status');
		box.appendChild(this.shadow);
		box.appendChild(this.svg);
		box.appendChild(this.bubble);

		this.scale = scale;
		this.wantScale = scale;
		this.numbers = Float64Array.from(this.targets.stand);
		this.speeds = new Float64Array(this.numbers.length);
		this.layout = placed(this.numbers);
		this.shown = {
			stand: 0,
			bell: 0,
			camera: 0,
			mic: 0,
			lock: 0,
			company: 0
		};
		this.resizeObserver = new ResizeObserver(() => this.resize());
		this.resizeObserver.observe(box);
		this.resize();
	}

	destroy(): void {
		this.hush();
		this.trip?.done(false);
		this.trip = null;
		this.resizeObserver.disconnect();
		this.shadow.remove();
		this.svg.remove();
		this.bubble.remove();
	}

	resize(): void {
		const { clientWidth: width, clientHeight: height } = this.box;
		if (!width || !height) return;
		this.width = width;
		this.height = height;
		this.onresize?.();
	}

	get size(): number {
		return this.scale / HALF;
	}

	place(x: number, y: number): void {
		const dx = x - this.x;
		const dy = y - this.y;
		this.x = x;
		this.y = y;
		this.trip = null;
		this.placed = true;
		for (const end of [...this.feet, ...this.hands]) {
			end.x += dx;
			end.y += dy;
		}
	}

	goTo(x: number, y: number): Promise<boolean> {
		this.trip?.done(false);
		this.trip = null;
		this.chase = null;
		this.point = null;
		if (!this.placed) {
			this.place(x, y);
			return Promise.resolve(true);
		}
		const distance = Math.hypot(x - this.x, y - this.y);
		if (distance < 3) return Promise.resolve(true);
		this.become('stand');
		const kind = Math.abs(y - this.y) < 6 ? 'run' : 'leap';
		const seconds = kind === 'run' ? 0.12 + distance / (this.scale * 5.2) : 0.44 + distance / 900;
		if (kind === 'leap') this.squashSpeed -= 3.4;
		return new Promise((done) => {
			this.trip = {
				kind,
				fromX: this.x,
				fromY: this.y,
				x,
				y,
				seconds,
				time: kind === 'leap' ? -0.16 : 0,
				arc: kind === 'leap' ? 50 + distance * 0.18 : 0,
				done
			};
		});
	}

	follow(x: number, y: number): void {
		this.trip?.done(false);
		this.trip = null;
		this.point = null;
		this.chase = { x, y };
	}

	become(form: FormName): void {
		if (this.form === form) return;
		this.form = form;
		this.since = 0;
		this.secured = false;
		this.latch = 0;
		this.squashSpeed += form === 'stand' ? -2 : 2.6;
		this.swaySpeed += 5;
		for (let index = 0; index < 360; index += 2) {
			this.speeds[index + 1] += Math.sin(index * 0.11) * 900;
		}
	}

	secure(): void {
		this.secured = true;
		this.squashSpeed -= 5;
	}

	pointTo(spot: Point | null): void {
		this.point = spot;
	}

	perform(name: InternActName, seconds: number): void {
		this.act = { name, seconds, time: 0 };
		this.box.classList.toggle('dozing', name === 'sleep');
	}

	say(text: string): Promise<boolean> {
		if (this.typing !== undefined) clearInterval(this.typing);
		this.saidDone?.(false);
		const shown = document.createElement('span');
		const waiting = document.createElement('span');
		waiting.style.visibility = 'hidden';
		waiting.textContent = text;
		this.bubble.replaceChildren(shown, waiting);
		this.bubble.classList.add('on');
		this.hang(0);
		this.talking = true;
		const letterMs = /[가-힣]/.test(text) ? 48 : 26;
		const started = performance.now();
		return new Promise((done) => {
			this.saidDone = done;
			this.typing = setInterval(() => {
				const count = Math.min(text.length, Math.floor((performance.now() - started) / letterMs));
				shown.textContent = text.slice(0, count);
				waiting.textContent = text.slice(count);
				if (count < text.length) return;
				if (this.typing !== undefined) clearInterval(this.typing);
				this.typing = undefined;
				this.talking = false;
				this.saidDone = null;
				done(true);
			}, letterMs);
		});
	}

	hush(): void {
		if (this.typing !== undefined) clearInterval(this.typing);
		this.typing = undefined;
		this.talking = false;
		this.saidDone?.(false);
		this.saidDone = null;
		this.bubble.classList.remove('on');
	}

	touches(x: number, y: number): boolean {
		return Math.abs(x - this.x) < this.scale * 1.1 && y < this.y + 6 && y > this.y - this.scale * 3.4;
	}

	poke(): void {
		this.squashSpeed -= 5;
		this.swaySpeed += (Math.random() < 0.5 ? -1 : 1) * 9;
		this.perform('giggle', 1.1);
	}

	private travel(dt: number): number {
		const beforeX = this.x;
		const hip = this.layout.hip * this.size;
		this.lift = 0;
		let running = 0;
		if (this.trip) {
			const trip = this.trip;
			trip.time += dt;
			const part = clamp(trip.time / trip.seconds, 0, 1);
			const along = trip.kind === 'run' ? part : smooth(part);
			this.x = trip.fromX + (trip.x - trip.fromX) * along;
			this.y = trip.fromY + (trip.y - trip.fromY) * along;
			this.lift = trip.arc * 4 * part * (1 - part);
			if (trip.kind === 'run') running = 1;
			if (part === 1) {
				this.trip = null;
				this.squashSpeed -= trip.kind === 'run' ? 1 : 4;
				trip.done(true);
			}
		} else if (this.chase) {
			const gapX = this.chase.x - this.x;
			const gapY = this.chase.y - this.y;
			const distance = Math.hypot(gapX, gapY) || 1;
			const pace = Math.min(this.scale * 13, distance * 5.5);
			this.x += (gapX / distance) * pace * dt;
			this.y += (gapY / distance) * pace * dt;
			if (pace > 14) running = clamp(pace / (this.scale * 3), 0.3, 1.2);
		}
		const speed = (this.x - beforeX) / Math.max(dt, 0.001);
		this.swaySpeed -= clamp((speed - this.speed) / this.scale, -4, 4) * 0.55;
		this.speed = speed;
		this.running = ease(this.running, running, 14, dt);
		this.stride += dt * 19;
		if (this.running > 0.05) {
			this.lift += Math.abs(Math.sin(this.stride)) * this.scale * 0.16 * Math.min(1, this.running);
		}
		const ahead = Math.sign(speed) || 1;
		const footFor = (index: 0 | 1): Footing => {
			const side = index ? 1 : -1;
			const phase = this.stride + index * Math.PI;
			if (this.running > 0.2) {
				return {
					x: this.x + side * hip * 0.62 - ahead * Math.cos(phase) * STRIDE * this.size * Math.min(1, this.running),
					y: this.y - Math.max(0, Math.sin(phase)) * 70 * this.size,
					rate: 45
				};
			}
			const kick = this.hop * this.scale;
			return {
				x: this.x + side * hip * (1.08 + this.hop * 1.5),
				y: this.y - this.lift * 0.9 - kick * 0.95,
				rate: this.trip ? 13 : 32
			};
		};
		this.footing = [footFor(0), footFor(1)];
		return clamp(speed / (this.scale * 3), -1, 1) * 0.7;
	}

	private carried({ x, y }: Point, { squash, lean, down }: InternPose, air: number): Point {
		const wide = 1 - squash * 0.6;
		const tall = 1 + squash;
		const dx = (x - CENTRE) * wide;
		const dy = (y - BOTTOM) * tall;
		return {
			x: CENTRE + dx * Math.cos(lean) - dy * Math.sin(lean),
			y: BOTTOM + dx * Math.sin(lean) + dy * Math.cos(lean) + down * 42 - air / this.size
		};
	}

	get raised(): number {
		return this.shown.lock * (1 - this.latch) * 120;
	}

	private shoulder(index: number, air: number): Point {
		const { shoulderX, shoulderY, chest } = placed(this.numbers);
		return this.carried(
			{
				x: chest + (shoulderX * Math.sin((index ? 1 : -1) * ARM_ANGLE + this.pose.turn)) / Math.sin(ARM_ANGLE),
				y: shoulderY
			},
			this.pose,
			air
		);
	}

	private toGrid({ x, y }: Point): Point {
		return { x: (x - this.x) / this.size + CENTRE, y: (y - this.y) / this.size + GROUND };
	}

	private toBox({ x, y }: Point): Point {
		return { x: this.x + (x - CENTRE) * this.size, y: this.y + (y - GROUND) * this.size };
	}

	private draw(pose: InternPose, air: number): void {
		const parts = this.parts;
		const at = placed(this.numbers);
		const { root, body, skin, clip, face, leftRing, rightRing, bridge, mouth, lip, leftTemple, rightTemple, leftEye, rightEye, beforeBody, behindBody } =
			parts;
		root.setAttribute(
			'transform',
			`translate(${this.x.toFixed(2)} ${this.y.toFixed(2)}) scale(${this.size.toFixed(5)}) translate(${-CENTRE} ${-GROUND})`
		);
		const bodyTransform = `translate(${CENTRE} ${(BOTTOM + pose.down * 42 - air / this.size).toFixed(2)}) rotate(${degrees(pose.lean)}) scale(${(1 - pose.squash * 0.6).toFixed(4)} ${(1 + pose.squash).toFixed(4)}) translate(${-CENTRE} ${-BOTTOM})`;
		body.setAttribute('transform', bodyTransform);
		parts.bodyBack.setAttribute('transform', bodyTransform);
		parts.bodyEdge.setAttribute('transform', bodyTransform);
		const outline = outlined(this.numbers);
		skin.setAttribute('d', outline);
		clip.setAttribute('d', outline);
		parts.rim.setAttribute('d', outline);

		const sprout = `translate(${(at.sproutX - STEM_FOOT.x).toFixed(2)} ${(at.sproutY - STEM_FOOT.y - this.raised).toFixed(2)}) rotate(${degrees(pose.sway)} ${STEM_FOOT.x} 384)`;
		for (const edge of ['', 'Edge']) {
			parts[`sprout${edge}`].setAttribute('transform', sprout);
			parts[`leftLeaf${edge}`].setAttribute('transform', `rotate(${degrees(-pose.leftLeaf * LEAF_SWING)} ${LEAF_ROOT.x} ${LEAF_ROOT.y})`);
			parts[`rightLeaf${edge}`].setAttribute('transform', `rotate(${degrees(pose.rightLeaf * LEAF_SWING)} ${LEAF_ROOT.x} ${LEAF_ROOT.y})`);
		}

		face.setAttribute(
			'transform',
			`translate(${at.faceX.toFixed(2)} ${(at.faceY + pose.nod * 150).toFixed(2)}) scale(${at.faceScale.toFixed(4)}) translate(${-CENTRE} ${-EYE_LINE})`
		);
		const wrap = (part: SVGElement, angle: number) => {
			const facing = Math.cos(angle + pose.turn);
			part.style.display = facing > 0.03 ? '' : 'none';
			const from = CENTRE + ROUND * Math.sin(angle);
			const to = CENTRE + ROUND * Math.sin(angle + pose.turn);
			part.setAttribute('transform', `translate(${to.toFixed(2)} 0) scale(${(facing / Math.cos(angle)).toFixed(4)} 1) translate(${-from.toFixed(2)} 0)`);
		};
		wrap(leftRing, -RING_ANGLE);
		wrap(rightRing, RING_ANGLE);
		wrap(mouth, 0);
		if (at.mouth < 0.5) mouth.style.display = 'none';
		const rim = (side: number) => {
			const ring = -side * RING_ANGLE + pose.turn;
			return {
				facing: Math.cos(ring),
				x: CENTRE + ROUND * Math.sin(ring) + (side * OUTER * Math.cos(ring)) / Math.cos(RING_ANGLE)
			};
		};
		const fromRim = rim(1);
		const toRim = rim(-1);
		bridge.style.display = fromRim.facing > 0.03 && toRim.facing > 0.03 && toRim.x > fromRim.x ? '' : 'none';
		bridge.setAttribute(
			'transform',
			`translate(${fromRim.x.toFixed(2)} 0) scale(${((toRim.x - fromRim.x) / BRIDGE.width).toFixed(4)} 1) translate(${-BRIDGE.left} 0)`
		);
		const temple = (part: SVGElement, side: number) => {
			const ring = side * RING_ANGLE + pose.turn;
			const facing = Math.cos(ring);
			const inner = CENTRE + ROUND * Math.sin(ring) + (side * RIM * facing) / Math.cos(RING_ANGLE);
			const outer = CENTRE + (ROUND + 12 + 260 * Math.cos(pose.turn) ** 8) * Math.sin(clamp(side * EAR_ANGLE + pose.turn, -Math.PI / 2, Math.PI / 2));
			part.setAttribute('d', facing < 0.03 || (outer - inner) * side < 1 ? '' : `M${inner} 677.5L${outer} 678.6V718L${inner} 716.2Z`);
		};
		temple(leftTemple, -1);
		temple(rightTemple, 1);
		const eye = (part: SVGElement, centre: number) =>
			part.setAttribute(
				'transform',
				`translate(${(pose.lookX * 34).toFixed(1)} ${(pose.lookY * -34 + EYE_LINE).toFixed(1)}) translate(${centre} 0) scale(1 ${pose.lid.toFixed(3)}) translate(${-centre} ${-EYE_LINE})`
			);
		for (const lens of this.shades) {
			lens.style.display = this.dark > 0.03 ? '' : 'none';
			lens.style.opacity = this.dark.toFixed(3);
		}
		eye(leftEye, 346);
		eye(rightEye, 678);
		const lipY = 890 + pose.open * 66;
		lip.setAttribute(
			'd',
			pose.open < 0.05 ? '' : `M460 874C480 892 545 892 563 874C564 ${lipY - 14} 545 ${lipY} 512 ${lipY}C478 ${lipY} 459 ${lipY - 14} 460 874Z`
		);

		for (const name of FORM_NAMES) {
			const shown = this.shown[name];
			for (const layer of ['BehindEdge', 'Behind', 'Over']) {
				const part = parts[name + layer];
				if (!part) continue;
				part.style.display = shown > 0.03 ? '' : 'none';
				part.setAttribute('transform', `translate(${CENTRE} 1080) scale(${shown.toFixed(3)}) translate(${-CENTRE} -1080)`);
			}
		}
		for (const layer of ['', 'Edge']) {
			parts[`clapper${layer}`]?.setAttribute('cx', (CENTRE - pose.lean * 900).toFixed(1));
			parts[`shackle${layer}`]?.setAttribute('transform', `translate(0 ${(-this.raised).toFixed(1)})`);
		}

		const edges = shore(silhouette(this.numbers).map((point) => this.carried(point, pose, air)));
		const ahead = Math.sign(pose.turn);
		const turned = Math.abs(pose.turn) > 0.25;
		(['left', 'right'] as const).forEach((name, index) => {
			const side = index ? 1 : -1;
			const hip = this.carried({ x: CENTRE + side * at.hip * Math.cos(clamp(pose.turn, -1.2, 1.2)), y: BOTTOM - 60 }, pose, air);
			const floor = this.toGrid(this.feet[index]);
			const sole = { x: floor.x + (turned ? ahead : side) * 12, y: floor.y - LEG.tip };
			const { shape } = limb(hip, within(hip, sole, LEG.length * at.legs), { ...LEG, length: 0, side, outline: edges, shown: at.legs });
			for (const part of [parts[`${name}Leg`], parts[`${name}LegEdge`]]) {
				part.style.display = at.legs > 0.06 ? '' : 'none';
				part.setAttribute('d', shape);
			}

			const front = Math.cos(side * ARM_ANGLE + pose.turn) > -0.05;
			const top = parts[`${name}Arm`];
			const edge = parts[`${name}Edge`];
			if (front !== (top.parentNode === beforeBody)) {
				(front ? parts.armEdges : behindBody).appendChild(edge);
				(front ? beforeBody : behindBody).appendChild(top);
			}
			const shoulder = this.shoulder(index, air);
			const end = within(shoulder, this.toGrid(this.hands[index]), ARM.length * at.arms);
			const { shape: sleeve, halo } = limb(shoulder, end, { ...ARM, length: ARM.length * at.arms, side, outline: edges, shown: at.arms });
			top.style.display = at.arms > 0.06 ? '' : 'none';
			edge.style.display = at.arms > 0.06 ? '' : 'none';
			edge.setAttribute('d', sleeve);
			parts[`${name}Line`].setAttribute('d', sleeve);
			parts[`${name}Halo`].setAttribute('d', halo);
		});

		const flash = this.form === 'camera' ? (this.since - 0.75) % 2.6 : -1;
		const glow = flash > 0 && flash < 0.5 ? flash / 0.5 : 0;
		const lamp = this.carried({ x: 176, y: 896 }, pose, air);
		parts.flash.setAttribute('cx', String(lamp.x));
		parts.flash.setAttribute('cy', String(lamp.y));
		parts.flash.setAttribute('r', (60 + smooth(glow * 1.6) * 760).toFixed(0));
		parts.flash.setAttribute('opacity', glow ? ((1 - glow) * 0.85).toFixed(3) : '0');
		parts.ring.style.display = this.shown.bell > 0.6 ? '' : 'none';
		parts.ring.setAttribute('opacity', (0.35 + 0.65 * Math.abs(Math.sin(this.since * 9))).toFixed(2));
		parts.ring.setAttribute('transform', `translate(0 ${(-air / this.size + 40).toFixed(1)})`);
	}

	update(dt: number): void {
		if (!this.width) return;
		this.clock += dt;
		this.since += dt;
		const time = this.clock;
		const pose = this.pose;
		const form = this.form;
		this.scale = ease(this.scale, this.wantScale, 6, dt);
		this.layout = placed(this.numbers);
		const heading = this.travel(dt);

		if (this.act) {
			this.act.time += dt;
			if (this.act.time > this.act.seconds) {
				this.act = null;
				this.box.classList.remove('dozing');
			}
		}
		const act = this.act?.name;
		const beat = this.act?.time ?? 0;

		const target = this.targets[form];
		for (let pass = 0; pass < 3; pass += 1) {
			const slice = dt / 3;
			for (let index = 0; index < target.length; index += 1) {
				this.speeds[index] += ((target[index] - this.numbers[index]) * 330 - this.speeds[index] * 19) * slice;
				this.numbers[index] += this.speeds[index] * slice;
			}
		}
		for (const name of FORM_NAMES) {
			this.shown[name] = ease(this.shown[name], name === form && this.since > 0.1 ? 1 : 0, name === form ? 12 : 26, dt);
		}

		this.squashSpeed += (-this.squash * 210 - this.squashSpeed * 11) * dt;
		this.squash = clamp(this.squash + this.squashSpeed * dt, -0.3, 0.26);
		this.swaySpeed += (-this.sway * 130 - this.swaySpeed * 6) * dt;
		this.sway = clamp(this.sway + this.swaySpeed * dt, -0.8, 0.8);

		const gazeX = this.gaze ? clamp((this.gaze.x - this.x) / (this.scale * 3), -1, 1) : 0;
		const gazeY = this.gaze ? clamp((this.y - this.scale * 2.2 - this.gaze.y) / (this.scale * 3), -1, 1) : 0;
		this.look.x = ease(this.look.x, gazeX, 8, dt);
		this.look.y = ease(this.look.y, gazeY, 8, dt);

		let hop = 0;
		let lean = Math.sin(time * 1.3) * 0.012;
		let turn = heading + this.look.x * 0.3;
		let nod = -this.look.y * 0.22;
		let lid = 1;
		let bend = 0;
		let down = 0;
		let leaves: [number, number] = [Math.sin(time * 2.1) * 0.035, Math.sin(time * 2.1 + 0.8) * 0.035];
		const hang = 142 + Math.sin(time * 2.3) * 6;
		let reach: [[number, number], [number, number]] = [
			[84, hang],
			[84, hang]
		];
		const cover = form === 'lock' && !this.secured;
		this.dark = ease(this.dark, cover ? 1 : 0, 12, dt);
		this.latch = ease(this.latch, this.secured ? 1 : 0, 24, dt);

		if (this.talking && !act) {
			reach = [
				[84, hang],
				[168, -30 + Math.sin(time * 6) * 45]
			];
		}
		if (act === 'bow') {
			const low = Math.sin(clamp(beat / 1.5, 0, 1) * Math.PI);
			nod = low * 0.75;
			bend = -low * 0.13;
			lid = 1 - low * 0.7;
			leaves = [-low * 0.5, -low * 0.5];
		}
		if (act === 'wave') {
			lean = -0.06;
			reach = [
				[84, hang],
				[150 + Math.sin(beat * 13) * 62, -190]
			];
			leaves = [0, 0.15 * Math.sin(beat * 13)];
		}
		if (act === 'cheer') {
			hop = Math.abs(Math.sin(beat * 7)) * 0.42;
			leaves = [0.45, 0.45];
			reach = [
				[172, -112],
				[172, -112]
			];
		}
		if (act === 'dance') {
			const sway = Math.sin(beat * 6);
			down = Math.abs(sway) * 0.9;
			lean = sway * 0.12;
			turn = Math.sin(beat * 3) * 0.3;
			reach = [
				[185, -40 + sway * 165],
				[185, -40 - sway * 165]
			];
			leaves = [Math.sin(beat * 12) * 0.35, -Math.sin(beat * 12) * 0.35];
		}
		if (act === 'giggle') {
			lean = Math.sin(beat * 30) * 0.035;
			lid = 0.7;
			leaves = [Math.sin(beat * 34) * 0.2, Math.sin(beat * 34) * 0.2];
			reach = [
				[150, 40 + Math.sin(beat * 30) * 30],
				[150, 40 - Math.sin(beat * 30) * 30]
			];
		}
		if (act === 'think') {
			lean = 0.05;
			nod = -0.14;
			turn = 0.2;
			leaves = [0.1, -0.25];
			reach = [
				[84, hang],
				[118 + Math.sin(beat * 14) * 14, -168]
			];
		}
		if (act === 'sleep') {
			lid = 0.35;
			lean = 0.05 + Math.sin(time * 1.4) * 0.02;
			nod = 0.22 + Math.sin(time * 1.4) * 0.05;
			bend = -0.04;
			down = 1;
			leaves = [-0.45, -0.45];
			reach = [
				[70, 180],
				[70, 180]
			];
		}
		if (act === 'spin') {
			const part = clamp(beat / 0.95, 0, 1);
			turn = smooth(part) * Math.PI * 2;
			hop = Math.sin(part * Math.PI) * 0.5;
			leaves = [0.35, 0.35];
			reach = [
				[190, -40],
				[190, -40]
			];
		}
		if (form === 'bell' && this.since > 0.35) {
			lean = Math.sin(this.since * 17) * 0.13;
			reach = [
				[172, -105],
				[172, -105]
			];
		}
		if (form === 'camera') {
			const click = this.since % 2.6;
			bend = click > 0.62 && click < 0.8 ? -0.09 : 0;
			reach = [
				[66, 150],
				[66, 150]
			];
		}
		if (form === 'company' && !act && !this.talking) {
			reach = [
				[84, 130],
				[84, 130]
			];
		}

		const pace = this.speed / (this.scale * 5);
		if (this.running > 0.3) {
			const flap = Math.sin(this.stride * 2) * 55;
			const back = -Math.sign(this.speed);
			reach = [
				[-back * 185, -20 + flap],
				[back * 185, -20 - flap]
			];
			leaves = [0.25, 0.25];
		} else if (this.trip) {
			reach = [
				[165, -150],
				[165, -150]
			];
			leaves = [0.4, 0.4];
		}
		lean += clamp(pace * 0.2, -0.24, 0.24);
		if (form !== 'stand' && act !== 'spin') turn *= 0.35;

		if (act !== 'spin' && pose.turn > Math.PI * 1.5) pose.turn -= Math.PI * 2;
		pose.turn = act === 'spin' ? turn : ease(pose.turn, turn, 11, dt);
		pose.lean = ease(pose.lean, lean, form === 'bell' ? 34 : 13, dt);
		pose.nod = ease(pose.nod, nod, 11, dt);
		pose.down = ease(pose.down, down, 16, dt);
		this.hop = ease(this.hop, hop, 26, dt);
		this.bend = ease(this.bend, bend, 10, dt);
		pose.squash = this.squash + this.bend + Math.sin(time * (act === 'sleep' ? 1.4 : 2.3)) * 0.011;
		pose.sway = this.sway;
		pose.lookX = this.look.x;
		pose.lookY = this.look.y;
		pose.leftLeaf = ease(pose.leftLeaf, leaves[0] + this.squash * 1.2, 18, dt);
		pose.rightLeaf = ease(pose.rightLeaf, -leaves[1] - this.squash * 1.2, 18, dt);

		this.blink -= dt;
		if (this.blink < -0.13) this.blink = 1.8 + Math.random() * 3;
		pose.lid = ease(pose.lid, this.blink < 0 ? 0.12 : lid, 40, dt);
		const grin = act === 'cheer' || act === 'dance' || act === 'giggle' || act === 'spin' ? 0.55 : 0;
		const speech = this.talking ? 0.2 + 0.7 * Math.abs(Math.sin(time * 11) * Math.sin(time * 6.3 + 1)) : grin;
		pose.open = ease(pose.open, speech, 24, dt);

		const air = this.lift + this.hop * this.scale;
		this.reach(reach, air, dt);
		this.draw(pose, air);
		this.surround(air);
		if (this.svg.style.visibility === 'hidden') {
			this.svg.style.visibility = '';
			this.shadow.style.visibility = '';
		}
	}

	private reach(reach: [[number, number], [number, number]], air: number, dt: number): void {
		const near = this.point ? (this.point.x >= this.x ? 1 : 0) : -1;
		this.hands.forEach((hand, index) => {
			const side = index ? 1 : -1;
			const shoulder = this.shoulder(index, air);
			const [out, below] = reach[index];
			let goal: Point = { x: shoulder.x + side * out, y: shoulder.y + below };
			if (near === index && this.point) goal = this.toGrid(this.point);
			const { x, y } = this.toBox(goal);
			if (!hand.ready) {
				hand.x = x;
				hand.y = y;
				hand.ready = true;
			}
			for (let pass = 0; pass < 3; pass += 1) {
				hand.vx += (((x - hand.x) * 260 - hand.vx * 21) * dt) / 3;
				hand.vy += (((y - hand.y) * 260 - hand.vy * 21) * dt) / 3;
				hand.x += (hand.vx * dt) / 3;
				hand.y += (hand.vy * dt) / 3;
			}
		});
		this.feet.forEach((foot, index) => {
			const { x, y, rate } = this.footing[index];
			foot.x = ease(foot.x, x, rate, dt);
			foot.y = ease(foot.y, y, rate, dt);
		});
	}

	private surround(air: number): void {
		const wide = this.scale * 1.7 * clamp(1 - air / 260, 0.45, 1);
		this.shadow.style.cssText = `width:${wide}px;height:${wide * 0.15}px;opacity:${clamp(1 - air / 200, 0.25, 1)};transform:translate(${this.x - wide / 2}px,${this.y - wide * 0.08}px)`;
		if (this.bubble.classList.contains('on')) this.hang(air);
	}

	private hang(air: number): void {
		const { offsetWidth: width, offsetHeight: height } = this.bubble;
		const left = clamp(this.x - width / 2, 12, Math.max(12, this.width - width - 12));
		const top = this.y - air - (GROUND - placed(this.numbers).sproutY + this.raised + 200) * this.size;
		this.bubble.style.transform = `translate(${left}px,${Math.max(this.ceiling, top - 14 - height)}px)`;
		this.bubble.style.setProperty('--tail', `${clamp(this.x - left, 20, width - 20)}px`);
	}
}

export function walkThrough(intern: Intern, passed: number): void {
	for (let left = passed; left > 0; left -= WALK_LONGEST_STEP) {
		intern.update(Math.min(left, WALK_LONGEST_STEP));
	}
}
