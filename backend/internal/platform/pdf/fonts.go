package pdf

import (
	"embed"
	"encoding/base64"
	"sync"
)

// The Noto Sans Bengali font (SIL Open Font License, see fonts/OFL.txt) is
// embedded so every PDF template can render Bangla in the minimal
// headless-shell image, which ships without Bangla fonts.
//
//go:embed fonts/NotoSansBengali.ttf
var fontFS embed.FS

var (
	fontOnce sync.Once
	fontURL  string
)

// BanglaFontDataURL returns the font as a data: URL for a CSS @font-face
// rule. It is built once (sync.Once) and reused.
func BanglaFontDataURL() string {
	fontOnce.Do(func() {
		b, err := fontFS.ReadFile("fonts/NotoSansBengali.ttf")
		if err != nil {
			panic(err) // the file is embedded at build time; this can't fail at run time
		}
		fontURL = "data:font/ttf;base64," + base64.StdEncoding.EncodeToString(b)
	})
	return fontURL
}
