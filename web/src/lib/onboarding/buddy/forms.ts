import { smoothed, type Point } from './limbs';
import { SHAPES } from './shapes';

export type FormName = 'stand' | 'bell' | 'camera' | 'mic' | 'lock' | 'company';

export type FormDefinition = {
	outline: string;
	face: readonly [number, number, number];
	sprout: readonly [number, number];
	shoulder: readonly [number, number, number];
	hip: number;
	arms: number;
	legs: number;
	mouth: number;
	behind?: (colour: string, wider: number) => string;
	over?: string;
};

export type PlacedParts = {
	faceX: number;
	faceY: number;
	faceScale: number;
	sproutX: number;
	sproutY: number;
	shoulderX: number;
	shoulderY: number;
	chest: number;
	hip: number;
	arms: number;
	legs: number;
	mouth: number;
};

const SAMPLES = 180;

const roundedBox = (left: number, top: number, right: number, bottom: number, round: number): string =>
	`M${(left + right) / 2} ${top}H${right - round}Q${right} ${top} ${right} ${top + round}V${bottom - round}Q${right} ${bottom} ${right - round} ${bottom}H${left + round}Q${left} ${bottom} ${left} ${bottom - round}V${top + round}Q${left} ${top} ${left + round} ${top}Z`;

const panes = (cells: readonly (readonly [number, number, number?, number?])[]): string =>
	cells
		.map(([x, y, width = 116, height = 104]) => `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="20"/>`)
		.join('');

export const FORMS: Record<FormName, FormDefinition> = {
	stand: {
		outline: SHAPES.body,
		face: [512, 698, 1],
		sprout: [511, 368],
		shoulder: [322, 985, 512],
		hip: 150,
		arms: 1,
		legs: 1,
		mouth: 1
	},
	bell: {
		outline:
			'M512 360C710 360 800 500 822 740C838 940 870 1100 975 1240C1030 1315 1000 1400 905 1400L119 1400C24 1400-6 1315 49 1240C154 1100 186 940 202 740C224 500 314 360 512 360Z',
		face: [512, 790, 0.86],
		sprout: [511, 362],
		shoulder: [292, 1000, 512],
		hip: 230,
		arms: 1,
		legs: 1,
		mouth: 1,
		behind: (colour, wider) => `<circle data-p="clapper${wider ? 'Edge' : ''}" cx="512" cy="1396" r="${82 + wider / 2}" fill="${colour}"/>`,
		over: '<path d="M-60 1218H1084V1248H-60Z"/>'
	},
	camera: {
		outline:
			'M512 690H640Q690 690 712 735L745 800H930Q1060 800 1060 930V1270Q1060 1400 930 1400H94Q-36 1400-36 1270V930Q-36 800 94 800H279L312 735Q334 690 384 690Z',
		face: [512, 1062, 1],
		sprout: [511, 692],
		shoulder: [482, 1180, 512],
		hip: 210,
		arms: 1,
		legs: 1,
		mouth: 1,
		behind: (colour, wider) => `<rect x="800" y="742" width="150" height="90" rx="30" fill="${colour}" stroke="${colour}" stroke-width="${wider}"/>`,
		over: '<circle cx="176" cy="896" r="34"/>'
	},
	mic: {
		outline:
			'M512 330C700 330 822 460 822 640V870C822 1050 700 1180 512 1180C324 1180 202 1050 202 870V640C202 460 324 330 512 330Z',
		face: [512, 690, 0.8],
		sprout: [511, 332],
		shoulder: [200, 900, 512],
		hip: 60,
		arms: 0,
		legs: 0,
		mouth: 1,
		behind: (colour, wider) =>
			`<path d="M88 800V860C88 1110 280 1300 512 1300S936 1110 936 860V800M512 1300V1464M300 1464H724" fill="none" stroke="${colour}" stroke-width="${66 + wider}" stroke-linecap="round"/>`,
		over: '<path d="M202 945H330V975H202ZM822 945H694V975H822ZM202 1030H350V1060H202ZM822 1030H674V1060H822Z"/>'
	},
	lock: {
		outline: roundedBox(82, 760, 942, 1400, 130),
		face: [512, 1000, 0.95],
		sprout: [511, 302],
		shoulder: [370, 1120, 512],
		hip: 190,
		arms: 1,
		legs: 1,
		mouth: 0,
		behind: (colour, wider) =>
			`<path data-p="shackle${wider ? 'Edge' : ''}" d="M262 1000V610C262 460 370 352 512 352S762 460 762 610V1000" fill="none" stroke="${colour}" stroke-width="${100 + wider}"/>`,
		over: '<path d="M512 1190A46 46 0 0 1 538 1274L552 1340H472L486 1274A46 46 0 0 1 512 1190Z"/>'
	},
	company: {
		outline: 'M480 230H756Q800 230 800 274V820H1006Q1050 820 1050 864V1356Q1050 1400 1006 1400H204Q160 1400 160 1356V274Q160 230 204 230Z',
		face: [480, 500, 0.86],
		sprout: [479, 232],
		shoulder: [400, 940, 605],
		hip: 200,
		arms: 1,
		legs: 1,
		mouth: 1,
		over:
			panes([
				[256, 790],
				[422, 790],
				[588, 790],
				[256, 960],
				[422, 960],
				[588, 960],
				[866, 1190],
				[256, 1130],
				[588, 1130]
			]) + '<path d="M404 1370V1236Q404 1160 480 1160T556 1236V1370Z"/>'
	}
};

export const FORM_NAMES: readonly FormName[] = ['stand', 'bell', 'camera', 'mic', 'lock', 'company'];

function measured({ outline, face, sprout, shoulder, hip, arms, legs, mouth }: FormDefinition): Float64Array {
	const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
	path.setAttribute('d', outline);
	const length = path.getTotalLength();
	const numbers: number[] = [];
	for (let index = 0; index < SAMPLES; index += 1) {
		const { x, y } = path.getPointAtLength((length * index) / SAMPLES);
		numbers.push(x, y);
	}
	return Float64Array.from([...numbers, ...face, ...sprout, ...shoulder, hip, arms, legs, mouth]);
}

let cachedTargets: Record<FormName, Float64Array> | null = null;

export function getTargets(): Record<FormName, Float64Array> {
	if (cachedTargets) return cachedTargets;
	cachedTargets = {
		stand: measured(FORMS.stand),
		bell: measured(FORMS.bell),
		camera: measured(FORMS.camera),
		mic: measured(FORMS.mic),
		lock: measured(FORMS.lock),
		company: measured(FORMS.company)
	};
	return cachedTargets;
}

export function placed(numbers: Float64Array): PlacedParts {
	const offset = SAMPLES * 2;
	return {
		faceX: numbers[offset],
		faceY: numbers[offset + 1],
		faceScale: numbers[offset + 2],
		sproutX: numbers[offset + 3],
		sproutY: numbers[offset + 4],
		shoulderX: numbers[offset + 5],
		shoulderY: numbers[offset + 6],
		chest: numbers[offset + 7],
		hip: numbers[offset + 8],
		arms: numbers[offset + 9],
		legs: numbers[offset + 10],
		mouth: numbers[offset + 11]
	};
}

export function silhouette(numbers: Float64Array): Point[] {
	return Array.from({ length: SAMPLES }, (_, index) => ({
		x: numbers[index * 2],
		y: numbers[index * 2 + 1]
	}));
}

export function outlined(numbers: Float64Array): string {
	return smoothed(silhouette(numbers));
}
