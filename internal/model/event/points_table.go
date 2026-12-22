package eventModel

// PointsTable is what a task is worth in an event by its difficulty. A task takes the value when it is attached; a
// value set by hand is kept when the table changes. Under a dynamic profile the value is the maximum of the task.
type PointsTable struct {
	Elementary int32 `json:"elementary"`
	Trivial    int32 `json:"trivial"`
	Easy       int32 `json:"easy"`
	Medium     int32 `json:"medium"`
	Hard       int32 `json:"hard"`
	Insane     int32 `json:"insane"`
}

// DefaultPointsTable is the table of a new event and of the seed; the column default of events repeats it.
func DefaultPointsTable() PointsTable {
	return PointsTable{Elementary: 50, Trivial: 100, Easy: 200, Medium: 300, Hard: 500, Insane: 800}
}

// Points is the value of one difficulty of the catalog; zero for a difficulty it does not know.
func (t PointsTable) Points(difficulty string) int32 {
	switch difficulty {
	case "elementary":
		return t.Elementary
	case "trivial":
		return t.Trivial
	case "easy":
		return t.Easy
	case "medium":
		return t.Medium
	case "hard":
		return t.Hard
	case "insane":
		return t.Insane
	}
	return 0
}

// Validate takes a value a task may have for every difficulty.
func (t PointsTable) Validate() error {
	for _, points := range []int32{t.Elementary, t.Trivial, t.Easy, t.Medium, t.Hard, t.Insane} {
		if points <= 0 || points > MaxTaskPoints {
			return ErrEventPointsTableInvalid.Err()
		}
	}
	return nil
}
