const sampleStreams = new Map<string, MediaStream>();

export function sampleVideoOf(seed: string, hue: number): MediaStream | null {
	if (typeof document === 'undefined') return null;
	const existing = sampleStreams.get(seed);
	if (existing) return existing;
	const canvas = document.createElement('canvas');
	canvas.width = 640;
	canvas.height = 360;
	const context = canvas.getContext('2d');
	if (!context) return null;
	const stream = canvas.captureStream(2);
	const paint = () => paintSampleRoom(context, hue);
	paint();
	setInterval(paint, 1000);
	sampleStreams.set(seed, stream);
	return stream;
}

function paintSampleRoom(context: CanvasRenderingContext2D, hue: number): void {
	const wall = context.createLinearGradient(0, 0, 640, 360);
	wall.addColorStop(0, `hsl(${hue} 16% 34%)`);
	wall.addColorStop(1, `hsl(${hue + 24} 14% 17%)`);
	context.fillStyle = wall;
	context.fillRect(0, 0, 640, 360);

	const light = context.createRadialGradient(120, 60, 10, 120, 60, 300);
	light.addColorStop(0, 'hsla(40, 70%, 88%, 0.32)');
	light.addColorStop(1, 'hsla(40, 70%, 88%, 0)');
	context.fillStyle = light;
	context.fillRect(0, 0, 640, 360);

	const figure = context.createRadialGradient(330, 300, 20, 330, 300, 230);
	figure.addColorStop(0, `hsla(${hue + 180}, 12%, 14%, 0.85)`);
	figure.addColorStop(1, `hsla(${hue + 180}, 12%, 14%, 0)`);
	context.fillStyle = figure;
	context.fillRect(0, 0, 640, 360);
}
