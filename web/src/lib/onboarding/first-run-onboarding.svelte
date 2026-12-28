<script lang="ts">
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import { onMount } from 'svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { askToUseThisComputerOnce, desktopControlShell } from '$lib/native-shell/desktop-control';
	import { isInsideTauriDesktopShell, shellPlatform } from '$lib/native-shell/shell';
	import { hasNativePush, startBeingNativelyReached } from '$lib/notifications/native-device';
	import type { FormName } from './buddy/forms';
	import { Intern, walkThrough, type InternActName } from './buddy/intern';
	import {
		AUTO_ADVANCE_SECONDS,
		STORY_STEPS,
		markOnboardingCompleted,
		markPushAsked,
		nextStepOf,
		previousStepOf,
		type OnboardingStepId
	} from './first-run-state';
	import { firstRunMessages, type OnboardingPermissionKey, type TitleLine } from './first-run-text';
	import OnboardingCards from './onboarding-cards.svelte';

	type TourStop = {
		across?: number;
		enter?: boolean;
		beat?: number;
		after?: number;
		light?: readonly string[];
		act?: readonly [InternActName, number];
		form?: FormName;
		say?: string;
	};

	let {
		onComplete
	}: {
		onComplete: (detail: { skippedToLogin: boolean }) => void;
	} = $props();

	const text = createPageText(firstRunMessages);

	const BACK_ZONE = 0.3;
	const OPENING_SECONDS = 1.2;
	const READ_MS = 1050;
	const REACH = 3.42;
	const LONGEST_STEP = 1;
	const EXIT_MS = 260;

	let stageEl = $state<HTMLDivElement | null>(null);
	let innerEl = $state<HTMLDivElement | null>(null);
	let wordsEl = $state<HTMLDivElement | null>(null);
	let deckEl = $state<HTMLDivElement | null>(null);
	let actionsEl = $state<HTMLDivElement | null>(null);
	let activeBarEl = $state<HTMLElement | null>(null);

	let step = $state<OnboardingStepId>('hello');
	let beat = $state(0);
	let litApps = $state<readonly string[]>([]);
	let granted = $state<Partial<Record<OnboardingPermissionKey, boolean>>>({});
	let pendingPermission = $state<OnboardingPermissionKey | null>(null);
	let isNotifyBusy = $state(false);
	let isMac = $state(false);
	let isDesktopLayout = $state(false);
	let isCalm = $state(false);
	let isExiting = $state(false);

	let intern: Intern | null = null;
	let currentAcross = 0.5;
	let visitToken = 0;
	let shownFor = 0;
	let toured = false;
	let notifyAsked = false;
	let frameId = 0;
	let lastTimestamp = 0;
	let exitTimer: ReturnType<typeof setTimeout> | undefined;
	let notifyTimer: ReturnType<typeof setTimeout> | undefined;
	let destroyed = false;

	const storyIndex = $derived(STORY_STEPS.indexOf(step));
	const isStory = $derived(storyIndex >= 0);
	const backTarget = $derived(previousStepOf(step));
	const hasCard = $derived(step !== 'hello');
	const isBareCard = $derived(step === 'anywhere' || step === 'notify');

	const currentTitle = $derived<readonly TitleLine[]>(
		step === 'permission' ? (isMac ? text.titles.permissionMac : text.titles.permissionPhone) : text.titles[step]
	);

	const primaryLabel = $derived(
		step === 'hello'
			? text.common.continue
			: step === 'anywhere'
				? text.common.start
				: step === 'notify'
					? text.common.enableNotify
					: text.common.next
	);

	const secondaryLink = $derived<{ label: string; action: 'login' | 'skip-to-notify' | 'skip-to-permission' } | null>(
		step === 'hello'
			? { label: text.common.signIn, action: 'login' }
			: step === 'anywhere'
				? null
				: step === 'notify'
					? { label: text.common.later, action: 'skip-to-permission' }
					: step === 'permission'
						? { label: text.common.laterDo, action: 'login' }
						: { label: text.common.skip, action: 'skip-to-notify' }
	);

	function detectIsMac(): boolean {
		return isInsideTauriDesktopShell() && shellPlatform() === 'macos';
	}

	function pause(ms: number): Promise<void> {
		return new Promise((resolve) => {
			setTimeout(resolve, ms);
		});
	}

	function tourFor(target: OnboardingStepId): TourStop[] {
		const speech = firstRunMessages[currentLocale.value].speech;
		switch (target) {
			case 'hello':
				return [
					{ enter: true, act: ['wave', 1.9], say: speech.helloFirst },
					{ act: ['bow', 1.6], say: speech.helloSecond }
				];
			case 'request':
				return [
					{ across: 0.3, say: speech.requestAsk },
					{ across: 0.72, beat: 1, act: ['cheer', 0.8], say: speech.requestWorking, after: 2 },
					{ across: 0.16 },
					{ across: 0.5, beat: 3, act: ['cheer', 1.2], say: speech.requestDone }
				];
			case 'menu':
				return [
					{ across: 0.24, light: ['calendar'], act: ['wave', 1.4], say: speech.menuCalendar },
					{ across: 0.76, light: ['dataroom'], act: ['wave', 1.4], say: speech.menuDataroom }
				];
			case 'memory':
				return [
					{ across: 0.7, beat: 1, act: ['think', 2.2], say: speech.memoryRecall },
					{ across: 0.3, beat: 2, act: ['cheer', 1], say: speech.memoryDone }
				];
			case 'anywhere':
				return [
					{ across: 0.24, say: speech.anywhereCall },
					{ across: 0.76, beat: 1, act: ['cheer', 0.9], say: speech.anywhereReport }
				];
			case 'notify':
				return [
					{ across: 0.3, say: speech.notifyIntro },
					{ across: 0.68, form: 'bell', say: speech.notifyBell }
				];
			case 'permission':
				return isMac
					? [{ across: 0.3, act: ['wave', 1.4], say: speech.permissionMacIntro }]
					: [
							{ across: 0.3, form: 'mic', say: speech.permissionMicIntro },
							{ across: 0.68, form: 'camera', say: speech.permissionCameraIntro }
						];
		}
	}

	function boxRelativeToStage(el: HTMLElement | null): { left: number; top: number; width: number; height: number } | null {
		if (!el || !stageEl) return null;
		const stageRect = stageEl.getBoundingClientRect();
		const elRect = el.getBoundingClientRect();
		return {
			left: elRect.left - stageRect.left,
			top: elRect.top - stageRect.top,
			width: elRect.width,
			height: elRect.height
		};
	}

	function measureRoom(): { floor: number; ceiling: number; scale: number } {
		const width = stageEl?.clientWidth || 390;
		const height = stageEl?.clientHeight || 844;
		const desktop = width >= 768;
		isDesktopLayout = desktop;
		const innerBox = boxRelativeToStage(innerEl);
		const wordsBox = boxRelativeToStage(wordsEl);
		const deckBox = boxRelativeToStage(deckEl);
		const actionsBox = boxRelativeToStage(actionsEl);
		const bubbleHeight = desktop ? 64 : 56;
		const ceiling = desktop
			? (innerBox ? innerBox.top + 16 : 24)
			: wordsBox
				? wordsBox.top + wordsBox.height + 10
				: 160;
		const floor = deckBox
			? deckBox.top + 3
			: desktop
				? (innerBox ? innerBox.top + innerBox.height - 96 : Math.round(height * 0.64))
				: actionsBox
					? actionsBox.top - 28
					: height - 210;
		const maxScale = desktop ? 92 : 82;
		const rawScale = (floor - ceiling - bubbleHeight) / REACH;
		return { floor, ceiling, scale: Math.max(36, Math.min(maxScale, rawScale)) };
	}

	function spotFor(across = 0.5): { x: number; y: number } {
		const stageWidth = stageEl?.clientWidth || 390;
		const { floor } = measureRoom();
		const innerBox = boxRelativeToStage(innerEl);
		const deckBox = boxRelativeToStage(deckEl);
		const currentScale = intern?.wantScale ?? 60;
		if (!deckBox) {
			const x = isDesktopLayout
				? (innerBox ? innerBox.left + innerBox.width * 0.72 : stageWidth * 0.72)
				: stageWidth / 2;
			return { x, y: floor };
		}
		const margin = Math.min(deckBox.width / 2, currentScale * 1.15);
		const rawX = deckBox.left + deckBox.width * across;
		return {
			x: Math.min(deckBox.left + deckBox.width - margin, Math.max(deckBox.left + margin, rawX)),
			y: floor
		};
	}

	function wingsX(): number {
		const stageWidth = stageEl?.clientWidth || 390;
		const edge = (intern?.wantScale ?? 60) * 1.8;
		return isDesktopLayout ? stageWidth + edge : -edge;
	}

	function moveIntern(x: number, y: number): Promise<boolean> {
		if (!intern) return Promise.resolve(false);
		if (!isCalm) return intern.goTo(x, y);
		intern.trip?.done(false);
		intern.place(x, y);
		return Promise.resolve(true);
	}

	function goToStep(target: OnboardingStepId): void {
		if (destroyed || isExiting) return;
		if (notifyTimer) {
			clearTimeout(notifyTimer);
			notifyTimer = undefined;
		}
		step = target;
		beat = 0;
		litApps = [];
		shownFor = 0;
		toured = false;
		if (activeBarEl) activeBarEl.style.transform = isCalm ? 'scaleX(1)' : 'scaleX(0)';
		void runTourAfterLayout(target);
	}

	async function runTourAfterLayout(target: OnboardingStepId): Promise<void> {
		const visit = ++visitToken;
		const stale = () => destroyed || visit !== visitToken;
		await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
		if (stale() || !intern) return;

		intern.resize();
		const { ceiling, scale } = measureRoom();
		intern.act = null;
		intern.point = null;
		intern.gaze = null;
		intern.ceiling = ceiling;
		intern.wantScale = scale;
		intern.hush();

		const stops = tourFor(target);
		for (const stop of stops) {
			if (stale()) return;
			if (stop.beat !== undefined) beat = stop.beat;
			if (stop.light) litApps = stop.light;
			currentAcross = stop.across ?? 0.5;
			const { x, y } = spotFor(currentAcross);
			if (stop.enter && !isCalm) {
				intern.trip?.done(false);
				intern.scale = intern.wantScale;
				intern.place(wingsX(), y);
			}
			await moveIntern(x, y);
			if (stale()) return;
			if (stop.act && !isCalm) intern.perform(stop.act[0], stop.act[1]);
			intern.become(stop.form ?? 'stand');
			if (!stop.say) continue;
			await intern.say(stop.say);
			if (stop.after !== undefined && !stale()) beat = stop.after;
			await pause(READ_MS);
			if (stale()) return;
		}
		toured = true;
	}

	function answerWithIntern(form: FormName, message: string, act?: readonly [InternActName, number]): void {
		if (!intern || destroyed) return;
		visitToken += 1;
		const { x, y } = spotFor(0.5);
		intern.act = null;
		intern.point = null;
		intern.wantScale = measureRoom().scale;
		intern.hush();
		if (Math.abs(intern.y - y) > 2 || intern.trip) {
			void moveIntern(x, y).then((arrived) => {
				if (arrived && intern) {
					intern.become(form);
					if (act && !isCalm) intern.perform(act[0], act[1]);
				}
			});
		} else {
			intern.become(form);
			if (act && !isCalm) intern.perform(act[0], act[1]);
		}
		if (message) void intern.say(message);
	}

	function finish(skippedToLogin: boolean): void {
		if (isExiting || destroyed) return;
		visitToken += 1;
		if (notifyTimer) {
			clearTimeout(notifyTimer);
			notifyTimer = undefined;
		}
		markOnboardingCompleted();
		isExiting = true;
		intern?.hush();
		const waitMs = isCalm ? 0 : EXIT_MS;
		exitTimer = setTimeout(() => {
			if (!destroyed) onComplete({ skippedToLogin });
		}, waitMs);
	}

	async function handleEnableNotifications(): Promise<void> {
		if (isNotifyBusy) return;
		isNotifyBusy = true;
		notifyAsked = true;
		markPushAsked();

		let allowed = false;
		try {
			if (hasNativePush()) {
				allowed = (await startBeingNativelyReached()) === 'on';
			} else if (typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
				allowed = (await Notification.requestPermission()) === 'granted';
			}
		} catch (failure) {
			console.warn('onboarding notification permission request failed', failure);
		} finally {
			isNotifyBusy = false;
		}

		if (destroyed || isExiting) return;
		const speech = firstRunMessages[currentLocale.value].speech;
		if (allowed) {
			answerWithIntern('bell', speech.notifyGranted, ['cheer', 0.9]);
			const currentVisit = visitToken;
			notifyTimer = setTimeout(() => {
				if (!destroyed && visitToken === currentVisit) goToStep('permission');
			}, isCalm ? 300 : 1200);
		} else {
			goToStep('permission');
		}
	}

	async function handleGrantPermission(key: OnboardingPermissionKey): Promise<void> {
		if (pendingPermission || granted[key]) return;
		pendingPermission = key;
		let ok = false;

		try {
			if (key === 'accessibility') {
				if (isInsideTauriDesktopShell()) {
					const state = await askToUseThisComputerOnce(currentLocale.value);
					ok = Boolean(state?.isAllowed);
				} else {
					ok = true;
				}
			} else if (key === 'screen') {
				if (isInsideTauriDesktopShell()) {
					const plugin = await desktopControlShell();
					const answer = plugin ? await plugin.openPermissionGuide() : null;
					ok = Boolean(answer && !('refusal' in answer));
				} else {
					ok = true;
				}
			} else if (key === 'microphone') {
				if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
					const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
					for (const track of stream.getTracks()) track.stop();
					ok = true;
				} else {
					ok = true;
				}
			} else if (key === 'camera') {
				if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
					const stream = await navigator.mediaDevices.getUserMedia({ video: true });
					for (const track of stream.getTracks()) track.stop();
					ok = true;
				} else {
					ok = true;
				}
			}
		} catch (failure) {
			console.warn(`onboarding ${key} permission request failed`, failure);
		} finally {
			pendingPermission = null;
		}

		if (!ok || destroyed || isExiting) return;
		granted = { ...granted, [key]: true };
		const speech = firstRunMessages[currentLocale.value].speech;
		const formMap: Record<OnboardingPermissionKey, FormName> = {
			accessibility: 'stand',
			screen: 'stand',
			microphone: 'mic',
			camera: 'camera'
		};
		const messageMap: Record<OnboardingPermissionKey, string> = {
			accessibility: speech.grantedAccessibility,
			screen: speech.grantedScreen,
			microphone: speech.grantedMicrophone,
			camera: speech.grantedCamera
		};
		answerWithIntern(formMap[key], messageMap[key], formMap[key] === 'stand' ? ['cheer', 1] : undefined);
	}

	function handlePrimary(): void {
		if (step === 'notify' && !notifyAsked) {
			void handleEnableNotifications();
			return;
		}
		const next = nextStepOf(step);
		if (next === 'done') finish(false);
		else goToStep(next);
	}

	function handleSecondary(): void {
		const link = secondaryLink;
		if (!link) return;
		if (link.action === 'login') {
			finish(true);
		} else if (link.action === 'skip-to-notify') {
			goToStep('notify');
		} else if (link.action === 'skip-to-permission') {
			markPushAsked();
			goToStep('permission');
		}
	}

	function handleBack(): void {
		if (backTarget) goToStep(backTarget);
	}

	function pointInStage(event: PointerEvent | MouseEvent): { x: number; y: number } {
		const rect = stageEl?.getBoundingClientRect();
		if (!rect) return { x: 0, y: 0 };
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	}

	function handlePointerMove(event: PointerEvent): void {
		if (!intern) return;
		intern.gaze = pointInStage(event);
	}

	function handlePointerDown(event: PointerEvent): void {
		if (!intern) return;
		const point = pointInStage(event);
		intern.gaze = point;
		if (intern.touches(point.x, point.y)) intern.poke();
	}

	function handleStageClick(event: MouseEvent): void {
		const target = event.target;
		if (target instanceof Element && target.closest('button, a, [data-permission]')) return;
		if (storyIndex < 1) return;
		const point = pointInStage(event);
		if (intern?.touches(point.x, point.y)) return;
		const stageWidth = stageEl?.clientWidth || 390;
		if (point.x < stageWidth * BACK_ZONE) {
			handleBack();
		} else if (AUTO_ADVANCE_SECONDS[step]) {
			handlePrimary();
		}
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (isExiting) return;
		if (event.key === 'ArrowLeft' && backTarget) {
			event.preventDefault();
			handleBack();
		} else if (event.key === 'ArrowRight' && isStory && step !== 'anywhere') {
			event.preventDefault();
			handlePrimary();
		}
	}

	onMount(() => {
		destroyed = false;
		isMac = detectIsMac();
		isCalm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
		isDesktopLayout = (stageEl?.clientWidth || window.innerWidth) >= 768;

		if (stageEl) {
			intern = new Intern(stageEl, { scale: isDesktopLayout ? 82 : 60 });
			intern.onresize = () => {
				if (!intern) return;
				const { ceiling, scale } = measureRoom();
				intern.ceiling = ceiling;
				intern.wantScale = scale;
				if (!intern.trip) {
					const { x, y } = spotFor(currentAcross);
					intern.place(x, y);
				}
			};
		}

		const boundStage = stageEl;
		boundStage?.addEventListener('click', handleStageClick);

		goToStep('hello');

		lastTimestamp = performance.now();
		const tick = (now: number) => {
			if (destroyed) return;
			const passed = Math.min((now - lastTimestamp) / 1000, LONGEST_STEP);
			lastTimestamp = now;

			if (intern) walkThrough(intern, passed);

			if (isStory && activeBarEl) {
				shownFor += passed;
				const autoSeconds = AUTO_ADVANCE_SECONDS[step];
				const waits = Boolean(autoSeconds) && !isCalm;
				const ratio = isCalm ? 1 : Math.min(1, shownFor / (waits && autoSeconds ? autoSeconds : OPENING_SECONDS));
				activeBarEl.style.transform = `scaleX(${ratio})`;
				if (waits && autoSeconds && toured && shownFor >= autoSeconds && !isExiting) {
					const next = nextStepOf(step);
					if (next !== 'done') goToStep(next);
				}
			}

			frameId = requestAnimationFrame(tick);
		};
		frameId = requestAnimationFrame(tick);

		return () => {
			destroyed = true;
			visitToken += 1;
			boundStage?.removeEventListener('click', handleStageClick);
			cancelAnimationFrame(frameId);
			if (exitTimer) clearTimeout(exitTimer);
			if (notifyTimer) clearTimeout(notifyTimer);
			intern?.destroy();
			intern = null;
		};
	});
