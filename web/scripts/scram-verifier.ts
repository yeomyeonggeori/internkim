import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';

const digestName = 'sha256';
const digestBytes = 32;
const saltBytes = 16;
const iterations = 4096;

export function scramVerifierOf(password: string, salt: Buffer = randomBytes(saltBytes)): string {
	const salted = pbkdf2Sync(password, salt, iterations, digestBytes, digestName);
	const keyed = (purpose: string) => createHmac(digestName, salted).update(purpose).digest();
	const storedKey = createHash(digestName).update(keyed('Client Key')).digest();
	return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey.toString('base64')}:${keyed('Server Key').toString('base64')}`;
}
