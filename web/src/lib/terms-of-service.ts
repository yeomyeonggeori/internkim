import { privacyLabel } from './i18n/privacy-label';
import { termsLabel } from './i18n/terms-label';
import { serviceOperator } from './privacy-policy';

const korean = serviceOperator.ko;
const english = serviceOperator.en;

export const termsOfService = {
	ko: {
		title: termsLabel.ko,
		service: korean.service,
		effectiveDate: '2026-12-24',
		introduction: `이 약관은 ${korean.operator}가 운영하는 ${korean.service}(intern.kim) 웹 서비스와 앱, ${korean.service} 업무 도구(MCP) 연결을 이용하는 회사와 구성원에게 적용됩니다. 서비스를 이용하면 이 약관에 동의한 것으로 봅니다.`,
		sections: [
			{
				title: '서비스와 운영자',
				paragraphs: [
					`${korean.service}은 회사가 업무, 일정, 근태, 고객 정보와 문서를 관리하고 회사 컴퓨터에서 작동하는 AI 에이전트에게 일을 맡길 수 있게 하는 업무용 서비스입니다. 이 약관에서 말하는 공식 서비스는 ${korean.operator}가 운영합니다.`,
					`${korean.service}은 오픈소스입니다. 회사가 직접 설치해 운영하는 서비스에는 그 운영사가 정한 조건이 적용됩니다.`
				]
			},
			{
				title: '계정과 회사 관리자',
				paragraphs: [
					'회사 워크스페이스를 만든 사람과 그가 지정한 관리자는 회사를 대표해 서비스를 관리합니다. 관리자는 초대한 구성원이 이 약관을 지키도록 할 책임이 있으며, 구성원의 역할과 권한, 퇴사 처리를 관리합니다.',
					'이용자는 정확한 정보로 계정을 만들고 로그인 수단을 안전하게 관리해야 합니다. 계정이 무단으로 사용된 사실을 알게 되면 바로 회사 관리자나 운영자에게 알려 주세요.'
				]
			},
			{
				title: '허용되지 않는 이용',
				paragraphs: [
					'법령을 위반하거나 다른 사람의 권리를 침해하는 일, 권한 없이 다른 회사나 다른 사람의 정보에 접근하는 일, 서비스의 보안 장치를 우회하거나 정상적인 운영을 방해하는 일, 스팸이나 악성 코드를 보내는 일에 서비스를 이용할 수 없습니다.',
					'다른 사람을 괴롭히거나 위협하는 내용, 음란한 내용, 혐오를 부추기는 내용을 올리거나 보낼 수 없습니다. 구성원은 이런 메시지와 AI 답변, 대화 상대를 앱 안에서 신고할 수 있고, 1:1 대화 상대를 차단할 수 있습니다. 신고는 회사 관리자가 확인하며, 관리자는 신고된 메시지를 지울 수 있습니다.'
				]
			},
			{
				title: '회사의 데이터',
				paragraphs: [
					'회사가 서비스에 입력하거나 올린 업무 기록, 문서와 파일은 그 회사의 것입니다. 운영자는 서비스를 제공하는 데 필요한 범위에서만 이 데이터를 처리합니다.',
					`어떤 정보를 어떻게 처리하고 어디에 보관하는지는 ${privacyLabel.ko}에서 설명합니다.`
				]
			},
			{
				title: 'AI 답변',
				paragraphs: [
					'AI 에이전트의 답변과 작업 결과는 틀리거나 빠진 내용이 있을 수 있습니다. 중요한 결정을 내리거나 외부에 보내기 전에 이용자가 직접 확인해 주세요.',
					`답변을 만들기 위해 ${korean.service}은 외부 AI 서비스를 이용합니다. 요청은 중계 서비스를 거쳐 AI 모델 제공사에 전달됩니다. 운영자는 품질과 비용, 안정성을 위해 이용하는 중계 서비스와 모델 제공사를 바꾸거나 추가할 수 있습니다. 지금 이용하는 서비스와 전달되는 정보는 ${privacyLabel.ko}에서 설명합니다.`
				]
			},
			{
				title: '유료 요금제와 크레딧',
				paragraphs: [
					'일부 기능은 유료 구독이나 크레딧이 필요합니다. 구독과 크레딧은 회사 단위로 적용되어, 회사 구성원이 함께 씁니다. 웹에서 하는 결제는 Stripe가 처리하며, 가격과 결제 주기는 결제 화면에 표시됩니다.',
					'구독은 해지하기 전까지 매달 자동으로 갱신되고, 그 시점의 구독 금액이 결제됩니다. 웹 구독은 설정의 결제 화면에서, App Store 구독은 Apple 계정의 구독 관리에서, Google Play 구독은 Google Play의 정기 결제에서 해지할 수 있습니다.',
					'구독에 포함된 크레딧은 그 결제 기간 동안 쓸 수 있고, 기간이 끝나면 남은 양은 사라집니다. 따로 구매한 크레딧은 만료되지 않습니다.',
					'App Store에서 구매한 경우 결제, 갱신, 해지와 환불은 Apple의 약관과 절차를 따릅니다. Google Play에서 구매한 경우에는 Google의 약관과 절차를 따릅니다.'
				]
			},
			{
				title: '서비스와 약관의 변경',
				paragraphs: [
					'운영자는 서비스를 개선하기 위해 기능을 추가하거나 바꾸거나 중단할 수 있습니다. 이용에 큰 영향을 주는 변경은 미리 알립니다.',
					'이 약관을 바꿀 때는 시행일과 바뀐 내용을 시행 7일 전까지 서비스에 공지합니다. 이용자에게 불리한 변경은 30일 전까지 알립니다. 바뀐 약관에 동의하지 않으면 시행일 전에 이용을 중단하고 계정을 삭제할 수 있습니다.'
				]
			},
			{
				title: '이용 정지와 해지',
				paragraphs: [
					'이 약관을 위반하거나 서비스나 다른 이용자에게 피해를 주는 경우 운영자는 이용을 제한하거나 정지할 수 있습니다. 긴급한 경우가 아니면 미리 사유를 알립니다.',
					'회사는 언제든 이용을 끝낼 수 있습니다. 회사 관리자가 구성원 계정을 삭제하거나 퇴사 처리하면 그 계정의 접근이 차단됩니다. 구성원은 설정의 내 프로필에서 직접 계정을 삭제할 수 있습니다. 삭제하면 다시 로그인할 수 없고 이메일, 사진, 전화번호 같은 개인 정보가 지워지며, 이름과 업무 기록처럼 회사가 쓰던 기록은 회사에 남습니다. 같은 이메일로 다시 초대받으면 새 계정으로 시작합니다.'
				]
			},
			{
				title: '책임의 제한',
				paragraphs: [
					'운영자는 천재지변, 이용자의 귀책 사유, 운영자가 통제할 수 없는 외부 서비스의 장애로 생긴 손해에 대해 책임을 지지 않습니다. 운영자의 고의 또는 중대한 과실로 생긴 손해에는 이 제한이 적용되지 않으며, 그 밖의 책임도 대한민국 법령이 허용하는 범위에서만 제한됩니다.'
				]
			},
			{
				title: '준거법과 관할',
				paragraphs: [
					`이 약관은 대한민국 법률에 따라 해석합니다. 서비스 이용과 관련한 분쟁은 민사소송법에 따른 관할 법원에서 해결합니다.`
				]
			}
		],
		contactHeading: '문의',
		contact: '이 약관이나 서비스 이용에 관한 문의는 아래 연락처로 보내 주세요.',
		contactName: korean.operator,
		effective: '시행일'
	},
	en: {
		title: termsLabel.en,
		service: english.service,
		effectiveDate: '2026-12-24',
		introduction: `These terms apply to companies and members who use the ${english.service} web service (intern.kim), its apps and the ${english.service} workspace tool connector (MCP), operated by ${english.operator}. By using the service you agree to these terms.`,
		sections: [
			{
				title: 'The service and its operator',
				paragraphs: [
					`${english.service} is a workplace service that lets a company manage tasks, calendars, attendance, customer information and documents, and hand work to an AI agent running on a company computer. ${english.operator} operates the hosted service these terms describe.`,
					`${english.service} is open source. An installation a company runs itself is governed by the conditions its operator sets.`
				]
			},
			{
				title: 'Accounts and company administrators',
				paragraphs: [
					'The person who creates a company workspace and the administrators they appoint manage the service on the company’s behalf. Administrators are responsible for making sure the members they invite follow these terms, and they manage those members’ roles, permissions and offboarding.',
					'Create your account with accurate information and keep your sign-in methods secure. If you learn that your account was used without permission, tell your company administrator or the operator right away.'
				]
			},
			{
				title: 'Acceptable use',
				paragraphs: [
					'You may not use the service to break the law or infringe the rights of others, to access another company’s or person’s information without permission, to bypass security measures or disrupt normal operation, or to send spam or malicious code.',
					'You may not post or send content that harasses or threatens others, sexually explicit content, or content that promotes hatred. Members can report such messages, AI answers and the people they talk with inside the app, and can block a person in a one-to-one conversation. Company administrators review reports and can delete a reported message.'
				]
			},
			{
				title: 'Your company’s data',
				paragraphs: [
					'The work records, documents and files a company enters or uploads belong to that company. The operator processes this data only as far as needed to provide the service.',
					`The ${privacyLabel.en.toLowerCase()} explains what information is processed, how, and where it is kept.`
				]
			},
			{
				title: 'AI answers',
				paragraphs: [
					'Answers and work produced by the AI agent can be wrong or incomplete. Check them yourself before making an important decision or sending them outside the company.',
					`To write its answers, ${english.service} uses external AI services. A request passes through a gateway to an AI model provider. The operator may change or add gateways and model providers for quality, cost and reliability. The ${privacyLabel.en.toLowerCase()} lists the services in use and the information sent to them.`
				]
			},
			{
				title: 'Paid plans and credits',
				paragraphs: [
					'Some features require a paid subscription or credits. Subscriptions and credits apply to the whole company and are shared by its members. Stripe processes payments made on the web, and the checkout screen shows the price and billing period.',
					'A subscription renews automatically every month at the subscription price then in effect until it is cancelled. Cancel a web subscription in the billing screen of settings, an App Store subscription in your Apple account’s subscription settings, and a Google Play subscription on the Subscriptions page of Google Play.',
					'Credits included in a subscription can be used during that billing period, and what is left ends with the period. Credits bought separately do not expire.',
					'Purchases made through the App Store follow Apple’s terms and procedures for payment, renewal, cancellation and refunds. Purchases made through Google Play follow Google’s.'
				]
			},
			{
				title: 'Changes to the service and these terms',
				paragraphs: [
					'The operator may add, change or discontinue features to improve the service. Changes that significantly affect how you use it are announced in advance.',
					'When these terms change, the effective date and the changes are posted in the service at least 7 days before they take effect, or 30 days before for changes that are unfavorable to you. If you do not agree to the new terms, you can stop using the service and delete your account before they take effect.'
				]
			},
			{
				title: 'Suspension and termination',
				paragraphs: [
					'If you breach these terms or harm the service or other users, the operator may restrict or suspend your use. Except in urgent cases, the reason is given in advance.',
					'A company may stop using the service at any time. When a company administrator deletes or offboards a member’s account, that account loses access. A member can delete their own account in Settings › My profile. Once deleted, they cannot sign in again and personal details such as their email address, picture and phone number are erased, while the records the company used, such as their name and work history, stay with the company. If they are invited again with the same email address, they start with a new account.'
				]
			},
			{
				title: 'Limitation of liability',
				paragraphs: [
					'The operator is not liable for losses caused by natural disasters, by the user, or by outages of external services beyond the operator’s control. This limit does not apply to losses caused by the operator’s intent or gross negligence, and any other limitation applies only as far as the laws of the Republic of Korea allow.'
				]
			},
			{
				title: 'Governing law and jurisdiction',
				paragraphs: [
					`These terms are governed by the laws of the Republic of Korea. Disputes about the service are settled by the court with jurisdiction under the Korean Civil Procedure Act.`
				]
			}
		],
		contactHeading: 'Contact',
		contact: 'Send questions about these terms or your use of the service to the contact details below.',
		contactName: english.operator,
		effective: 'Effective date'
	}
} as const;