</script>

<svelte:window onkeydown={handleKeydown} />

<div
	bind:this={stageEl}
	id="internkim-first-run-onboarding"
	class={['onboarding-sky internkim-onboarding-sky-bg fixed inset-0 flex overflow-hidden text-white select-none md:items-center md:justify-center', isExiting && 'is-exiting']}
	role="dialog"
	aria-modal="true"
	aria-label={text.common.assistantName}
	tabindex="-1"
	onpointermove={handlePointerMove}
	onpointerdown={handlePointerDown}
>
	<div
		bind:this={innerEl}
		class="onboarding-inner relative flex h-full w-full flex-col md:h-[min(100%,620px)] md:max-w-[1040px] md:flex-row md:items-center md:gap-12 md:px-14"
	>
		<div class="onboarding-left relative z-[6] flex flex-none flex-col md:w-[390px] md:flex-none md:justify-center">
			<div class="relative flex h-12 items-center gap-2 px-1.5 md:mb-10 md:h-11 md:px-0">
				{#if backTarget}
					<button
						type="button"
						class="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffc845] md:-ml-3"
						aria-label={text.common.back}
						onclick={handleBack}
					>
						<ChevronLeftIcon class="size-[22px]" strokeWidth={2.4} />
					</button>
				{:else}
					<span class="size-11 shrink-0 md:hidden" aria-hidden="true"></span>
				{/if}

				{#if isStory}
					<div class="flex h-[3px] flex-1 gap-1 pr-2 md:max-w-[312px] md:pr-0" aria-hidden="true">
						{#each STORY_STEPS as barStep, index (barStep)}
							<i class="block h-full flex-1 overflow-hidden rounded-[3px] bg-white/28">
								{#if index < storyIndex}
									<b class="block h-full w-full rounded-[3px] bg-white"></b>
								{:else if index === storyIndex}
									<b
										bind:this={activeBarEl}
										class="block h-full w-full origin-left rounded-[3px] bg-white"
										style={isCalm ? 'transform: scaleX(1)' : 'transform: scaleX(0)'}
									></b>
								{:else}
									<b class="block h-full w-full origin-left rounded-[3px] bg-white" style="transform: scaleX(0)"></b>
								{/if}
							</i>
						{/each}
					</div>
				{/if}

				{#if !backTarget}
					<span class="size-11 shrink-0 md:hidden" aria-hidden="true"></span>
				{/if}
			</div>

			{#key step}
				<div bind:this={wordsEl} class="words-drop px-5 pt-2 md:px-0 md:pt-0">
					<h2 class="m-0 text-[31px] leading-[1.16] font-bold tracking-[-0.02em] break-keep text-white md:text-[44px] md:leading-[1.18]">
						{#each currentTitle as line, lineIndex (lineIndex)}
							{#if lineIndex > 0}<br />{/if}
							{line.before}{#if line.emphasis}<em class="not-italic text-[#ffc845]">{line.emphasis}</em>{/if}{line.after}
						{/each}
					</h2>
				</div>
			{/key}

			<div class="mt-8 hidden items-center gap-3 md:flex">
				<button
					type="button"
					disabled={isNotifyBusy}
					onclick={handlePrimary}
					class="inline-flex h-11 min-w-[124px] cursor-pointer items-center justify-center rounded-xl bg-white px-6 text-[15px] font-bold text-[#0d59b4] transition-[opacity,transform] hover:bg-white/95 active:scale-[0.98] disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffc845]"
				>
					{primaryLabel}
				</button>
				{#if secondaryLink}
					<button
						type="button"
						onclick={handleSecondary}
						class="inline-flex h-11 cursor-pointer items-center justify-center rounded-xl px-3 text-[14.5px] font-semibold text-white/90 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffc845]"
					>
						{secondaryLink.label}
					</button>
				{/if}
			</div>
		</div>

		<div class="relative flex min-h-0 flex-1 flex-col justify-end px-4 md:h-full md:px-0 md:pb-10">
			{#if hasCard}
				{#key step}
					<div
						bind:this={deckEl}
						class={[
							'deck-rise relative z-[2] w-full rounded-2xl',
							isBareCard
								? 'bg-transparent shadow-none'
								: 'bg-card text-foreground ring-1 ring-white/10 shadow-[0_18px_40px_-18px_rgb(3_26_72/0.6)]'
						]}
					>
						<OnboardingCards
							{step}
							{beat}
							{litApps}
							{isMac}
							{granted}
							{pendingPermission}
							onGrantPermission={handleGrantPermission}
						/>
					</div>
				{/key}
			{:else}
				<div class="h-1 flex-none" aria-hidden="true"></div>
			{/if}
		</div>

		<div bind:this={actionsEl} class="relative z-[6] mt-6 flex flex-none flex-col px-6 md:hidden">
			<button
				type="button"
				disabled={isNotifyBusy}
				onclick={handlePrimary}
				class="flex h-[52px] w-full cursor-pointer items-center justify-center rounded-[14px] bg-white text-[16px] font-bold text-[#0d59b4] transition-[opacity,transform] active:scale-[0.98] disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffc845]"
			>
				{primaryLabel}
			</button>
			<div class="mt-2 flex h-11 items-center justify-center">
				{#if secondaryLink}
					<button
						type="button"
						onclick={handleSecondary}
						class="h-11 cursor-pointer px-4 text-[14px] font-semibold text-white/90 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffc845]"
					>
						{secondaryLink.label}
					</button>
				{/if}
			</div>
		</div>
	</div>
</div>

<style>
	.onboarding-sky {
		z-index: var(--layer-panel);
		--ob-safe-top: max(env(safe-area-inset-top, 0px), var(--app-native-safe-top, 0px));
		--ob-safe-bottom: max(env(safe-area-inset-bottom, 0px), var(--app-native-safe-bottom, 0px));
		padding-top: calc(var(--ob-safe-top) + 4px);
		padding-bottom: calc(var(--ob-safe-bottom) + 8px);
		word-break: keep-all;
		touch-action: manipulation;
		-webkit-tap-highlight-color: transparent;
		transition: opacity 260ms ease;
	}

	.onboarding-sky.is-exiting {
		opacity: 0;
		pointer-events: none;
	}

	.words-drop {
		animation: onboarding-drop 0.45s cubic-bezier(0.22, 0.61, 0.36, 1) both;
	}

	.deck-rise {
		animation: onboarding-rise 0.5s cubic-bezier(0.22, 0.61, 0.36, 1) both;
	}

	.onboarding-sky :global(.intern) {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: visible;
		pointer-events: none;
		z-index: 4;
		transition: opacity 0.12s;
	}

	.onboarding-sky :global(.intern-shadow) {
		position: absolute;
		left: 0;
		top: 0;
		z-index: 3;
		pointer-events: none;
		border-radius: 50%;
		background: radial-gradient(closest-side, rgb(3 26 72 / 0.42), rgb(3 26 72 / 0.16) 60%, transparent);
	}

	.onboarding-sky :global(.intern-bubble) {
		position: absolute;
		left: 0;
		top: 0;
		z-index: 5;
		margin: 0;
		width: max-content;
		max-width: calc(100% - 24px);
		padding: 10px 15px;
		border-radius: 17px;
		background: #fff;
		color: #14213d;
		font-size: 14px;
		line-height: 20px;
		font-weight: 600;
		box-shadow: 0 10px 28px rgb(3 26 72 / 0.28);
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.18s;
	}

	.onboarding-sky :global(.intern-bubble.on) {
		opacity: 1;
	}

	.onboarding-sky :global(.intern-bubble::after) {
		content: '';
		position: absolute;
		left: var(--tail, 50%);
		bottom: -5px;
		width: 13px;
		height: 13px;
		margin-left: -6px;
		border-radius: 3px;
		background: inherit;
		transform: rotate(45deg);
	}

	@media (min-width: 768px) {
		.onboarding-sky :global(.intern-bubble) {
			font-size: 16px;
			line-height: 22px;
			padding: 11px 17px;
		}
	}

	@keyframes onboarding-drop {
		from {
			opacity: 0;
			transform: translateY(-12px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@keyframes onboarding-rise {
		from {
			opacity: 0;
			transform: translateY(14px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.onboarding-sky,
		.words-drop,
		.deck-rise {
			animation: none !important;
			transition: none !important;
		}
	}
</style>
