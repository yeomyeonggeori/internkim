export function fitFrameToContent(frame: HTMLIFrameElement) {
	let observer: ResizeObserver | undefined;

	function fitHeight() {
		const root = frame.contentDocument?.documentElement;
		if (root) frame.style.height = `${Math.ceil(root.getBoundingClientRect().height)}px`;
	}

	function followContent() {
		observer?.disconnect();
		fitHeight();
		const root = frame.contentDocument?.documentElement;
		if (!root) return;
		observer = new ResizeObserver(fitHeight);
		observer.observe(root);
	}

	frame.addEventListener('load', followContent);
	return () => {
		frame.removeEventListener('load', followContent);
		observer?.disconnect();
	};
}
