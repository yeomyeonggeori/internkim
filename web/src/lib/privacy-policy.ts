import { privacyLabel } from './i18n/privacy-label';

export const privacyContact = {
	email: 'iam@dawn.kim',
	phone: '010-8430-7345',
	internationalPhone: '+82 10-8430-7345',
	phoneHref: 'tel:+821084307345'
} as const;

export const serviceOperator = {
	ko: { service: '김인턴', operator: '여명거리' },
	en: { service: 'Intern Kim', operator: 'Yeomyeonggeori' }
} as const;

export const aiServicesSectionId = 'ai-services';

const aiGateways = ['OpenRouter', 'Vercel AI Gateway', 'Cloudflare AI Gateway', 'Amazon Bedrock', 'Google Vertex AI', 'Microsoft Azure'].join(', ');
const aiModelProviders = ['Anthropic', 'OpenAI', 'Google', 'Meta', 'Microsoft', 'Amazon', 'xAI', 'Mistral', 'DeepSeek', 'Z.ai', 'Cloudflare'].join(', ');

export const privacyPolicy = {
	ko: {
		title: privacyLabel.ko,
		service: serviceOperator.ko.service,
		effectiveDate: '2026-12-05',
		introduction: '이 방침은 여명거리가 운영하는 김인턴(intern.kim) 웹 서비스와 김인턴 업무 도구(MCP) 연결에 적용됩니다. 김인턴은 회사 업무용 서비스이며 만 14세 미만은 이용할 수 없습니다.',
		sections: [
			{
				title: '직접 설치한 김인턴',
				paragraphs: [
					'김인턴은 오픈소스입니다. 회사가 직접 설치한 서비스에서는 해당 운영사가 데이터베이스와 파일 저장소의 위치, 접근 권한, 보관·삭제 방법, 사용할 외부 서비스를 정합니다. 직접 설치한 서비스의 데이터 처리는 해당 운영사에 문의해 주세요. 아래 운영 환경 설명은 여명거리의 기본 호스팅을 기준으로 합니다.'
				]
			},
			{
				title: '계정과 업무 정보',
				paragraphs: [
					'이메일 주소와 로그인 인증 정보는 본인 확인, 계정 보호, 회사 소속 확인에 사용합니다. 회사명, 구성원 정보와 역할은 사용자가 어느 워크스페이스에서 어떤 업무를 수행할 수 있는지 판단하는 데 사용합니다.',
					'업무, 일정, 근태, 고객 정보, 회사 지표 등 조직 기록은 회사 워크스페이스에 저장됩니다. 에이전트의 대화 이력, 실행 기록, 메모리, 작업 파일과 메신저 첨부의 원본은 회사 컴퓨터에, 메일 첨부의 원본은 메일 서버에 있습니다. 파일을 열거나 보내면 사본이 파일 저장소에 최대 7일 보관됩니다. 자료실 문서와 프로필 이미지는 파일 저장소에 원본으로 보관됩니다. 파일은 회사, 지정된 서클 또는 지정된 사람만 열 수 있고, 회사가 공개하거나 링크로 공유한 자료실 문서는 그 대상도 열 수 있습니다.',
					'공식 서비스는 로그인과 앱 연결을 처리하고 오류를 진단하기 위해 인증·권한 정보와 요청 시각, 처리 결과 등 운영 기록을 처리합니다.'
				]
			},
			{
				title: 'Claude와 외부 앱 연결',
				paragraphs: [
					'외부 앱에 로그인한 뒤 김인턴 계정과 허용 범위를 확인하고 연결할 수 있습니다. 외부 앱에서 도구를 실행하면 요청 내용과 도구 인자가 김인턴으로 전송되고, 도구가 반환한 업무 정보나 파일이 연결한 앱으로 전달됩니다.',
					'Claude 디렉터리에 제공하는 연결 주소는 항상 읽기 전용입니다. 계정이 볼 수 있는 자료를 조회할 수 있습니다. 김인턴 MCP에 별도로 직접 연결할 때는 사용자가 쓰기 권한도 선택할 수 있으며, 이 경우 허용된 도구로 기록을 변경하거나 메시지를 보낼 수 있습니다. 설정에서 연결 앱의 권한을 해제하면 이후 접근이 중단됩니다. 연결 앱이 이미 받은 자료는 해당 앱의 방침을 따릅니다.'
				]
			},
			{
				id: aiServicesSectionId,
				title: '처리에 관여하는 서비스',
				paragraphs: [
					'Cloudflare는 웹 및 API 요청 처리와 인증 메일 발송을 담당합니다. Supabase는 계정 인증, 업무용 데이터베이스와 파일 저장소를 제공합니다. 김인턴 운영 데이터베이스의 위치는 호주 시드니입니다.',
					'김인턴에게 보내는 메시지와 첨부 파일, 업무에 필요한 회사 정보는 답변을 만들기 위해 외부 AI 서비스로 전송됩니다. 요청은 중계 서비스를 거쳐 선택된 모델 제공사에 전달됩니다.',
					`중계 서비스: ${aiGateways}.`,
					`모델 제공사: ${aiModelProviders}.`,
					'예를 들어 화면 검토를 요청하면 검토 지시와 선택한 화면 이미지가, 문서 분류를 요청하면 문서 제목과 분류에 쓸 텍스트가 전송됩니다. 웹 검색·조회 도구는 검색어나 대상 주소를 위의 중계 서비스로 보냅니다. 이런 외부 처리는 읽기 권한으로 관련 도구를 이용할 때에도 발생할 수 있습니다.',
					'메일 계정을 연결하면 사용자가 선택한 메일 제공자가 요청을 처리하고, 발송 메일은 지정한 수신인에게 전달됩니다.',
					'유료 구독이나 크레딧 결제를 선택하면 Stripe가 회사·고객 식별자와 구독·결제 정보를 처리합니다. 기기 알림을 켜면 웹 브라우저의 푸시 서비스, Apple(APNs) 또는 Google(FCM)이 기기 식별 토큰이나 구독 주소와 알림 내용을 처리합니다.'
				]
			},
			{
				title: '보관과 삭제',
				paragraphs: [
					'로그아웃하면 해당 브라우저의 세션이 종료됩니다. 외부 앱을 연결하면 김인턴은 회원 식별자, 연결한 앱의 식별자, 허용한 권한을 저장합니다. 이 연결 기록은 사용자가 앱 연결을 해제하거나 해당 회원 레코드가 삭제될 때까지 보관되므로 30일을 넘을 수 있습니다. 앱 연결을 해제하면 해당 앱의 접근 권한을 회수합니다. 회사 워크스페이스의 업무 기록은 로그아웃하거나 앱 연결을 해제한 뒤에도 남습니다.',
					'직원의 퇴사 처리는 계정 접근을 차단합니다. 공동으로 작성한 업무 기록과 문서는 워크스페이스의 자료로 남으며, 권한 있는 회사 관리자가 관리합니다. 직접 운영하는 회사의 데이터베이스, 파일, 로그와 백업의 보관·파기 기준은 그 회사의 정책에 따릅니다. 여명거리의 기본 호스팅을 이용하고 있다면 개인정보보호책임자에게 특정 정보의 보유 여부, 보관 기준 또는 삭제를 요청할 수 있습니다.',
					'파일 사본은 만든 날부터 7일이 지나면 삭제합니다. 자료실 문서와 프로필 이미지는 회사나 본인이 삭제하거나 바꿀 때까지 보관합니다. 메시지를 삭제하면 그 메시지로는 첨부를 더는 열 수 없지만, 파일은 회사 컴퓨터에 남을 수 있습니다. 접근 권한이 없어져도 이미 발급된 파일 주소는 최대 1시간, 프로필 이미지와 알림에 실린 사진의 주소는 최대 24시간 동안 열릴 수 있습니다.'
				]
			}
		],
		contactHeading: '열람·정정·삭제 및 처리정지 요청',
		contact: '프로필 설정에서 내 정보를 수정하고 연결한 앱을 해제할 수 있습니다. 개인정보에 대한 열람, 정정, 삭제 또는 처리정지는 여명거리에 요청할 수 있습니다.',
		contactName: '개인정보보호책임자 김여명',
		effective: '시행일'
	},
	en: {
		title: privacyLabel.en,
		service: serviceOperator.en.service,
		effectiveDate: '2026-12-05',
		introduction: 'This policy covers the Intern Kim web service (intern.kim) and workspace tool connector (MCP) operated by Yeomyeonggeori. Intern Kim is a workplace service. Children under 14 may not use it.',
		sections: [
			{
				title: 'Self-hosted installations',
				paragraphs: [
					'Intern Kim is open source. If a company runs its own installation, that operator chooses the database and file storage locations, access permissions, retention and deletion practices, and external services. Contact that operator about its handling of personal information. The hosted infrastructure described below is the deployment operated by Yeomyeonggeori.'
				]
			},
			{
				title: 'Account and workspace information',
				paragraphs: [
					'We use your email address and authentication information to verify your identity, protect your account and establish company membership. Your company name, membership and role determine which workspace and operations you can access.',
					'Tasks, calendar entries, attendance records, customer information and company metrics are stored in the company workspace. The originals of the agent’s conversations, run history, memory, working files and messenger attachments are on the company computer, and those of mail attachments are on the mail server. When you open or send a file, a copy is kept in file storage for up to seven days. Data room documents and profile images are kept in file storage as originals. A file can be opened only by the company, a designated circle or designated people, and a data room document the company publishes or shares by link can also be opened by its audience.',
					'To handle sign-in, connect apps and diagnose errors, the hosted service processes authentication, authorization and operational records, such as request times and results.'
				]
			},
			{
				title: 'Connecting Claude or another app',
				paragraphs: [
					'When you connect an app, you can review your Intern Kim account and the access you grant. When the app uses a tool, it sends the request and tool inputs to Intern Kim. Intern Kim returns the requested workspace information or files to that app.',
					'The endpoint provided for the Claude directory is always read-only. It can retrieve records that your account can see. When you connect directly to the general Intern Kim MCP endpoint, you can also grant write access, which lets supported tools change records or send messages. You can revoke the connection in Settings to stop further access. The app’s own policy governs copies it already received.'
				]
			},
			{
				id: aiServicesSectionId,
				title: 'Services that process information',
				paragraphs: [
					'Cloudflare handles web and API requests and sends authentication emails. Supabase provides account authentication, the workspace database and file storage. The hosted production database is located in Sydney, Australia.',
					'The messages and attachments you send to Intern Kim, and the company information a task needs, are sent to external AI services to write the answer. A request passes through a gateway to the selected model provider.',
					`Gateways: ${aiGateways}.`,
					`Model providers: ${aiModelProviders}.`,
					'A request to review an artifact sends your review instructions and selected screenshots. A request to classify a document sends its title and the text used for classification. Web search and fetch tools send your query or the requested URL to one of the gateways above. These tools may use external services even when an app has read access.',
					'Your chosen mailbox provider processes operations involving a connected mailbox. Outgoing email is delivered to the recipients you specify.',
					'If you purchase a subscription or credits, Stripe processes company and customer identifiers and subscription or payment information. If you turn on device notifications, your browser’s push service, Apple (APNs) or Google (FCM) processes a device token or subscription endpoint and the notification content.'
				]
			},
			{
				title: 'Retention and deletion',
				paragraphs: [
					'Signing out ends the session on that browser. When you connect an external app, Intern Kim stores your member identifier, the app’s client identifier and the permission you granted. This connection record is kept until you disconnect the app or your workspace membership record is deleted, which can be longer than 30 days. Disconnecting the app revokes its access. Workspace records remain available to the company after signing out or disconnecting an app.',
					'Offboarding an employee blocks their account access. Shared work records and documents remain in the workspace under the control of authorized company administrators. Operators of self-hosted installations set their policies for keeping or deleting databases, files, logs and backups. For Yeomyeonggeori’s hosted service, you can ask the privacy contact whether particular information is held, how long it is kept, or to have it deleted.',
					'File copies are deleted seven days after they are made. Data room documents and profile images are kept until the company or the person deletes or replaces them. Once a message is deleted its attachment can no longer be opened through it, but the file may remain on the company computer. After access is removed, a file address already issued may still open for up to one hour, and the address of a profile image or of a picture in a notification for up to 24 hours.'
				]
			}
		],
		contactHeading: 'Access, correction, deletion and restriction requests',
		contact: 'In profile settings you can update your details and revoke connected apps. You may also contact Yeomyeonggeori to request access to, correction or deletion of, or restrictions on processing of your personal information.',
		contactName: 'Privacy officer: Dawn Kim',
		effective: 'Effective date'
	}
} as const;
