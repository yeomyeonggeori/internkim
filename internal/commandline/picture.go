package commandline

import "encoding/base64"

func StepWithItsPicture(call Call, answer Answer) Step {
	screenshot, isScreenshot := ScreenshotOf(answer.Output)
	if !isScreenshot {
		return Step{Call: call, Answer: answer}
	}
	picture, errorValue := base64.StdEncoding.DecodeString(screenshot.PNGBase64)
	if errorValue != nil {
		return Step{Call: call, Answer: answer}
	}
	answer.Output = screenshot.Remainder
	return Step{Call: call, Answer: answer, Picture: picture, PictureType: "image/png"}
}
