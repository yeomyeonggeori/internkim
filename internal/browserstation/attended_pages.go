package browserstation

import (
	"context"
	"errors"
	"log"

	"github.com/yeomyeonggeori/internkim/internal/browser"
)

type attendedPages interface {
	AttendNewPages(ctx context.Context) error
	FillTheNextChooser(ctx context.Context, paths []string) error
	DiscardOpenedChooser() bool
	Close()
}

type unattendedPages struct{}

func (unattendedPages) AttendNewPages(context.Context) error { return nil }
func (unattendedPages) FillTheNextChooser(context.Context, []string) error {
	return errors.New("the page's file chooser could not be reached")
}
func (unattendedPages) DiscardOpenedChooser() bool { return false }
func (unattendedPages) Close()                     {}

func (pool Pool) attendPages(ctx context.Context, running browser.DeviceBrowser) attendedPages {
	pages, errorValue := pool.attendedPagesOf(ctx, running)
	if errorValue != nil {
		logUnattended(errorValue)
		return unattendedPages{}
	}
	return pages
}

func (pool Pool) attendedPagesOf(ctx context.Context, running browser.DeviceBrowser) (attendedPages, error) {
	if pool.AttendPages == nil {
		return browser.AttendPages(ctx, running)
	}
	return pool.AttendPages(ctx, running)
}

func (station Station) attendNewPages(ctx context.Context) {
	if errorValue := station.Pages.AttendNewPages(ctx); errorValue != nil {
		logUnattended(errorValue)
	}
}

func logUnattended(errorValue error) {
	log.Printf("tool.browser.pages_unattended: %v; a click may not reach a page of a minimized window, and a file chooser may show on that computer's screen", errorValue)
}
