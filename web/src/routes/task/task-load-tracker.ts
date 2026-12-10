export type TaskLoadOptions = {
	reloadState?: boolean;
};

export type LoadTask = (week: string, options?: TaskLoadOptions) => Promise<boolean>;

export const supersededLoadIsNotAFailure = true;
