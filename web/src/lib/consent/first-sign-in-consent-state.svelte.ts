class FirstSignInConsent {
	isAccepted = $state(false);

	accept = () => {
		this.isAccepted = true;
	};
}

export const firstSignInConsent = new FirstSignInConsent();
