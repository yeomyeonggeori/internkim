export function answeredWithin<Answer>(milliseconds: number, answer: Promise<Answer>): Promise<Answer> {
	const { promise: ranOut, reject } = Promise.withResolvers<never>();
	const timeout = setTimeout(() => reject(new Error(`no answer within ${milliseconds} ms`)), milliseconds);
	return Promise.race([answer, ranOut]).finally(() => clearTimeout(timeout));
}
