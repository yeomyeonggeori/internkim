export class LatestRegistered<Value> {
	#registered: readonly Value[] = [];
	#current = $state.raw<Value | undefined>(undefined);

	get current(): Value | undefined {
		return this.#current;
	}

	register(value: Value): () => void {
		this.#keep([...this.#registered, value]);
		return () => this.#keep(this.#registered.filter((other) => other !== value));
	}

	#keep(registered: readonly Value[]): void {
		this.#registered = registered;
		this.#current = registered.at(-1);
	}
}
