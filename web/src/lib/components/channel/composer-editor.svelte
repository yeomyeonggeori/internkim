<script lang="ts" module>
	export type TextBeforeCursor = { text: string; cursor: number };
</script>

<script lang="ts">
	import { Editor } from '@tiptap/core';
	import StarterKit from '@tiptap/starter-kit';
	import Link from '@tiptap/extension-link';
	import { MarkdownManager } from '@tiptap/markdown';
	import type { Slice } from '@tiptap/pm/model';
	import { EditorState } from '@tiptap/pm/state';
	import type { EditorView } from '@tiptap/pm/view';
	import { onDestroy, onMount } from 'svelte';
	import {
		applyComposerFormat,
		isComposerFormatActive,
		type ComposerFormat
	} from './composer-formatting';
	import { composerDocumentOf, markdownOfComposer } from './composer-markdown';
	import type { WrittenMention } from '$lib/messenger/mention-draft';
	import type { MentionLabel } from '$lib/messenger/mention-text';
	import { composerMentionHighlight } from './composer-mention-highlight';
	import { feelHaptic } from '$lib/native-shell/haptics';
	import { filesToAttachFromClipboard } from './clipboard-files';
	import { pastedParagraphsAsCopiedLines, pastedTextSlice } from './composer-paste';

	let {
		value = $bindable(''),
		activeFormats = $bindable([]),
		placeholder,
		disabled,
		acceptsDrop,
		ariaAttributes,
		mentionLabels,
		onKeydown,
		onInput,
		onSelectionChange,
		onCompositionEnd,
		onBlur,
		onPasteFiles
	}: {
		value?: string;
		activeFormats?: ComposerFormat[];
		placeholder: string;
		disabled: boolean;
		acceptsDrop: boolean;
		ariaAttributes: Record<string, string>;
		mentionLabels: () => MentionLabel[];
		onKeydown: (event: KeyboardEvent) => boolean;
		onInput: () => void;
		onSelectionChange: () => void;
		onCompositionEnd: () => void;
		onBlur: () => void;
		onPasteFiles: (files: File[]) => void;
	} = $props();

	const allFormats: ComposerFormat[] = [
		'bold',
		'italic',
		'strikethrough',
		'link',
		'orderedList',
		'bulletList',
		'quote',
		'code'
	];
	const hardBreakCharacter = '\n';
	const editorClass = 'markdown min-h-16 w-full px-2.5 py-2 text-base outline-none md:text-sm **:first:mt-0';

	const extensions = [
		StarterKit.configure({ heading: false, horizontalRule: false, underline: false, link: false }),
		Link.extend({ inclusive: false })
	];
	const markdownParser = new MarkdownManager({ extensions });

	let element = $state<HTMLDivElement | null>(null);
	let editor = $state<Editor | null>(null);
	let emittedValue = '';

	export function focus(): void {
		editor?.commands.focus('end');
	}

	export function focusSelection(): void {
		editor?.commands.focus();
	}

	export function personSelectionElement(): HTMLElement | null {
		if (!editor || editor.state.selection.empty || editor.view.composing) return null;
		return editor.view.dom;
	}

	export function clearFormatting(): void {
		editor?.chain().focus().unsetAllMarks().clearNodes().run();
	}

	export function reset(): void {
		emittedValue = '';
		value = '';
		activeFormats = [];
		if (!editor) return;
		const freshState = EditorState.create({
			schema: editor.state.schema,
			plugins: editor.state.plugins
		});
		editor.view.updateState(freshState);
	}

	export function format(chosen: ComposerFormat, askLinkAddress: () => string | null): void {
		if (editor) applyComposerFormat(editor, chosen, askLinkAddress);
	}

	export function insertText(inserted: string): void {
		editor?.chain().focus().insertContent({ type: 'text', text: inserted }).run();
	}

	export function textBeforeCursor(): TextBeforeCursor | undefined {
		if (!editor) return undefined;
		const cursorPosition = editor.state.selection.$from;
		const text = cursorPosition.parent.textBetween(0, cursorPosition.parentOffset, undefined, hardBreakCharacter);
		return { text, cursor: text.length };
	}

	export function writeMention(written: WrittenMention): void {
		if (!editor) return;
		const blockStart = editor.state.selection.$from.start();
		editor
			.chain()
			.focus()
			.insertContentAt(
				{ from: blockStart + written.from, to: blockStart + written.to },
				{ type: 'text', text: written.inserted }
			)
			.run();
	}

	function splitWithoutSending(current: Editor): boolean {
		return current.commands.first(({ commands }) => [
			() => commands.newlineInCode(),
			() => commands.splitListItem('listItem'),
			() => commands.setHardBreak()
		]);
	}

	function handleKeyDown(event: KeyboardEvent): boolean {
		if (onKeydown(event)) return true;
		if (event.key === 'Enter' && !event.isComposing && editor) {
			return splitWithoutSending(editor);
		}
		return false;
	}

	function handlePaste(view: EditorView, event: ClipboardEvent, slice: Slice): boolean {
		const files = filesToAttachFromClipboard(event.clipboardData);
		if (files.length > 0) {
			onPasteFiles(files);
			return true;
		}
		const plainText = event.clipboardData?.getData('text/plain') ?? '';
		const lines = pastedParagraphsAsCopiedLines(slice, plainText, view.state.selection.$from, view.state.schema);
		if (!lines) return false;
		view.dispatch(view.state.tr.replaceSelection(lines).scrollIntoView().setMeta('paste', true));
		return true;
	}

	function emit(current: Editor): void {
		emittedValue = current.isEmpty ? '' : markdownOfComposer(current.getJSON());
		value = emittedValue;
		onInput();
	}

	onMount(() => {
		if (!element) return;
		emittedValue = value;
		editor = new Editor({
			element: { mount: element },
			extensions: [...extensions, composerMentionHighlight(() => mentionLabels())],
			editable: !disabled,
			editorProps: {
				attributes: { ...ariaAttributes, class: editorClass, 'aria-multiline': 'true' },
				handleKeyDown: (_view, event) => handleKeyDown(event),
				handlePaste: (view, event, slice) => handlePaste(view, event, slice),
				clipboardTextParser: (text, context, _plain, view) => pastedTextSlice(text, context, view.state.schema),
				handleDrop: () => !acceptsDrop,
				handleDOMEvents: {
					pointerdown: (_view, event) => feelTap(event),
					compositionend: () => tellCompositionEnded()
				}
			},
			onUpdate: ({ editor: current }) => emit(current),
			onSelectionUpdate: () => onSelectionChange(),
			onTransaction: ({ editor: current }) => {
				activeFormats = allFormats.filter((candidate) => isComposerFormatActive(current, candidate));
			},
			onBlur: () => onBlur()
		});
		showValue(editor);
	});

	function showValue(current: Editor): void {
		const shown = composerDocumentOf(value, (markdown) => markdownParser.parse(markdown));
		current.commands.setContent(shown, { emitUpdate: false });
	}

	onDestroy(() => editor?.destroy());

	function tellCompositionEnded(): false {
		queueMicrotask(onCompositionEnd);
		return false;
	}

	function feelTap(event: PointerEvent): false {
		if (event.pointerType === 'touch' && !disabled) feelHaptic('touch');
		return false;
	}

	$effect(() => {
		if (!editor || value === emittedValue) return;
		emittedValue = value;
		showValue(editor);
	});

	$effect(() => {
		editor?.setEditable(!disabled, false);
	});

	$effect(() => {
		if (!editor) return;
		const attributes = { ...ariaAttributes, class: editorClass, 'aria-multiline': 'true' };
		editor.setOptions({ editorProps: { ...editor.options.editorProps, attributes } });
	});
</script>

<div class="relative w-full min-w-0 flex-1" data-slot="input-group-control">
	{#if value.trim() === ''}
		<span
			class="text-muted-foreground pointer-events-none absolute top-2 left-2.5 text-base md:text-sm"
			aria-hidden="true"
		>
			{placeholder}
		</span>
	{/if}
	<div bind:this={element} class="tiptap {editorClass}"></div>
</div>
