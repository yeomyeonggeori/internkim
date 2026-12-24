const copy = document.getElementById('copy');
copy?.addEventListener('click', () => {
	const range = document.createRange();
	range.selectNodeContents(document.getElementById('code'));
	const selection = getSelection();
	selection.removeAllRanges();
	selection.addRange(range);
	if (document.execCommand('copy')) copy.textContent = copy.dataset.copied;
});