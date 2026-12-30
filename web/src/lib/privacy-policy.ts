import inferenceProviders from '../../../internal/modelladder/inference_providers.json';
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

const aiGateway = 'OpenRouter';
const inferenceProviderNames = inferenceProviders.map((provider) => provider.name).join(', ');

function overseasInferenceProviders(locale: 'ko' | 'en'): string {
	const countryNames = new Intl.DisplayNames([locale], { type: 'region' });
	const overseas = inferenceProviders.filter((provider) => provider.country !== 'KR');
	const countries = [...new Set(overseas.map((provider) => provider.country))];
	return countries
		.map((country) => {
			const names = overseas.filter((provider) => provider.country === country).map((provider) => provider.name);
			return `${countryNames.of(country) ?? country}: ${names.join(', ')}`;
		})
		.join('; ');
}

export const privacyPolicy = {
	ko: {
		title: privacyLabel.ko,
		service: serviceOperator.ko.service,
		effectiveDate: '2026-12-30',
		introduction: '이 방침은 여명거리가 운영하는 김인턴(intern.kim) 웹 서비스와 앱, 김인턴 업무 도구(MCP) 연결에 적용됩니다. 김인턴은 회사 업무용 서비스이며 만 14세 미만은 이용할 수 없습니다.',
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
					'이메일 주소와 로그인 인증 정보는 본인 확인, 계정 보호, 회사 소속 확인에 사용합니다. 이름, 프로필 사진, 직함과 소속 팀, 그리고 입력한 경우의 전화번호는 동료가 서로를 알아보고 연락하는 데 사용합니다. 회사명, 구성원 정보와 역할은 사용자가 어느 워크스페이스에서 어떤 업무를 수행할 수 있는지 판단하는 데 사용합니다.',
					'업무, 일정, 근태, 고객 정보, 회사 지표 등 조직 기록은 회사 워크스페이스에 저장됩니다. 에이전트의 대화 이력, 실행 기록, 메모리, 작업 파일과 메신저 첨부의 원본은 회사 컴퓨터에, 메일 첨부의 원본은 메일 서버에 있습니다. 파일을 열거나 보내면 사본이 파일 저장소에 최대 7일 보관됩니다. 구독 중인 회사의 메신저 첨부는 포함된 용량 안에서 파일 저장소에도 보관되며, 구독이 끝난 뒤의 보관 기간은 ‘보관과 삭제’에서 설명합니다. 자료실 문서와 프로필 이미지는 파일 저장소에 원본으로 보관됩니다. 파일은 회사, 지정된 서클 또는 지정된 사람만 열 수 있고, 회사가 공개하거나 링크로 공유한 자료실 문서는 그 대상도 열 수 있습니다.',
					'공식 서비스는 로그인과 앱 연결을 처리하고 오류를 진단하기 위해 인증·권한 정보와 요청 시각, 처리 결과 등 운영 기록을 처리합니다.',
					'메시지, AI 답변 또는 대화 상대를 신고하면 신고한 사람, 신고된 사람, 신고 이유, 적은 설명이 회사 워크스페이스에 저장됩니다. 메시지를 신고하면 회사 컴퓨터에서 그 메시지를 읽어 사본을 신고와 함께 저장합니다. 신고는 그 회사의 관리자가 확인합니다. AI 답변에 대한 신고는 답변을 개선하기 위해 회사 이름, 신고 시각, 신고 이유, 신고한 사람이 적은 설명, 답변 내용과 함께 서비스 운영자에게도 이메일로 전달됩니다. 차단 기록은 회사 워크스페이스에 저장되고, 회사 컴퓨터의 메신저가 차단된 메시지를 거절할 수 있도록 그 메신저에 전달됩니다. 화면에서 차단한 사람의 목록은 차단한 본인만 볼 수 있습니다.'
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
					'Cloudflare는 웹 및 API 요청 처리와 인증 메일, 파일 보관 안내 메일 발송을 담당합니다. Supabase는 계정 인증, 업무용 데이터베이스와 파일 저장소를 제공합니다. 김인턴 운영 데이터베이스의 위치는 호주 시드니입니다.',
					`김인턴에게 보내는 메시지와 첨부 파일, 업무에 필요한 회사 정보는 답변을 만들기 위해 외부 AI 서비스로 전송됩니다. 요청은 중계 서비스 ${aiGateway}를 거쳐 아래 AI 처리 업체 중 한 곳에서 처리되며, 그 밖의 업체로는 보내지 않습니다.`,
					`AI 처리 업체: ${inferenceProviderNames}.`,
					'받은 내용을 모델 학습에 쓰는 업체로는 보내지 않습니다.',
					`예를 들어 화면 검토를 요청하면 검토 지시와 선택한 화면 이미지가, 문서 분류를 요청하면 문서 제목과 분류에 쓸 텍스트가 전송됩니다. 웹 검색·조회 도구는 검색어나 대상 주소를 ${aiGateway}로 보냅니다. 이런 외부 처리는 읽기 권한으로 관련 도구를 이용할 때에도 발생할 수 있습니다.`,
					'말로 입력하면 브라우저나 휴대폰에 내장된 음성 인식이 소리를 글로 바꿉니다. 브라우저와 휴대폰에 따라 소리가 음성 인식을 만든 회사로 전송되며(예: Chrome은 Google, 아이폰은 Apple), 그 처리는 해당 회사의 방침을 따릅니다. 내장 음성 인식을 쓸 수 없으면 녹음을 회사 컴퓨터로 보내 글로 바꿉니다.',
					'메일 계정을 연결하면 사용자가 선택한 메일 제공자가 요청을 처리하고, 발송 메일은 지정한 수신인에게 전달됩니다.',
					'웹에서 유료 구독이나 크레딧을 결제하면 Stripe가 회사·고객 식별자와 구독·결제 정보를 처리합니다. 아이폰 앱에서 App Store로 구매하면 Apple이 결제를 처리합니다. 김인턴은 회사 식별자를 Apple에 보내고, 구매를 확인해 회사의 구독과 크레딧에 반영하기 위해 Apple에서 거래 식별자, 상품, 구독 기간 같은 거래 정보를 받습니다. 안드로이드 앱에서 Google Play로 구매하면 Google이 결제를 처리합니다. 김인턴은 회사 식별자를 Google에 보내고, 구매를 확인해 회사의 구독과 크레딧에 반영하기 위해 Google에서 주문 번호, 상품, 구독 기간 같은 거래 정보를 받습니다. 기기 알림을 켜면 웹 브라우저의 푸시 서비스, Apple(APNs) 또는 Google(FCM)이 기기 식별 토큰이나 구독 주소와 알림 내용을 처리합니다.'
				]
			},
			{
				title: '보관과 삭제',
				paragraphs: [
					'로그아웃하면 해당 브라우저나 앱의 세션이 종료됩니다. 외부 앱을 연결하면 김인턴은 회원 식별자, 연결한 앱의 식별자, 허용한 권한을 저장합니다. 이 연결 기록은 사용자가 앱 연결을 해제하거나 해당 회원 레코드가 삭제될 때까지 보관되므로 30일을 넘을 수 있습니다. 앱 연결을 해제하면 해당 앱의 접근 권한을 회수합니다. 회사 워크스페이스의 업무 기록은 로그아웃하거나 앱 연결을 해제한 뒤에도 남습니다.',
					'직원의 퇴사 처리는 계정 접근을 차단합니다. 공동으로 작성한 업무 기록과 문서는 워크스페이스의 자료로 남으며, 권한 있는 회사 관리자가 관리합니다. 직접 운영하는 회사의 데이터베이스, 파일, 로그와 백업의 보관·파기 기준은 그 회사의 정책에 따릅니다.',
					'파일 사본은 만든 날부터 7일이 지나면 삭제합니다. 구독 중 보관한 메신저 첨부는 그 첨부를 담은 메시지가 모두 삭제될 때까지 보관합니다. 자료실 문서와 프로필 이미지는 회사나 본인이 삭제하거나 바꿀 때까지 보관합니다. 메시지를 삭제하면 그 메시지로는 첨부를 더는 열 수 없지만, 파일은 회사 컴퓨터에 남을 수 있습니다. 접근 권한이 없어져도 이미 발급된 파일 주소는 최대 1시간, 프로필 이미지와 알림에 실린 사진의 주소는 최대 24시간 동안 열릴 수 있습니다.',
					'여명거리의 기본 호스팅에서는 구독이 완전히 끝난 뒤에도 90일 동안 메신저 첨부를 그대로 보관하며, 그 안에 다시 구독하면 삭제하지 않습니다. 90일이 지나면 회사 컴퓨터에 같은 파일이 있음을 확인한 첨부부터 파일 저장소에서 삭제합니다. 구독이 끝났을 때와 삭제하기 30일 전, 7일 전에 회사 관리자 모두에게 이메일로 알리며, 세 번의 안내가 모든 관리자에게 가기 전에는 삭제하지 않습니다. 카드 결제가 실패한 것만으로는 이 기간이 시작되지 않습니다.',
					'여명거리의 기본 호스팅은 개인정보를 이용 목적을 이룰 때까지 보관합니다. 계정 정보는 계정이 삭제될 때까지, 회사 워크스페이스의 업무 기록은 회사가 이용을 끝내고 삭제를 요청할 때까지 보관합니다. 구성원은 설정의 내 프로필에서 직접 계정을 삭제할 수 있습니다. 삭제하면 로그인 계정과 이메일 주소, 프로필 사진, 전화번호, 설정, 알림 기기가 지워지고, 이름만 그 사람이 남긴 업무 기록과 함께 회사 워크스페이스에 남습니다. 관리자가 퇴사 처리한 구성원은 접근만 차단되며, 계정 삭제는 개인정보보호책임자에게 요청할 수 있습니다.',
					'법령이 보관을 요구하는 정보는 그 기간 동안 따로 보관합니다. 계약, 청약철회, 대금 결제와 재화 공급에 관한 기록은 5년, 소비자 불만과 분쟁 처리에 관한 기록은 3년입니다(전자상거래 등에서의 소비자보호에 관한 법률).',
					'보관 기간이 끝나거나 목적을 이룬 개인정보는 지체 없이 파기합니다. 전자 파일은 복구할 수 없는 방법으로 지우고, 종이로 출력한 기록은 분쇄하거나 소각합니다. 특정 정보의 보유 여부나 보관 기준은 개인정보보호책임자에게 문의할 수 있습니다.',
					'처리한 신고는 처리한 날부터 90일이 지나면 삭제합니다. 차단 기록은 차단을 풀 때까지 보관합니다.'
				]
			},
			{
				title: '국외 이전',
				paragraphs: [
					'여명거리는 서비스를 제공하기 위해 아래 해외 사업자에게 개인정보의 처리를 맡기거나 보관하게 합니다. 정보는 서비스를 이용할 때마다 암호화된 네트워크로 전송됩니다. 각 사업자는 맡은 업무를 처리하는 데 필요한 기간 동안 정보를 보관하며, 구체적인 기간과 연락처는 각 사의 개인정보처리방침에 있습니다.',
					'Cloudflare(미국): 웹·API 요청 처리와 인증 메일, 파일 보관 안내 메일 발송. 이메일 주소와 요청 정보, 안내 메일에 담기는 회사명과 삭제 예정일.',
					'Supabase(미국, 데이터는 호주 시드니에 저장): 계정 인증, 업무 데이터베이스와 파일 저장소. 계정 정보와 회사 워크스페이스의 업무 기록.',
					`${aiGateway}(미국): AI 요청 중계. 메시지, 첨부 파일, 업무에 필요한 회사 정보.`,
					`AI 처리 업체: AI 답변 생성. ${aiGateway}에서 받은 같은 정보. ${overseasInferenceProviders('ko')}.`,
					'Stripe(미국): 웹 결제. 회사·고객 식별자와 구독·결제 정보.',
					'Apple(미국): App Store 결제와 아이폰 알림. 회사 식별자, 거래 정보, 기기 알림 토큰과 알림 내용.',
					'Google(미국): Google Play 결제와 안드로이드 알림. 회사 식별자, 거래 정보, 기기 알림 토큰과 알림 내용.',
					'기기 알림을 위한 Apple과 Google로의 이전은 기기나 앱 설정에서 알림을 끄면 멈추며, 알림을 꺼도 다른 기능은 그대로 쓸 수 있습니다. Stripe, Apple, Google로의 결제 정보 이전은 결제할 때만 일어납니다. 나머지 이전은 서비스를 제공하는 데 꼭 필요하므로, 원하지 않으면 서비스 이용을 멈추고 계정을 삭제할 수 있습니다.'
				]
			}
		],
		contactHeading: '열람·정정·삭제 및 처리정지 요청',
		contact: '프로필 설정에서 내 정보를 수정하고, 연결한 앱을 해제하고, 계정을 삭제할 수 있습니다. 개인정보에 대한 열람, 정정, 삭제 또는 처리정지는 여명거리에 요청할 수 있습니다.',
		contactName: '개인정보보호책임자 김여명',
		effective: '시행일'
	},
	en: {
		title: privacyLabel.en,
		service: serviceOperator.en.service,
		effectiveDate: '2026-12-30',
		introduction: 'This policy covers the Intern Kim web service (intern.kim), its apps and the workspace tool connector (MCP) operated by Yeomyeonggeori. Intern Kim is a workplace service. Children under 14 may not use it.',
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
					'We use your email address and authentication information to verify your identity, protect your account and establish company membership. Your name, profile picture, job title and team, and your phone number if you enter one, let colleagues recognize and reach you. Your company name, membership and role determine which workspace and operations you can access.',
					'Tasks, calendar entries, attendance records, customer information and company metrics are stored in the company workspace. The originals of the agent’s conversations, run history, memory, working files and messenger attachments are on the company computer, and those of mail attachments are on the mail server. When you open or send a file, a copy is kept in file storage for up to seven days. For a company with a subscription, messenger attachments are also kept in file storage within the included capacity; “Retention and deletion” explains how long they stay after a subscription ends. Data room documents and profile images are kept in file storage as originals. A file can be opened only by the company, a designated circle or designated people, and a data room document the company publishes or shares by link can also be opened by its audience.',
					'To handle sign-in, connect apps and diagnose errors, the hosted service processes authentication, authorization and operational records, such as request times and results.',
					'When you report a message, an AI answer or a person you talk with, the company workspace stores who reported, who was reported, the reason and any explanation you wrote. When you report a message, it is read from the company\'s computer and a copy is stored with the report. The administrators of that company review reports. A report about an AI answer is also emailed to the service operator, with the company name, the time of the report, the reason, the explanation you wrote and the text of the answer, so the answers can be improved. A block is stored in the company workspace and passed to the messenger on the company\'s computer so that it can refuse the blocked messages. Only you can see the list of people you blocked on screen.'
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
					'Cloudflare handles web and API requests and sends authentication emails and notices about stored files. Supabase provides account authentication, the workspace database and file storage. The hosted production database is located in Sydney, Australia.',
					`The messages and attachments you send to Intern Kim, and the company information a task needs, are sent to external AI services to write the answer. A request passes through the ${aiGateway} gateway and is processed by one of the AI processors below, and by no other.`,
					`AI processors: ${inferenceProviderNames}.`,
					'Requests never go to processors that train models on what they receive.',
					`A request to review an artifact sends your review instructions and selected screenshots. A request to classify a document sends its title and the text used for classification. Web search and fetch tools send your query or the requested URL to ${aiGateway}. These tools may use external services even when an app has read access.`,
					'When you speak instead of typing, the speech recognition built into your browser or phone turns the sound into text. Some browsers and phones send the sound to the company that makes the recognition (Chrome, for example, sends it to Google, and an iPhone may send it to Apple), and that company’s policy governs what it does with it. When the built-in recognition cannot be used, the recording is sent to the company computer and transcribed there.',
					'Your chosen mailbox provider processes operations involving a connected mailbox. Outgoing email is delivered to the recipients you specify.',
					'If you pay for a subscription or credits on the web, Stripe processes company and customer identifiers and subscription or payment information. If you buy through the App Store in the iPhone app, Apple processes the payment. Intern Kim sends Apple a company identifier, and receives transaction details from Apple, such as the transaction identifier, the product and the subscription period, to confirm the purchase and apply it to the company’s subscription and credits. If you buy through Google Play in the Android app, Google processes the payment. Intern Kim sends Google a company identifier, and receives transaction details from Google, such as the order number, the product and the subscription period, to confirm the purchase and apply it to the company’s subscription and credits. If you turn on device notifications, your browser’s push service, Apple (APNs) or Google (FCM) processes a device token or subscription endpoint and the notification content.'
				]
			},
			{
				title: 'Retention and deletion',
				paragraphs: [
					'Signing out ends the session in that browser or app. When you connect an external app, Intern Kim stores your member identifier, the app’s client identifier and the permission you granted. This connection record is kept until you disconnect the app or your workspace membership record is deleted, which can be longer than 30 days. Disconnecting the app revokes its access. Workspace records remain available to the company after signing out or disconnecting an app.',
					'Offboarding an employee blocks their account access. Shared work records and documents remain in the workspace under the control of authorized company administrators. Operators of self-hosted installations set their policies for keeping or deleting databases, files, logs and backups.',
					'File copies are deleted seven days after they are made. Messenger attachments kept under a subscription stay until every message carrying them is deleted. Data room documents and profile images are kept until the company or the person deletes or replaces them. Once a message is deleted its attachment can no longer be opened through it, but the file may remain on the company computer. After access is removed, a file address already issued may still open for up to one hour, and the address of a profile image or of a picture in a notification for up to 24 hours.',
					'On Yeomyeonggeori’s hosted service, messenger attachments stay for 90 days after a subscription has fully ended, and subscribing again within that time cancels the deletion. After 90 days, we delete each attachment from file storage once we have confirmed that the company computer holds the same file. We email every administrator of the company when the subscription ends and again 30 days and 7 days before deletion, and nothing is deleted before all three notices have reached every administrator. A failed payment alone does not start this period.',
					'Yeomyeonggeori’s hosted service keeps personal information until the purpose it was collected for is met. Account information is kept until the account is deleted, and workspace records until the company stops using the service and asks for their deletion. Members can delete their own account in Settings › My profile. Deleting it erases the sign-in account, email address, profile picture, phone number, settings and notification devices, and only the name stays in the company workspace with the work records the person left. A member an administrator offboards only loses access, and can ask the privacy contact to have the account deleted.',
					'Information the law requires us to keep is stored separately for that period: records of contracts, withdrawals of orders, payments and supply for 5 years, and records of consumer complaints and disputes for 3 years, under the Korean Act on the Consumer Protection in Electronic Commerce.',
					'Personal information is destroyed without delay once its retention period ends or its purpose is met. Electronic files are deleted so they cannot be recovered, and printed records are shredded or incinerated. You can ask the privacy contact whether particular information is held and how long it is kept.',
					'A report is deleted 90 days after it is resolved. A block is kept until you remove it.'
				]
			},
			{
				title: 'Transfers outside Korea',
				paragraphs: [
					'To provide the service, Yeomyeonggeori has the overseas companies below process or store personal information. Information is sent over encrypted connections whenever the service is used. Each company keeps it for as long as its task requires; its exact retention period and contact details are in its own privacy policy.',
					'Cloudflare (United States): web and API requests, authentication emails and notices about stored files. Email addresses, request details, and the company name and deletion date a notice carries.',
					'Supabase (United States, data stored in Sydney, Australia): account authentication, the workspace database and file storage. Account information and workspace records.',
					`${aiGateway} (United States): relaying AI requests. Messages, attachments and the company information a task needs.`,
					`AI processors: generating answers. The same information, received from ${aiGateway}. ${overseasInferenceProviders('en')}.`,
					'Stripe (United States): web payments. Company and customer identifiers and subscription or payment information.',
					'Apple (United States): App Store payments and iPhone notifications. Company identifiers, transaction details, device notification tokens and notification content.',
					'Google (United States): Google Play payments and Android notifications. Company identifiers, transaction details, device notification tokens and notification content.',
					'Transfers to Apple and Google for device notifications stop when you turn notifications off in your device or app settings, and every other feature keeps working. Payment details go to Stripe, Apple and Google only when you pay. The other transfers are needed to provide the service, so if you do not want them, you can stop using the service and delete your account.'
				]
			}
		],
		contactHeading: 'Access, correction, deletion and restriction requests',
		contact: 'In profile settings you can update your details, revoke connected apps and delete your account. You may also contact Yeomyeonggeori to request access to, correction or deletion of, or restrictions on processing of your personal information.',
		contactName: 'Privacy officer: Dawn Kim',
		effective: 'Effective date'
	}
} as const;
