// Package reportfiles draws the files of the story of an event: the two PDFs, the workbook with its CSV tables and
// the archive of them. It only lays out what it is given; who may see what is decided before.
package reportfiles

import (
	"bytes"
	_ "embed"
	"image"
	_ "image/gif"  // partner logos
	_ "image/jpeg" // partner logos
	"image/png"
	"math"
	"slices"
	"strings"
	"time"

	"github.com/signintech/gopdf"
	_ "golang.org/x/image/webp" // event and partner logos

	"github.com/cybericebox/platform/backend/internal/model/usertext"
)

// The font of the platform, with Cyrillic (SIL Open Font License, fonts/LICENSE.txt).
var (
	//go:embed fonts/Geist-Regular.ttf
	fontRegular []byte
	//go:embed fonts/Geist-SemiBold.ttf
	fontSemiBold []byte
	//go:embed fonts/Geist-Bold.ttf
	fontBold []byte
)

const (
	regular  = "regular"
	semibold = "semibold"
	bold     = "bold"
)

// A page is laid out in the pixels of an A4 sheet at 96 dpi; a pixel is 0.75 pt.
const (
	pageW, pageH = 794.0, 1123.0
	pointPx      = 0.75
	marginX      = 48.0
	contentW     = pageW - 2*marginX
	// contentEnd is where the content of a page stops; the footer stands under it.
	contentEnd = 1066.0
	footerY    = 1096.0
)

type color struct{ r, g, b uint8 }

var (
	ink      = color{23, 20, 43}
	brand    = color{33, 26, 82}
	muted    = color{91, 89, 115}
	hairline = color{227, 228, 236}
	faint    = color{242, 242, 246}
	blue     = color{39, 124, 224}
	paleBlue = color{138, 184, 238}
	orange   = color{240, 110, 45}
	white    = color{255, 255, 255}
	pale     = color{215, 213, 232}
)

// Picture is a logo ready to be placed.
type Picture struct {
	Name string
	// PNG, JPEG, GIF or WebP bytes.
	Data []byte
}

// canvas draws pages. A document is drawn twice: the first pass counts the pages the footers name.
type canvas struct {
	pdf    *gopdf.GoPdf
	footer string
	page   int
	pages  int
	// y is where the next block of the page starts.
	y   float64
	err error
}

func newCanvas(title, footer string, pages int) (*canvas, error) {
	pdf := &gopdf.GoPdf{}
	pdf.Start(gopdf.Config{PageSize: gopdf.Rect{W: pageW * pointPx, H: pageH * pointPx}})
	for name, data := range map[string][]byte{regular: fontRegular, semibold: fontSemiBold, bold: fontBold} {
		if err := pdf.AddTTFFontData(name, data); err != nil {
			return nil, err
		}
	}
	pdf.SetInfo(gopdf.PdfInfo{Title: title, Creator: "Cyber ICE Box", CreationDate: time.Now()})
	return &canvas{pdf: pdf, footer: footer, pages: pages}, nil
}

// document renders a layout with the right page count in its footers.
func document(title, footer string, layout func(*canvas)) ([]byte, error) {
	pages := 0
	for pass := 0; ; pass++ {
		c, err := newCanvas(title, footer, pages)
		if err != nil {
			return nil, err
		}
		layout(c)
		c.closePage()
		if c.err != nil {
			return nil, c.err
		}
		if pass == 1 {
			return c.pdf.GetBytesPdfReturnErr()
		}
		pages = c.page
	}
}

func (c *canvas) keep(err error) {
	if c.err == nil && err != nil {
		c.err = err
	}
}

func (c *canvas) newPage() {
	c.closePage()
	c.pdf.AddPage()
	c.page++
	c.y = marginX
}

func (c *canvas) closePage() {
	if c.page == 0 {
		return
	}
	c.text(marginX, footerY, 10, regular, muted, c.footer)
	c.textRight(pageW-marginX, footerY, 10, regular, muted, usertext.ReportOf(itoa(c.page), itoa(c.pages)))
}

// room starts a new page when h does not fit under what is there; true when it did.
func (c *canvas) room(h float64) bool {
	if c.y+h <= contentEnd {
		return false
	}
	c.newPage()
	return true
}

func (c *canvas) setFont(size float64, weight string, col color) {
	c.keep(c.pdf.SetFont(weight, "", size*pointPx))
	c.pdf.SetTextColor(col.r, col.g, col.b)
}

