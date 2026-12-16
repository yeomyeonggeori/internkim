import { hasNativePush, nativeReachability } from './native-device';
import { reachability, startBeingReached, type Reachability } from './subscribe';

export function whenThePersonReturns(onReturn: () => void): () => void {
	const onVisibilityChange = () => {
		if (document.visibilityState === 'visible') onReturn();
	};
	document.addEventListener('visibilitychange', onVisibilityChange);
	window.addEventListener('focus', onReturn);
	return () => {
		document.removeEventListener('visibilitychange', onVisibilityChange);
		window.removeEventListener('focus', onReturn);
	};
}

async function isPermissionGrantedNow(): Promise<boolean> {
	if (hasNativePush()) return (await nativeReachability()) === 'on';
	return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

async function answerAfterReturning(): Promise<Reachability> {
	if (await isPermissionGrantedNow()) return startBeingReached();
	return reachability();
}

let isAnswering = false;

export async function reachAfterReturning(): Promise<Reachability | null> {
	if (isAnswering) return null;
	isAnswering = true;
	try {
		return await answerAfterReturning();
	} finally {
		isAnswering = false;
	}
}
