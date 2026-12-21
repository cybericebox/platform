package eventContentModel

import "testing"

func TestResultsBlockNeedsAScreenOfItsOwn(t *testing.T) {
	const screen = "0194f0c2-7a52-7c1e-9d0e-3f5a6b7c8d90"
	ok := Document{Blocks: []Block{{ID: "r", Type: BlockResults, ScreenID: screen}}}
	if err := ok.ValidateContent(); err != nil {
		t.Fatalf("a results block with a screen: %v", err)
	}
	if ids := ok.ResultScreenIDs(); len(ids) != 1 || ids[0].String() != screen {
		t.Fatalf("screens = %v", ids)
	}
	for name, block := range map[string]Block{
		"no screen":       {ID: "r", Type: BlockResults},
		"not an id":       {ID: "r", Type: BlockResults, ScreenID: "screen-1"},
		"upper case":      {ID: "r", Type: BlockResults, ScreenID: "0194F0C2-7A52-7C1E-9D0E-3F5A6B7C8D90"},
		"a text with one": {ID: "r", Type: BlockText, ScreenID: screen},
		"a divider with":  {ID: "r", Type: BlockDivider, ScreenID: screen},
		"a hero with one": {ID: "r", Type: BlockHero, Title: "x", ScreenID: screen},
	} {
		if err := (Document{Blocks: []Block{block}}).ValidateContent(); err == nil {
			t.Fatalf("%s: accepted", name)
		}
	}
}

func TestResultScreenIDsAreListedOnce(t *testing.T) {
	const a, b = "0194f0c2-7a52-7c1e-9d0e-3f5a6b7c8d90", "0194f0c2-7a52-7c1e-9d0e-3f5a6b7c8d91"
	doc := Document{Blocks: []Block{{ID: "1", Type: BlockResults, ScreenID: a}, {ID: "2", Type: BlockDivider}, {ID: "3", Type: BlockResults, ScreenID: b}, {ID: "4", Type: BlockResults, ScreenID: a}}}
	if ids := doc.ResultScreenIDs(); len(ids) != 2 || ids[0].String() != a || ids[1].String() != b {
		t.Fatalf("ids = %v", ids)
	}
}

func TestDocumentHasResults(t *testing.T) {
	if (Document{Blocks: []Block{{ID: "a", Type: BlockText}}}).HasResults() {
		t.Fatal("no results block expected")
	}
	if !(Document{Blocks: []Block{{ID: "a", Type: BlockText}, {ID: "b", Type: BlockResults}}}).HasResults() {
		t.Fatal("a results block expected")
	}
}
