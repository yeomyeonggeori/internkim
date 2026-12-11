export function fitFrameToContent(frame: HTMLIFrameElement) {
	let observer: ResizeObserver | undefined;

	function fitHeight() {
		const height = frame.contentDocument?.documentElement.scrollHeight;
		if (height) frame.style.height = `${height}px`;
	}

	function followContent() {
		observer?.disconnect();
		fitHeight();
		const body = frame.contentDocument?.body;
		if (!body) return;
		observer = new ResizeObserver(fitHeight);
		observer.observe(body);
	}

	frame.addEventListener('load', followContent);
	return () => {
		frame.removeEventListener('load', followContent);
		observer?.disconnect();
	};
}