func (c *canvas) width(size float64, weight, s string) float64 {
	s = clean(s)
	c.keep(c.pdf.SetFont(weight, "", size*pointPx))
	w, err := c.pdf.MeasureTextWidth(s)
	c.keep(err)
	return w / pointPx
}

// text writes one line; y is its top.
func (c *canvas) text(x, y, size float64, weight string, col color, s string) {
	if s = clean(s); s == "" {
		return
	}
	c.setFont(size, weight, col)
	c.pdf.SetXY(x*pointPx, y*pointPx)
	c.keep(c.pdf.Cell(nil, s))
}

func (c *canvas) textRight(right, y, size float64, weight string, col color, s string) {
	c.text(right-c.width(size, weight, s), y, size, weight, col, s)
}

func (c *canvas) textCenter(center, y, size float64, weight string, col color, s string) {
	c.text(center-c.width(size, weight, s)/2, y, size, weight, col, s)
}

// wrap breaks s into lines of the width. Nothing is cut: a word wider than a line is broken between letters.
func (c *canvas) wrap(s string, size float64, weight string, width float64) []string {
	var lines []string
	line := ""
	for _, word := range strings.Fields(clean(s)) {
		next := strings.TrimSpace(line + " " + word)
		if c.width(size, weight, next) <= width {
			line = next
			continue
		}
		if line != "" {
			lines = append(lines, line)
		}
		line = ""
		for _, r := range word {
			if line != "" && c.width(size, weight, line+string(r)) > width {
				lines = append(lines, line)
				line = ""
			}
			line += string(r)
		}
	}
	if line != "" {
		lines = append(lines, line)
	}
	return lines
}

// lines writes s wrapped to the width from y down and returns the height it took.
func (c *canvas) lines(x, y, size float64, weight string, col color, s string, width float64) float64 {
	wrapped := c.wrap(s, size, weight, width)
	for i, line := range wrapped {
		c.text(x, y+float64(i)*leading(size), size, weight, col, line)
	}
	return float64(len(wrapped)) * leading(size)
}

// leading is the distance between two lines of a size.
func leading(size float64) float64 { return math.Round(size * 1.3) }

// extra is what the lines after the first add to the height of a block.
func extra(lines []string, size float64) float64 {
	return float64(max(len(lines)-1, 0)) * leading(size)
}

func (c *canvas) rect(x, y, w, h float64, col color) {
	if w <= 0 || h <= 0 {
		return
	}
	c.pdf.SetFillColor(col.r, col.g, col.b)
	c.pdf.RectFromUpperLeftWithStyle(x*pointPx, y*pointPx, w*pointPx, h*pointPx, "F")
}

// round fills (and, with a border colour, strokes) a rectangle with round corners.
func (c *canvas) round(x, y, w, h, radius float64, fill color, border *color) {
	if w <= 0 || h <= 0 {
		return
	}
	radius = min(radius, w/2, h/2)
	style := "F"
	c.pdf.SetFillColor(fill.r, fill.g, fill.b)
	if border != nil {
		c.pdf.SetStrokeColor(border.r, border.g, border.b)
		c.pdf.SetLineWidth(pointPx)
		style = "DF"
	}
	if radius < 1 {
		c.pdf.RectFromUpperLeftWithStyle(x*pointPx, y*pointPx, w*pointPx, h*pointPx, style)
		return
	}
	c.keep(c.pdf.Rectangle(x*pointPx, y*pointPx, (x+w)*pointPx, (y+h)*pointPx, style, radius*pointPx, 6))
}

func (c *canvas) line(x1, y, x2 float64, col color) {
	c.pdf.SetStrokeColor(col.r, col.g, col.b)
	c.pdf.SetLineWidth(pointPx)
	c.pdf.Line(x1*pointPx, y*pointPx, x2*pointPx, y*pointPx)
}

// picture places a logo inside the box, keeping its shape; left says where it stands across the box. A picture that
// cannot be read is left out: a broken logo must not break the report.
func (c *canvas) picture(p []byte, x, y, w, h float64, left bool) bool {
	img := decode(p)
	if img == nil {
		return false
	}
	size := img.Bounds().Size()
	scale := min(w/float64(size.X), h/float64(size.Y))
	dw, dh := float64(size.X)*scale, float64(size.Y)*scale
	if !left {
		x += (w - dw) / 2
	}
	c.keep(c.pdf.ImageFrom(img, x*pointPx, (y+(h-dh)/2)*pointPx, &gopdf.Rect{W: dw * pointPx, H: dh * pointPx}))
	return true
}

