export const toolsThePersonCallsThemself: Record<string, string> = {
  host_run_approve: 'A call the agent holds is approved or rejected by the person who asked for the run, and this session is the agent acting for them.',
};

export const toolsKeptInTheApp: Record<string, string> = {
  person_consent_add: 'A person reads the terms and agrees to them on the screen that shows them.',
  person_account_delete: 'It ends the account for good, so the person confirms it in the app they signed in to.',
  secret_add: "The app's page seals a secret before it leaves the browser, so that no model ever reads it.",
  secret_sealing_key_get: "The app's page seals a secret with it before the secret leaves the browser.",
  plugin_set: "The company's computer keeps a plugin with it after plugin_add showed an administrator the review.",
  message_reported_delete: 'conversation_report_update calls it when an administrator removes a reported message.',
  attendance_team_page_get: 'An earlier release of the app calls it; attendance_team_dashboard_get answers more.',
  task_label_get: 'task_add asks it for the labels of the task it adds.',
  document_read: "It reads a file for the agent on the company's computer, and a call from here carries it none.",
  image_read: "It reads a picture for the agent on the company's computer, and a call from here carries it none.",
};
