export const menuBarText = {
	ko: {
		moreRows: '앱에서 {count}개 더 보기',
		agentRuns: '최근 작업 기록',
		agentRunsFailed: '맡긴 일을 불러오지 못했어요.',
		justNow: '방금',
		minutesAgo: '{minutes}분 전',
		hoursAgo: '{hours}시간 전',
		myWork: '이번 주 내 업무',
		myWorkFailed: '업무를 불러오지 못했어요.',
		dueToday: '오늘까지',
		duePast: '지남',
		dueTomorrow: '내일까지',
		weekdays: ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'],
		tomorrow: '내일',
		events: '일정',
		eventsFailed: '일정을 불러오지 못했어요.',
		wholeDay: '종일'
	},
	en: {
		moreRows: '{count} more in the app',
		agentRuns: 'Recent Task Runs',
		agentRunsFailed: 'Could not load the work given to Kim.',
		justNow: 'just now',
		minutesAgo: '{minutes} min ago',
		hoursAgo: '{hours} h ago',
		myWork: 'My work this week',
		myWorkFailed: 'Could not load your work.',
		dueToday: 'Due today',
		duePast: 'Overdue',
		dueTomorrow: 'Due tomorrow',
		weekdays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
		tomorrow: 'Tomorrow',
		events: 'Upcoming',
		eventsFailed: 'Could not load your calendar.',
		wholeDay: 'All day'
	}
} as const;
