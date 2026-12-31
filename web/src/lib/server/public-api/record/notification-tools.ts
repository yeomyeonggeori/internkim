import { z } from 'zod';
import { askTheProject } from '$lib/server/project-function';
import type { conversationMuteInputSchema, notificationSettingsSetInputSchema } from '../catalog/notifications';
import {
	attendanceReachFromStored,
	categoriesChoosableBy,
	choicesFromStored,
	isAttendanceReach,
	isNotificationCategory,
	isTaskReach,
	storedFromChoices,
	taskReachFromStored
} from './notifications';
import type { RecordContext, ToolBearer, ToolPlace } from './company';
import {
	notificationCategories,
	notificationSettingsResultSchema,
	type AttendanceReach,
	type NotificationCategory,
	type TaskReach
} from '../catalog/notifications';
import type { ConversationMuteResult, NotificationSettingsResult, NotificationTestSendResult } from '../catalog/notifications';
import { InputRefused, AccessRefused, refusalOfPostgresError, ServiceUnanswered } from '../refusal';

export type NotificationSettingsSetInput = z.infer<typeof notificationSettingsSetInputSchema>;

export type ConversationMuteInput = z.infer<typeof conversationMuteInputSchema>;

function requesterAdministers(context: RecordContext): boolean {
	return context.people.find((person) => person.personID === context.requesterID)?.isAdmin === true;
}

async function storedSettings(context: RecordContext): Promise<unknown> {
	const { data, error } = await context.caller.rpc('my_notification_settings');
	if (error) throw refusalOfPostgresError(error);
	return data;
}

async function mutedConversationIDs(context: RecordContext): Promise<string[]> {
	const { data, error } = await context.caller.rpc('my_muted_conversations');
	if (error) throw refusalOfPostgresError(error);
	return notificationSettingsResultSchema.shape.mutedConversationIDs.parse(data).sort();
}

async function settingsAnswered(context: RecordContext): Promise<NotificationSettingsResult> {
	const stored = await storedSettings(context);
	const chosen = choicesFromStored(stored);
	const choosable = categoriesChoosableBy(requesterAdministers(context));
	return {
		categories: notificationCategories.map((category) => ({
			category,
			isOn: chosen[category],
			isChoosable: choosable.includes(category)
		})),
		attendanceReach: attendanceReachFromStored(stored),
		taskReach: taskReachFromStored(stored),
		mutedConversationIDs: await mutedConversationIDs(context)
	};
}

export async function notificationSettingsGet(
	context: RecordContext
): Promise<NotificationSettingsResult> {
	return settingsAnswered(context);
}

function categoryAsked(named: string, choosable: NotificationCategory[]): NotificationCategory {
	const category = named.trim();
	if (!isNotificationCategory(category)) {
		throw new InputRefused(`nobody is told about ${category || 'a category with no name'}, so there is nothing to choose`, 'no_such_notification_category');
	}
	if (!choosable.includes(category)) {
		throw new AccessRefused(`only an administrator chooses whether to be told about ${category}`, 'category_not_choosable');
	}
	return category;
}

function reachAsked(named: string): AttendanceReach {
	const reach = named.trim();
	if (!isAttendanceReach(reach)) {
		throw new InputRefused(`${reach || 'a reach with no name'} is not a reach attendance notices have`, 'no_such_attendance_reach');
	}
	return reach;
}

function taskReachAsked(named: string): TaskReach {
	const reach = named.trim();
	if (!isTaskReach(reach)) {
		throw new InputRefused(`${reach || 'a reach with no name'} is not a reach task notices have`, 'no_such_task_reach');
	}
	return reach;
}

export async function notificationSettingsSet(
	context: RecordContext,
	input: NotificationSettingsSetInput
): Promise<NotificationSettingsResult> {
	const turnOn = input.turnOn ?? [];
	const turnOff = input.turnOff ?? [];
	const namesNoReach = input.attendanceReach === undefined && input.taskReach === undefined;
	if (turnOn.length === 0 && turnOff.length === 0 && namesNoReach) {
		throw new InputRefused('a notification change names at least one category to turn on or off, or a reach');
	}

	const choosable = categoriesChoosableBy(requesterAdministers(context));
	const stored = await storedSettings(context);
	const chosen = choicesFromStored(stored);
	for (const named of turnOn) chosen[categoryAsked(named, choosable)] = true;
	for (const named of turnOff) chosen[categoryAsked(named, choosable)] = false;
	const attendanceReach =
		input.attendanceReach === undefined ? attendanceReachFromStored(stored) : reachAsked(input.attendanceReach);
	const taskReach = input.taskReach === undefined ? taskReachFromStored(stored) : taskReachAsked(input.taskReach);

	const { error } = await context.caller.rpc('notification_settings_set', {
		chosen: storedFromChoices(chosen, attendanceReach, taskReach)
	});
	if (error) throw refusalOfPostgresError(error);
	return settingsAnswered(context);
}

function conversationAsked(input: ConversationMuteInput): string {
	const conversationID = input.conversationID?.trim();
	if (!conversationID) throw new InputRefused('this call names the conversation it is about');
	return conversationID;
}

async function mutingAnswered(
	context: RecordContext,
	conversationID: string,
	isMuted: boolean
): Promise<ConversationMuteResult> {
	return { conversationID, isMuted, mutedConversationIDs: await mutedConversationIDs(context) };
}

export async function conversationMute(
	context: RecordContext,
	input: ConversationMuteInput
): Promise<ConversationMuteResult> {
	const conversationID = conversationAsked(input);
	const { error } = await context.caller.rpc('conversation_mute', { conversation: conversationID });
	if (error) throw refusalOfPostgresError(error);
	return mutingAnswered(context, conversationID, true);
}

export async function conversationUnmute(
	context: RecordContext,
	input: ConversationMuteInput
): Promise<ConversationMuteResult> {
	const conversationID = conversationAsked(input);
	const { error } = await context.caller.rpc('conversation_unmute', { conversation: conversationID });
	if (error) throw refusalOfPostgresError(error);
	return mutingAnswered(context, conversationID, false);
}

const testSentSchema = z.object({ reached: z.number().int() });

const testRefusedSchema = z.object({ error: z.string() });

export async function notificationTestSend(bearer: ToolBearer, place: ToolPlace): Promise<NotificationTestSendResult> {
	const answered = await askTheProject(place.environment, 'notify-test', {}, bearer.accessToken);
	const sent = testSentSchema.safeParse(answered.body);
	if (answered.status < 300 && sent.success) return { reachedCount: sent.data.reached };
	const refused = testRefusedSchema.safeParse(answered.body);
	throw new ServiceUnanswered(refused.success ? refused.data.error : `the test notification answered ${answered.status}`);
}
