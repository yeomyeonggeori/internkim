# capabilityd Trust Boundary

`capabilityd` serves the host Unix socket at `/run/internkim/capability.sock`.
The daemon creates the socket with mode `0660` and assigns the configured group,
which defaults to `blueclaw`.

Blueclaw is the trusted caller for `ToolInvokeContext` fields received over this
socket. The socket path itself is not a workspace path.

Requester task code runs as projected `bc_person_*` identities through the
Blueclaw POSIX helper. Those identities use a requester primary group plus
`bc_shared` and non-admin circle groups. They are not members of the `blueclaw`
service group and should not be able to open the host capability socket
directly.

`RequesterPersonID` is therefore trusted at the Blueclaw runtime boundary, not
at the model/tool-code boundary. `capabilityd` still rejects malformed requester
IDs at decode time, as defense in depth. Nothing in the context says where a
call came from, and capabilityd decides no approval from it.

`HoldID` is not taken on trust. A call that needs approval and names a hold is
carried out only after Blueclaw's ledger redeems it at
`POST /admin/api/held-call/redeem`, with the `TaskRunID`, requester, tool and
input the call carries. The ledger refuses a hold that run does not hold, one
another person asked for, one its requester did not approve, one approved for a
different call, and one already redeemed. A refusal, or a ledger that cannot be
reached, answers `approval_required`.

`DirectCallID` is not taken on trust either. admind records a call a member
makes through the public API, or a telling the company sends, once it has
authenticated it, and names the record in the call. capabilityd redeems it once
at admind's `POST /capability/api/direct-call/redeem` with the requester, tool
and input the call carries; admind keeps the record only while it holds the
request open. The redemption answers who ordered the call (`requester` or
`company`), which is what the tools that speak or read as someone go by.

A message that would go out as the requester can itself be an approval, so
`message_send` first asks Blueclaw at `POST /admin/api/held-call/awaiting` what a
reply in that place would answer. It is sent only when nothing waits there, or
when the requester ordered it directly with a token whose permission reaches the
waiting call. The agent's own runs never answer a question for the requester.
`message_question_answer` asks the same, and answers only a call the requester
ordered directly.
admind asks the same before it hands a public API message to the agent.

A call that needs approval runs only on one of the two. Every other reason a
call may proceed is decided once, by Blueclaw's gate, which writes it as a
hold.
