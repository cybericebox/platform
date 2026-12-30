package reportfiles

import (
	stdzip "archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/csv"
	"encoding/hex"
	"io"
	"strings"

	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
	"github.com/xuri/excelize/v2"
	"github.com/yeka/zip"

	"github.com/cybericebox/platform/backend/pkg/tools"
)

// Sheet is one table of the archive: a sheet of the workbook and a CSV file.
type Sheet struct {
	// Name is the sheet's name in the workbook (at most 31 characters).
	Name string
	// File is the CSV file's name without the extension, ASCII.
	File   string
	Header []string
	Rows   [][]string
}

// MaxPasswordBytes is what the PDF encryption takes of a password.
const MaxPasswordBytes = 127

// ValidPassword says whether a file can be made with it: none at all (empty), or one that is not only spaces and
// fits the encryption.
func ValidPassword(password string) bool {
	return password == "" || (strings.TrimSpace(password) != "" && len(password) <= MaxPasswordBytes)
}

// cells neutralizes spreadsheet formulas in every cell.
func cells(row []string) []string {
	out := make([]string, len(row))
	for i, value := range row {
		out[i] = tools.CSVText(value)
	}
	return out
}

func csvTable(sheet Sheet) ([]byte, error) {
	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF}) // spreadsheets need the mark for Cyrillic
	w := csv.NewWriter(&buf)
	if err := w.Write(cells(sheet.Header)); err != nil {
		return nil, err
	}
	for _, row := range sheet.Rows {
		if err := w.Write(cells(row)); err != nil {
			return nil, err
		}
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

// maxCellRunes is what a workbook cell holds.
const maxCellRunes = 32767

// Workbook writes the sheets as an Excel book.
func Workbook(ctx context.Context, sheets []Sheet) ([]byte, error) {
	book := excelize.NewFile()
	defer func() { _ = book.Close() }()
	head, err := book.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}})
	if err != nil {
		return nil, err
	}
	for i, sheet := range sheets {
		if i == 0 {
			err = book.SetSheetName("Sheet1", sheet.Name)
		} else {
			_, err = book.NewSheet(sheet.Name)
		}
		if err != nil {
			return nil, err
		}
		stream, err := book.NewStreamWriter(sheet.Name)
		if err != nil {
			return nil, err
		}
		if len(sheet.Header) > 0 {
			if err = stream.SetColWidth(1, len(sheet.Header), 22); err != nil {
				return nil, err
			}
		}
		write := func(n int, row []string, style int) error {
			values := make([]any, len(row))
			for j, value := range cells(row) {
				if runes := []rune(value); len(runes) > maxCellRunes {
					value = string(runes[:maxCellRunes])
				}
				values[j] = excelize.Cell{StyleID: style, Value: value}
			}
			at, err := excelize.CoordinatesToCellName(1, n)
			if err != nil {
				return err
			}
			return stream.SetRow(at, values)
		}
		if err = write(1, sheet.Header, head); err != nil {
			return nil, err
		}
		for n, row := range sheet.Rows {
			if err = ctx.Err(); err != nil {
				return nil, err
			}
			if err = write(n+2, row, 0); err != nil {
				return nil, err
			}
		}
		if err = stream.Flush(); err != nil {
			return nil, err
		}
	}
	buf, err := book.WriteToBuffer()
	if err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// WriteArchive writes the workbook and the same tables as CSV into a ZIP; with a password every file is
// encrypted the way any archive tool opens (ZipCrypto).
func WriteArchive(ctx context.Context, w io.Writer, sheets []Sheet, password string) error {
	book, err := Workbook(ctx, sheets)
	if err != nil {
		return err
	}
	type entry struct {
		name string
		data []byte
	}
	entries := []entry{{"event-data.xlsx", book}}
	for _, sheet := range sheets {
		data, err := csvTable(sheet)
		if err != nil {
			return err
		}
		entries = append(entries, entry{sheet.File + ".csv", data})
	}
	var create func(string) (io.Writer, error)
	var done func() error
	if password == "" {
		zw := stdzip.NewWriter(w)
		create, done = zw.Create, zw.Close
	} else {
		zw := zip.NewWriter(w)
		create = func(name string) (io.Writer, error) { return zw.Encrypt(name, password, zip.StandardEncryption) }
		done = zw.Close
	}
	for _, e := range entries {
		if err = ctx.Err(); err != nil {
			return err
		}
		f, err := create(e.name)
		if err != nil {
			return err
		}
		if _, err = f.Write(e.data); err != nil {
			return err
		}
	}
	return done()
}

// Protect encrypts a PDF with AES-256; it opens only with the password. An empty password, and only that one, leaves
// it as it is: ValidPassword says which passwords a file can have.
func Protect(ctx context.Context, pdf []byte, password string) ([]byte, error) {
	if password == "" {
		return pdf, nil
	}
	// The owner password, which would lift the restrictions, is thrown away.
	owner := make([]byte, 24)
	if _, err := rand.Read(owner); err != nil {
		return nil, err
	}
	var out bytes.Buffer
	// A stateless configuration: pdfcpu keeps no settings or fonts on the disk of the server.
	conf := model.NewStatelessConfiguration()
	conf.UserPW, conf.OwnerPW = password, hex.EncodeToString(owner)
	conf.EncryptUsingAES, conf.EncryptKeyLength = true, 256
	if err := api.Encrypt(ctx, bytes.NewReader(pdf), &out, conf); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}
