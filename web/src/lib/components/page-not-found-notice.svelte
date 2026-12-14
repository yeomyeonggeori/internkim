<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import HouseIcon from '@lucide/svelte/icons/house';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { homePath } from '$lib/home-path';

	const isKorean = $derived(currentLocale.value === 'ko');
</script>

<div role="alert" class="flex min-h-[60svh] flex-1 items-center justify-center p-6">
	<Card.Root class="w-full max-w-md">
		<Card.Header>
			<Card.Title>{isKorean ? '페이지를 찾을 수 없어요' : 'Page not found'}</Card.Title>
		</Card.Header>
		<Card.Content class="text-sm text-muted-foreground">
			{isKorean ? '주소가 바뀌었거나 없는 페이지예요.' : 'The address has changed, or the page does not exist.'}
		</Card.Content>
		<Card.Footer>
			<Button variant="outline" href={homePath}>
				<HouseIcon />
				{isKorean ? '홈으로' : 'Home'}
			</Button>
		</Card.Footer>
	</Card.Root>
</div>
