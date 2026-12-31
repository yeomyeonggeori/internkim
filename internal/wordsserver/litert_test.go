package wordsserver

import "testing"

func TestAnAnswerThatRanIntoTheLimitSaysSo(t *testing.T) {
	for outputTokens, expected := range map[int]string{12: "stop", 89: "stop", 90: "length", 91: "length"} {
		if reason := finishReason(outputTokens, 90); reason != expected {
			t.Errorf("%d of 90 tokens finished with %q", outputTokens, reason)
		}
	}
}

func TestTheTextIsReadFromEveryPartOfTheAnswer(t *testing.T) {
	text, errorValue := readText([]byte(`{"role":"assistant","content":[{"type":"text","text":"안녕"},{"type":"text","text":"하세요"}],"finish_reason":"stop"}`))
	if errorValue != nil || text != "안녕하세요" {
		t.Fatalf("read %q: %v", text, errorValue)
	}
	if _, errorValue := readText([]byte("not JSON")); errorValue == nil {
		t.Fatal("an answer that is not JSON was read")
	}
}