// maxPicturePixels bounds what is decoded of a logo.
const maxPicturePixels = 16 << 20

// decode reads a logo into the 8 bits per channel a PDF takes.
func decode(p []byte) image.Image {
	config, _, err := image.DecodeConfig(bytes.NewReader(p))
	if err != nil || config.Width <= 0 || config.Height <= 0 || config.Width*config.Height > maxPicturePixels {
		return nil
	}
	src, _, err := image.Decode(bytes.NewReader(p))
	if err != nil {
		return nil
	}
	rgba := image.NewNRGBA(src.Bounds())
	for y := src.Bounds().Min.Y; y < src.Bounds().Max.Y; y++ {
		for x := src.Bounds().Min.X; x < src.Bounds().Max.X; x++ {
			rgba.Set(x, y, src.At(x, y))
		}
	}
	var buf bytes.Buffer
	if png.Encode(&buf, rgba) != nil {
		return nil
	}
	out, err := png.Decode(&buf)
	if err != nil {
		return nil
	}
	return out
}

// heading is the title of a block with an optional line under it.
func (c *canvas) heading(title, note string) {
	c.y += c.lines(marginX, c.y, 16, bold, brand, title, contentW) + 3
	if note != "" {
		c.y += c.lines(marginX, c.y, 12, regular, muted, note, contentW) + 6
	}
	c.y += 4
}

type column struct {
	title  string
	width  float64
	right  bool
	weight string
}

type table struct {
	columns []column
	rows    [][]string
	height  float64
	// strong are the cells set in bold wherever they stand.
	strong []string
}

// draw lays the table at the current place; a long one goes on to the next pages with its head repeated. A cell
// that does not fit its column takes more lines and its row grows.
func (c *canvas) draw(t table) {
	head := func() {
		x := marginX
		for _, col := range t.columns {
			if col.right {
				c.textRight(x+col.width, c.y+4, 12, semibold, muted, col.title)
			} else {
				c.text(x, c.y+4, 12, semibold, muted, col.title)
			}
			x += col.width
		}
		c.y += 26
		c.line(marginX, c.y, marginX+contentW, brand)
	}
	c.room(26 + t.height)
	head()
	step := leading(12)
	for _, row := range t.rows {
		cells := make([][]string, len(t.columns))
		weights := make([]string, len(t.columns))
		most := 1
		for i, col := range t.columns {
			weights[i] = col.weightOr(regular)
			if slices.Contains(t.strong, row[i]) {
				weights[i] = semibold
			}
			cells[i] = c.wrap(row[i], 12, weights[i], col.width-8)
			most = max(most, len(cells[i]))
		}
		height := t.height + float64(most-1)*step
		if c.room(height) {
			head()
		}
		x := marginX
		for i, col := range t.columns {
			for n, value := range cells[i] {
				y := c.y + (t.height-15)/2 + float64(n)*step
				if col.right {
					c.textRight(x+col.width, y, 12, weights[i], ink, value)
				} else {
					c.text(x, y, 12, weights[i], ink, value)
				}
			}
			x += col.width
		}
		c.y += height
		c.line(marginX, c.y, marginX+contentW, hairline)
	}
}

func (col column) weightOr(fallback string) string {
	if col.weight == "" {
		return fallback
	}
	return col.weight
}

type bar struct {
	label string
	share float64
	value string
}

// bars draws labelled horizontal bars in the column at x.
func (c *canvas) bars(x, width float64, rows []bar) {
	const labelW, valueW, step = 160.0, 56.0, 24.0
	label := min(labelW, width*0.36)
	for _, row := range rows {
		names := c.wrap(row.label, 12, regular, label-8)
		for i, name := range names {
			c.text(x, c.y+2+float64(i)*leading(12), 12, regular, ink, name)
		}
		c.round(x+label, c.y+3, max(0, min(1, row.share))*(width-label-valueW), 13, 3, blue, nil)
		c.textRight(x+width, c.y+2, 12, semibold, ink, row.value)
		c.y += step + extra(names, 12)
	}
}
