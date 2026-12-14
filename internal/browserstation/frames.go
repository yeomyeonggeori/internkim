package browserstation

import (
	"context"
	"encoding/json"
	"log"
	"strings"
)

const framesOfThePageScript = `(() => {
  const selectorOf = element => element.id
    ? '#' + CSS.escape(element.id)
    : element.parentElement
      ? selectorOf(element.parentElement) + ' > ' + element.localName + ':nth-child(' + ([...element.parentElement.children].indexOf(element) + 1) + ')'
      : element.localName;
  const isShown = frame => {
    const { width, height } = getComputedStyle(frame);
    return frame.checkVisibility() && !(parseFloat(width) <= 1) && !(parseFloat(height) <= 1);
  };
  const isLeftOut = frame => ['none', 'presentation'].includes(frame.getAttribute('role')) || frame.closest('[aria-hidden="true"]') !== null;
  const addressOf = frame => {
    const address = URL.parse(frame.src);
    return address ? address.origin + address.pathname : '';
  };
  return {
    isInsideAFrame: window !== window.top,
    leftOut: [...document.querySelectorAll('iframe')].filter(isShown).filter(isLeftOut).slice(0, 5)
      .map(frame => ({ selector: selectorOf(frame), address: addressOf(frame) }))
  };
})()`

type frameLeftOut struct {
	Selector string `json:"selector"`
	Address  string `json:"address"`
}

type framesOfThePage struct {
	IsInsideAFrame bool           `json:"isInsideAFrame"`
	LeftOut        []frameLeftOut `json:"leftOut"`
}

func (station Station) framesOfThePage(ctx context.Context) framesOfThePage {
	var frames framesOfThePage
	if errorValue := station.Runtime.Evaluate(ctx, framesOfThePageScript, &frames); errorValue != nil {
		log.Printf("tool.browser.frames_unread: %v; a frame the snapshot leaves out is not named", errorValue)
		return framesOfThePage{}
	}
	return frames
}

func (frames framesOfThePage) note() string {
	lines := []string{}
	if frames.IsInsideAFrame {
		lines = append(lines, `This is one frame of the page, not the whole page; ["frame", "main"] goes back to the whole page.`)
	}
	for _, frame := range frames.LeftOut {
		lines = append(lines, frame.note())
	}
	return strings.Join(lines, "\n")
}

func (frame frameLeftOut) note() string {
	enter, _ := json.Marshal([]string{"frame", frame.Selector})
	address := frame.Address
	if address == "" {
		address = "the page itself"
	}
	return "The page also shows a frame from " + address + " that this snapshot leaves out; " + string(enter) + ` and then ["snapshot"] reads it.`
}
