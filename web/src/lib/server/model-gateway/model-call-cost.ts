const creditDigitsKept = 9;

type JSONObject = Record<string, unknown>;

export function dollarsPerCreditOf(setting: string | undefined): number | null {
	const dollarsPerCredit = Number(setting ?? '');
	return Number.isFinite(dollarsPerCredit) && dollarsPerCredit > 0 ? dollarsPerCredit : null;
}

export function creditsOfCost(costInDollars: number, dollarsPerCredit: number): number {
	if (!Number.isFinite(costInDollars) || costInDollars <= 0) return 0;
	return Math.ceil(Number((costInDollars / dollarsPerCredit).toFixed(creditDigitsKept)));
}

export function costOfAnswer(answer: unknown): number | null {
	if (!isJSONObject(answer)) return null;
	return costOfUsage(answer.usage) ?? costOfUsage(innerAnswerOf(answer)?.usage);
}

function innerAnswerOf(event: JSONObject): JSONObject | null {
	const inner = event.response ?? event.message;
	return isJSONObject(inner) ? inner : null;
}

function costOfUsage(usage: unknown): number | null {
	if (!isJSONObject(usage)) return null;
	return typeof usage.cost === 'number' ? usage.cost : null;
}

function isJSONObject(value: unknown): value is JSONObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type StreamCostReader = {
	read: (text: string) => void;
	cost: () => number | null;
};

export function streamCostReader(): StreamCostReader {
	let unfinishedLine = '';
	let lastCost: number | null = null;

	function readLine(line: string): void {
		if (!line.startsWith('data:')) return;
		const data = line.slice('data:'.length).trim();
		if (data === '' || data === '[DONE]') return;
		try {
			const cost = costOfAnswer(JSON.parse(data));
			if (cost !== null) lastCost = cost;
		} catch (thrown) {
			if (!(thrown instanceof SyntaxError)) throw thrown;
		}
	}

	return {
		read(text) {
			const lines = (unfinishedLine + text).split('\n');
			unfinishedLine = lines.pop() ?? '';
			lines.forEach((line) => readLine(line.trimEnd()));
		},
		cost() {
			readLine(unfinishedLine.trimEnd());
			unfinishedLine = '';
			return lastCost;
		}
	};
}
