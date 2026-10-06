// Package pdf renders HTML to PDF with headless Chrome (chromedp).
//
// Chrome is used instead of a pure-Go PDF library because those libraries
// can't shape Bangla conjuncts (যুক্তাক্ষর) correctly; Chrome's text engine
// (HarfBuzz) can. Templates embed their fonts as data: URLs, so the minimal
// chromedp/headless-shell image needs no fonts installed.
package pdf

import (
	"context"
	"fmt"
	"time"

	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/page"
	"github.com/chromedp/chromedp"
	"github.com/chromedp/chromedp/remote"
)

// Chrome renders through a running headless Chrome, e.g. the
// chromedp/headless-shell container from docker-compose.
type Chrome struct {
	url     string
	timeout time.Duration
}

// NewChrome connects to Chrome's DevTools endpoint, e.g. "ws://localhost:9222".
func NewChrome(url string) *Chrome {
	return &Chrome{url: url, timeout: 30 * time.Second}
}

// RenderPDF loads html into a fresh tab and prints it as an A4 PDF.
func (c *Chrome) RenderPDF(ctx context.Context, html string) ([]byte, error) {
	ctx, cancelTimeout := context.WithTimeout(ctx, c.timeout)
	defer cancelTimeout()

	// The remote allocator attaches to the running browser; each NewContext
	// opens its own tab, and cancelling that context closes the tab.
	allocCtx, cancelAlloc := remote.NewAllocator(ctx, c.url)
	defer cancelAlloc()
	tabCtx, cancelTab := chromedp.NewContext(allocCtx)
	defer cancelTab()

	err := chromedp.Do(tabCtx,
		chromedp.Navigate("about:blank"),
		chromedp.Func(func(ctx context.Context, _ *chromedp.Target) error {
			tree, err := chromedp.Call(ctx, page.GetFrameTree, cdp.Empty{})
			if err != nil {
				return err
			}
			_, err = chromedp.Call(ctx, page.SetDocumentContent, page.SetDocumentContentParams{
				FrameID: tree.FrameTree.Frame.ID, HTML: html,
			})
			return err
		}),
	)
	if err != nil {
		return nil, fmt.Errorf("load html: %w", err)
	}
	// Wait until embedded fonts are decoded so Bangla text isn't printed with
	// a fallback font.
	if _, err := chromedp.Run(tabCtx, chromedp.Evaluate[bool](`document.fonts.ready.then(() => true)`, chromedp.EvalAwaitPromise)); err != nil {
		return nil, fmt.Errorf("wait for fonts: %w", err)
	}
	out, err := chromedp.Run(tabCtx, chromedp.PrintToPDF(
		chromedp.PDFPaper(chromedp.PaperA4),
		chromedp.PDFPrintBackground(),
		chromedp.PDFPreferCSSPageSize(),
	))
	if err != nil {
		return nil, fmt.Errorf("print pdf: %w", err)
	}
	return out, nil
}
