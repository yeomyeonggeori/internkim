import type { Attachment } from 'svelte/attachments';
import { mailHTMLWithInlineImages } from './mail-message-attachments';

const attributesThatCiteImages = ['src', 'style', 'background'];

export function showInlineImages(addressByContentID: ReadonlyMap<string, string>): Attachment<HTMLIFrameElement> {
	return (frame) => {
		function show() {
			for (const attribute of attributesThatCiteImages) {
				for (const element of frame.contentDocument?.querySelectorAll(`[${attribute}*="cid:" i]`) ?? []) {
					const cited = element.getAttribute(attribute) ?? '';
					const addressed = mailHTMLWithInlineImages(cited, addressByContentID);
					if (addressed !== cited) element.setAttribute(attribute, addressed);
				}
			}
		}

		show();
		frame.addEventListener('load', show);
		return () => frame.removeEventListener('load', show);
	};
}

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
