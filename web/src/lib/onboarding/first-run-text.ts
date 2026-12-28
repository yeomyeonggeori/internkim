export type TitleLine = {
	readonly before: string;
	readonly emphasis?: string;
	readonly after: string;
};

export type OnboardingPermissionKey = 'accessibility' | 'screen' | 'microphone' | 'camera';

export const firstRunMessages = {
	ko: {
		common: {
			assistantName: '김인턴',
			back: '이전',
			continue: '계속하기',
			next: '다음',
			skip: '건너뛰기',
			start: '시작하기',
			signIn: '로그인',
			enableNotify: '알림 켜기',
			later: '나중에',
			laterDo: '나중에 하기',
			allow: '허용',
			openSettings: '설정 열기',
			granted: '허용됨',
			now: '지금',
			working: '진행 중…'
		},
		titles: {
			hello: [
				{ before: '대답만 하는 AI 말고,', after: '' },
				{ before: '', emphasis: '일하는 동료', after: '' }
			] as readonly TitleLine[],
			request: [
				{ before: '', emphasis: '메시지 하나', after: '로' },
				{ before: '요청부터 결과까지', after: '' }
			] as readonly TitleLine[],
			menu: [
				{ before: '메신저, 일정, 문서,', after: '' },
				{ before: '근태를 ', emphasis: '한곳에서', after: '' }
			] as readonly TitleLine[],
			memory: [
				{ before: '함께한 업무는', after: '' },
				{ before: '', emphasis: '기억합니다', after: '' }
			] as readonly TitleLine[],
			anywhere: [
				{ before: '사무실 밖에서도,', after: '' },
				{ before: '', emphasis: '어디서든', after: '' }
			] as readonly TitleLine[],
			notify: [
				{ before: '', emphasis: '소식', after: '을' },
				{ before: '놓치지 마세요', after: '' }
			] as readonly TitleLine[],
			permissionMac: [
				{ before: '이 Mac에서 일하려면', after: '' },
				{ before: '', emphasis: '몇 가지 허용', after: '이' },
				{ before: '필요합니다', after: '' }
			] as readonly TitleLine[],
			permissionPhone: [
				{ before: '', emphasis: '마이크와 카메라', after: '를' },
				{ before: '켜 주세요', after: '' }
			] as readonly TitleLine[]
		},
		speech: {
			helloFirst: '안녕하세요. 김인턴입니다.',
			helloSecond: '오늘부터 함께 일하겠습니다.',
			requestAsk: '필요한 업무를 말씀해 주세요.',
			requestWorking: '네, 바로 진행하겠습니다.',
			requestDone: '보고서 작성을 마쳤습니다.',
			menuCalendar: '일정은 제가 챙기겠습니다.',
			menuDataroom: '자료도 바로 찾아 드리겠습니다.',
			memoryRecall: '3주 전 견적 조건이군요.',
			memoryDone: '다시 설명하지 않으셔도 됩니다.',
			anywhereCall: '회의실에서도 불러 주세요.',
			anywhereReport: '외근 중에도 보고드리겠습니다.',
			notifyIntro: '업무가 끝나면 보고드리겠습니다.',
			notifyBell: '이렇게 알려 드리겠습니다.',
			notifyGranted: '알림을 켰습니다.',
			notifyLater: '나중에 설정에서 켜실 수 있습니다.',
			permissionMacIntro: '허용하신 일만 하겠습니다.',
			permissionMicIntro: '말로 지시하셔도 됩니다.',
			permissionCameraIntro: '사진으로 보내셔도 됩니다.',
			grantedAccessibility: '이제 앱을 열 수 있습니다.',
			grantedScreen: '이제 화면이 보입니다.',
			grantedMicrophone: '잘 들립니다.',
			grantedCamera: '잘 보입니다.'
		},
		cards: {
			request: {
				placeholder: '김인턴에게 요청하기',
				userMessage: '11월 매출 보고서 작성해 줘',
				steps: ['매출 자료 찾기', '지난달과 비교', '보고서 작성'],
				replyBefore: '11월 매출 보고서',
				replyAfter: '를 만들었습니다.',
				fileName: '11월 매출 보고서.docx',
				fileMeta: 'DOCX · 248 KB'
			},
			menu: {
				messenger: '메신저',
				task: '업무',
				calendar: '일정',
				mail: '메일',
				attendance: '근태',
				people: '조직',
				crm: 'CRM',
				dataroom: '데이터룸'
			},
			memory: {
				earlierDay: '12월 1일 화요일',
				earlierRequest: '예시상사 견적 조건 정리해 줘',
				request: '지난번 견적 조건 찾아 줘',
				reply: '3주 전에 정리한 조건입니다.',
				bullets: [
					{ label: '금액', value: '1,200만 원' },
					{ label: '납기', value: '계약 후 4주' },
					{ label: '결제', value: '선금 30%, 잔금 70%' }
				]
			},
			anywhere: {
				laptopTitle: '노트북',
				phoneTitle: '휴대폰',
				request: '견적서 보내 줘',
				stepChecked: '자료 확인',
				stepDrafting: '메일 작성 중',
				stepSent: '메일 발송',
				doneReply: '예시상사에 메일로 보냈습니다.',
				fileName: '견적서.pdf',
				fileSize: '184 KB'
			},
			notify: {
				items: [
					{
						sender: '김인턴',
						body: '11월 매출 보고서를 만들었습니다.',
						when: '지금',
						isAgent: true
					},
					{
						sender: '박예시',
						body: '내일 회의 자료 확인 부탁드립니다.',
						when: '2분 전',
						isAgent: false
					},
					{
						sender: '최견본 · 제품팀',
						body: '배포 일정을 공유합니다.',
						when: '10분 전',
						isAgent: false
					}
				]
			},
			permission: {
				accessibility: {
					title: '손쉬운 사용',
					description: '앱을 열고 클릭하고 입력할 때 씁니다.',
					action: '설정 열기'
				},
				screen: {
					title: '화면 기록',
					description: '화면을 보고 무엇을 누를지 판단할 때 씁니다.',
					action: '설정 열기'
				},
				microphone: {
					title: '마이크',
					description: '말로 메시지를 남길 때 씁니다.',
					action: '허용'
				},
				camera: {
					title: '카메라',
					description: '사진을 찍어 보낼 때 씁니다.',
					action: '허용'
				}
			}
		}
	},
	en: {
		common: {
			assistantName: 'Intern Kim',
			back: 'Back',
			continue: 'Continue',
			next: 'Next',
			skip: 'Skip',
			start: 'Get started',
			signIn: 'Sign in',
			enableNotify: 'Turn on notifications',
			later: 'Later',
			laterDo: 'Maybe later',
			allow: 'Allow',
			openSettings: 'Open Settings',
			granted: 'Allowed',
			now: 'Now',
			working: 'Working…'
		},
		titles: {
			hello: [
				{ before: 'Not just answers,', after: '' },
				{ before: '', emphasis: 'a real coworker', after: '' }
			] as readonly TitleLine[],
			request: [
				{ before: '', emphasis: 'One message', after: ',' },
				{ before: 'start to finish', after: '' }
			] as readonly TitleLine[],
			menu: [
				{ before: 'All your work apps', after: '' },
				{ before: '', emphasis: 'in one place', after: '' }
			] as readonly TitleLine[],
			memory: [
				{ before: 'Our past work', after: '' },
				{ before: 'is ', emphasis: 'remembered', after: '' }
			] as readonly TitleLine[],
			anywhere: [
				{ before: 'Out of the office,', after: '' },
				{ before: 'or ', emphasis: 'anywhere', after: '' }
			] as readonly TitleLine[],
			notify: [
				{ before: 'Don’t miss', after: '' },
				{ before: '', emphasis: 'any news', after: '' }
			] as readonly TitleLine[],
			permissionMac: [
				{ before: 'A few', after: '' },
				{ before: '', emphasis: 'permissions', after: '' },
				{ before: 'for this Mac', after: '' }
			] as readonly TitleLine[],
			permissionPhone: [
				{ before: 'Turn on your', after: '' },
				{ before: '', emphasis: 'mic and camera', after: '' }
			] as readonly TitleLine[]
		},
		speech: {
			helloFirst: 'Hello. I’m Intern Kim.',
			helloSecond: 'I start work with you today.',
			requestAsk: 'Tell me what you need done.',
			requestWorking: 'Certainly. On it.',
			requestDone: 'The report is done.',
			menuCalendar: 'I’ll keep track of your schedule.',
			menuDataroom: 'I’ll find your files, too.',
			memoryRecall: 'Ah, the quote from 3 weeks ago.',
			memoryDone: 'No need to explain it again.',
			anywhereCall: 'Call me from the meeting room.',
			anywhereReport: 'I’ll report to you on the road.',
			notifyIntro: 'I’ll report when work is done.',
			notifyBell: 'You’ll hear from me like this.',
			notifyGranted: 'Notifications are on.',
			notifyLater: 'You can turn them on later in Settings.',
			permissionMacIntro: 'I’ll only do what you allow.',
			permissionMicIntro: 'You can just tell me.',
			permissionCameraIntro: 'You can send photos, too.',
			grantedAccessibility: 'Now I can open apps.',
			grantedScreen: 'Now I can see the screen.',
			grantedMicrophone: 'I can hear you well.',
			grantedCamera: 'I can see clearly.'
		},
		cards: {
			request: {
				placeholder: 'Ask Intern Kim',
				userMessage: 'Draft the November sales report',
				steps: ['Find sales data', 'Compare with last month', 'Write report'],
				replyBefore: 'November sales report',
				replyAfter: ' is ready.',
				fileName: 'November sales.docx',
				fileMeta: 'DOCX · 248 KB'
			},
			menu: {
				messenger: 'Messenger',
				task: 'Task',
				calendar: 'Calendar',
				mail: 'Mail',
				attendance: 'Attendance',
				people: 'Organization',
				crm: 'CRM',
				dataroom: 'Dataroom'
			},
			memory: {
				earlierDay: 'Tuesday, Dec 1',
				earlierRequest: 'Save the quote terms for Example Co.',
				request: 'Find the last quote terms',
				reply: 'Here are the terms from 3 weeks ago.',
				bullets: [
					{ label: 'Amount', value: '12M KRW' },
					{ label: 'Delivery', value: '4 weeks after signing' },
					{ label: 'Payment', value: '30% deposit, 70% balance' }
				]
			},
			anywhere: {
				laptopTitle: 'Laptop',
				phoneTitle: 'Phone',
				request: 'Send the quote',
				stepChecked: 'Checked file',
				stepDrafting: 'Drafting email',
				stepSent: 'Sent email',
				doneReply: 'Emailed to Example Co.',
				fileName: 'Quote.pdf',
				fileSize: '184 KB'
			},
			notify: {
				items: [
					{
						sender: 'Intern Kim',
						body: 'Your November sales report is ready.',
						when: 'Now',
						isAgent: true
					},
					{
						sender: 'Morgan Example',
						body: 'Please review tomorrow’s meeting deck.',
						when: '2m ago',
						isAgent: false
					},
					{
						sender: 'Taylor Sample · Product',
						body: 'Sharing the release schedule.',
						when: '10m ago',
						isAgent: false
					}
				]
			},
			permission: {
				accessibility: {
					title: 'Accessibility',
					description: 'Used to open apps, click, and type.',
					action: 'Open Settings'
				},
				screen: {
					title: 'Screen Recording',
					description: 'Used to see the screen and decide what to click.',
					action: 'Open Settings'
				},
				microphone: {
					title: 'Microphone',
					description: 'Used when you leave voice requests.',
					action: 'Allow'
				},
				camera: {
					title: 'Camera',
					description: 'Used when you take photos to send.',
					action: 'Allow'
				}
			}
		}
	}
} as const;
