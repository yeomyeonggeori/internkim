package blueclaw

func MessengerConversationAddress(conversationID string) string {
	return BlueclawMessengerPlatform + ":" + conversationID
}

func MessengerThreadAddress(conversationID string, threadRootID string) string {
	return MessengerConversationAddress(conversationID) + ":" + threadRootID
}
