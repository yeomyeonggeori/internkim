export const kimMiniText = {
	ko: {
		title: '김미니 사전구매 · 김인턴',
		description: '김인턴이 설치된 채로 도착하는 작은 컴퓨터. 전원과 인터넷만 연결하면 회사의 AI 동료가 일을 시작합니다.',
		hero: {
			badge: '사전구매 진행 중',
			headline: '김인턴이 설치된 채로 도착하는 작은 컴퓨터',
			lead: '전원과 인터넷만 연결하면 회사의 AI 동료가 일을 시작합니다. 따로 빌릴 서버가 없습니다.',
			preorder: '사전구매하기',
			docs: '문서 읽기',
			facts: ['김인턴 설치 완료', '서버 임대 없음', '암호화된 복구본'],
			pictureAlt: '김미니 세 대'
		},
		setup: {
			title: '꺼내서 세 단계면 끝납니다',
			steps: [
				{ title: '전원 연결', body: '김미니가 켜지면 자기 Wi-Fi를 엽니다.' },
				{ title: '사무실 Wi-Fi 입력', body: '휴대폰으로 김미니 Wi-Fi에 접속하면 설정 페이지가 열립니다. 사무실 Wi-Fi를 알려 주세요.' },
				{ title: '회사에 등록', body: '관리자가 intern.kim에서 김미니가 보여 주는 8자리 코드를 입력하면 끝입니다.' }
			]
		},
		protection: {
			title: '회사 데이터는 회사 안에',
			items: [
				{ title: '저장하는 순간 상자 밖에도', body: '메시지와 기억은 저장될 때마다 암호화되어 상자 밖에 보관됩니다. 15분마다 전체 복구본도 만듭니다.' },
				{ title: '회사만 여는 키', body: '복구본은 회사 키로 봉인됩니다. 호스팅 서비스도 열 수 없습니다.' },
				{ title: '90초 뒤 자동으로 이어받기', body: '김미니가 여러 대면, 한 대가 멈췄을 때 대기하던 김미니가 회사를 이어받습니다.' },
				{ title: '늘릴수록 넉넉하게', body: '김미니 한 대를 더할 때마다 브라우저를 동시에 쓰는 사람이 네 명 늘어납니다.' },
				{ title: '누구도 root가 아닙니다', body: '상자에는 root 계정이 없어, 관리자도 다른 사람의 작업 공간을 열지 못합니다.' },
				{ title: '업데이트는 회사 설정에서', body: '상자에 접속할 필요 없이 intern.kim의 회사 설정에서 업데이트합니다.' }
			]
		},
		models: {
			title: '모델을 고르세요',
			priceTerms: 'USD · 한 번 결제',
			fourGigabytes: {
				name: 'Kim mini 4GB',
				badge: '',
				tagline: '김인턴을 처음 들이는 팀을 위한 기본 모델.',
				price: '$399',
				specs: [
					{ label: '메모리', value: '4GB' },
					{ label: '기반', value: 'Raspberry Pi' },
					{ label: '소프트웨어', value: '김인턴 설치 완료' },
					{ label: '연결', value: 'Wi-Fi, 8자리 코드로 등록' }
				],
				preorder: '4GB 사전구매'
			},
			sixteenGigabytes: {
				name: 'Kim mini 16GB',
				badge: '여유 있는 메모리',
				tagline: '여러 사람이 동시에 일을 맡기는 회사를 위한 모델.',
				price: '$699',
				specs: [
					{ label: '메모리', value: '16GB' },
					{ label: '기반', value: 'Raspberry Pi' },
					{ label: '소프트웨어', value: '김인턴 설치 완료' },
					{ label: '연결', value: 'Wi-Fi, 8자리 코드로 등록' }
				],
				preorder: '16GB 사전구매'
			},
			included: {
				title: '모든 김미니에 포함',
				items: [
					{ title: '김인턴 설치 완료', body: '받아서 전원과 Wi-Fi만 연결하면 됩니다.' },
					{ title: '암호화된 복구본', body: '회사 키로 봉인해 상자 밖에 보관합니다.' },
					{ title: '여러 대로 확장', body: '더 사서 옆에 추가하면 대기 상자가 됩니다.' },
					{ title: '회사 설정에서 업데이트', body: '상자에 접속하지 않아도 됩니다.' }
				]
			},
			note: '버튼을 누르면 Stripe 결제 페이지가 새 탭으로 열립니다. 세금은 결제 단계에서 계산됩니다. 김인턴 좌석 구독은 별도입니다.'
		}
	},
	en: {
		title: 'Pre-order Kim mini · Intern Kim',
		description: 'A small computer that arrives with Intern Kim installed. Connect power and the internet, and your company’s AI coworker gets to work.',
		hero: {
			badge: 'Pre-orders open',
			headline: 'A small computer that arrives with Intern Kim installed',
			lead: 'Connect power and the internet, and your company’s AI coworker gets to work. There is no server to rent.',
			preorder: 'Pre-order',
			docs: 'Read the docs',
			facts: ['Intern Kim installed', 'No server to rent', 'Encrypted backups'],
			pictureAlt: 'Three Kim minis'
		},
		setup: {
			title: 'Three steps out of the box',
			steps: [
				{ title: 'Plug it in', body: 'Once Kim mini turns on, it opens its own Wi-Fi network.' },
				{ title: 'Enter the office Wi-Fi', body: 'Join the Kim mini network from your phone and a setup page opens. Tell it the office Wi-Fi.' },
				{ title: 'Register it to your company', body: 'An administrator enters the 8-character code Kim mini shows on intern.kim, and you are done.' }
			]
		},
		protection: {
			title: 'Company data stays with the company',
			items: [
				{ title: 'Off the box as soon as it is saved', body: 'Messages and memory are encrypted and stored off the box each time they are saved. A full backup is made every 15 minutes too.' },
				{ title: 'A key only your company holds', body: 'Backups are sealed with the company key. The hosting service cannot open them either.' },
				{ title: 'Automatic takeover after 90 seconds', body: 'With several Kim minis, a standby one takes over the company when one stops.' },
				{ title: 'More room with every box', body: 'Each Kim mini you add lets four more people use the browser at the same time.' },
				{ title: 'Nobody is root', body: 'The box has no root account, so not even an administrator can open someone else’s workspace.' },
				{ title: 'Updates from company settings', body: 'Update from your company settings on intern.kim, without connecting to the box.' }
			]
		},
		models: {
			title: 'Choose a model',
			priceTerms: 'USD · one-time payment',
			fourGigabytes: {
				name: 'Kim mini 4GB',
				badge: '',
				tagline: 'The standard model for teams bringing in Intern Kim for the first time.',
				price: '$399',
				specs: [
					{ label: 'Memory', value: '4GB' },
					{ label: 'Based on', value: 'Raspberry Pi' },
					{ label: 'Software', value: 'Intern Kim installed' },
					{ label: 'Connection', value: 'Wi-Fi, registered with an 8-character code' }
				],
				preorder: 'Pre-order 4GB'
			},
			sixteenGigabytes: {
				name: 'Kim mini 16GB',
				badge: 'Room to spare',
				tagline: 'For companies where many people hand off work at once.',
				price: '$699',
				specs: [
					{ label: 'Memory', value: '16GB' },
					{ label: 'Based on', value: 'Raspberry Pi' },
					{ label: 'Software', value: 'Intern Kim installed' },
					{ label: 'Connection', value: 'Wi-Fi, registered with an 8-character code' }
				],
				preorder: 'Pre-order 16GB'
			},
			included: {
				title: 'Included with every Kim mini',
				items: [
					{ title: 'Intern Kim installed', body: 'Unpack it and connect power and Wi-Fi.' },
					{ title: 'Encrypted backups', body: 'Sealed with the company key and stored off the box.' },
					{ title: 'Grows with more boxes', body: 'Buy another and add it beside the first, and it becomes a standby.' },
					{ title: 'Updates from company settings', body: 'No need to connect to the box.' }
				]
			},
			note: 'The button opens the Stripe checkout page in a new tab. Tax is calculated at checkout. The Intern Kim seat subscription is billed separately.'
		}
	}
};
