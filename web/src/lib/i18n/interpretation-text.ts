export const interpretationText = {
	ko: {
		agentName: '김인턴',
		activities: { listening: '기록 중', translating: '번역 중', speaking: '통역 중' },
		title: '통역',
		modeLabel: '방식',
		modes: { off: '끄기', consecutive: '순차통역', simultaneous: '동시통역' },
		modeDescriptions: {
			off: '자막과 기록만 남겨요.',
			consecutive: '한 언어로 말이 끝나면 김인턴이 다른 언어로 읽어 줘요.',
			simultaneous: '말하는 동안 바로 통역해요. 금액은 환산하지 않아요.'
		},
		languagesLabel: '언어',
		toneLabel: '말투',
		tones: { professional: '격식 있게', casual: '편하게' },
		swapLanguages: '두 언어 바꾸기',
		currencyLabel: '금액 환산',
		currencyDescription: '말한 금액을 상대 통화로 바꿔 읽어요. 고른 순간의 환율로 고정해요.',
		currencyFrom: '바꿀 통화',
		currencyTo: '바꿀 통화로',
		currencyLoading: '환율을 불러오는 중…',
		currencyFailed: '환율을 불러오지 못했어요',
		rateLine: '1 {base} = {rate} {quote} · {time} 기준',
		apply: '적용',
		cancel: '취소',
		faceTitle: '현장 통역',
		openSettings: '통역 설정',
		end: '끝내기',
		expand: '크게 보기',
		collapse: '작게 보기',
		hide: '숨기기',
		face: {
			speaker: '화자 {label}',
			guessed: '{name}(추정)',
			hint: '말하면 김인턴이 알아서 통역해요',
			hearing: '듣고 있어요',
			translating: '번역하는 중',
			speaking: '읽어 주는 중',
			skip: '건너뛰기',
			replay: '다시 듣기'
		}
	},
	en: {
		agentName: 'internkim',
		activities: { listening: 'Taking notes', translating: 'Translating', speaking: 'Interpreting' },
		title: 'Interpretation',
		modeLabel: 'Mode',
		modes: { off: 'Off', consecutive: 'Consecutive', simultaneous: 'Simultaneous' },
		modeDescriptions: {
			off: 'Captions and the transcript only.',
			consecutive: 'When someone finishes speaking, internkim reads it out in the other language.',
			simultaneous: 'Interprets while people speak. Amounts are not converted.'
		},
		languagesLabel: 'Languages',
		toneLabel: 'Tone',
		tones: { professional: 'Professional', casual: 'Casual' },
		swapLanguages: 'Swap languages',
		currencyLabel: 'Convert amounts',
		currencyDescription: 'Amounts are read out in the other currency, at the rate when you chose it.',
		currencyFrom: 'From',
		currencyTo: 'To',
		currencyLoading: 'Loading the rate…',
		currencyFailed: 'Could not load the rate',
		rateLine: '1 {base} = {rate} {quote} · as of {time}',
		apply: 'Apply',
		cancel: 'Cancel',
		faceTitle: 'In-person interpretation',
		openSettings: 'Interpretation settings',
		end: 'End',
		expand: 'Expand',
		collapse: 'Shrink',
		hide: 'Hide',
		face: {
			speaker: 'Speaker {label}',
			guessed: 'probably {name}',
			hint: 'Just speak. internkim interprets on its own.',
			hearing: 'Listening',
			translating: 'Translating',
			speaking: 'Speaking',
			skip: 'Skip',
			replay: 'Play again'
		}
	}
} as const;

export function faceTextOf(language: string) {
	return interpretationText[language === 'ko' ? 'ko' : 'en'].face;
}
