import { isSupabaseConfigured, supabase } from '$lib/supabase';

export function refreshOnAnotherAccount(refresh: () => void): () => void {
	if (!isSupabaseConfigured()) return () => {};
	let shownAccountID = '';
	const { data } = supabase().auth.onAuthStateChange((_event, session) => {
		const accountID = session?.user.id ?? '';
		if (!accountID) return;
		const isAnotherAccount = shownAccountID !== '' && accountID !== shownAccountID;
		shownAccountID = accountID;
		if (isAnotherAccount) refresh();
	});
	return () => data.subscription.unsubscribe();
}
