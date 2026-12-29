package reportfiles

import (
	"math"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model/usertext"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

// Document is what the two PDFs are drawn from.
type Document struct {
	Story eventAnalyticsUseCase.StoryView
	// People: the reader of the file may see people; without it no participant is named apart from the teams.
	People   bool
	Logo     []byte
	Partners []Picture
}

var levels = []string{"elementary", "easy", "medium", "hard", "expert"}

func itoa(v int) string    { return strconv.Itoa(v) }
func num(v int64) string   { return grouped(v) }
func count(v int64) string { return strconv.FormatInt(v, 10) }

// grouped separates the thousands with a space.
func grouped(v int64) string {
	s := strconv.FormatInt(v, 10)
	sign := ""
	if v < 0 {
		sign, s = "-", s[1:]
	}
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + " " + s[i:]
	}
	return sign + s
}

func percent(part, whole int64) string {
	if whole <= 0 {
		return "0%"
	}
	return count(int64(math.Round(float64(part)/float64(whole)*100))) + "%"
}

func share(part, whole int64) float64 {
	if whole <= 0 {
		return 0
	}
	return float64(part) / float64(whole)
}

// zone is the time the files speak in.
func zone() *time.Location {
	if loc, err := time.LoadLocation("Europe/Kyiv"); err == nil {
		return loc
	}
	return time.UTC
}

// days reports whether the event goes beyond one day, so that hours need the day.
func (d Document) days() bool {
	end := d.end()
	a, b := d.Story.StartAt.In(zone()), end.In(zone())
	return a.YearDay() != b.YearDay() || a.Year() != b.Year()
}

func (d Document) end() time.Time {
	if d.Story.FinishAt != nil {
		return *d.Story.FinishAt
	}
	return d.Story.RefreshedAt
}

func (d Document) clock(t time.Time) string {
	if d.days() {
		return t.In(zone()).Format("02.01 15:04")
	}
	return t.In(zone()).Format("15:04")
}

func (d Document) clockPtr(t *time.Time) string {
	if t == nil {
		return usertext.ReportDash
	}
	return d.clock(*t)
}

// when names the time of the event.
func (d Document) when() string {
	a, b := d.Story.StartAt.In(zone()), d.end().In(zone())
	if !d.days() {
		return usertext.ReportDate(a) + ", " + a.Format("15:04") + "–" + b.Format("15:04")
	}
	return usertext.ReportDate(a) + ", " + a.Format("15:04") + " – " + usertext.ReportDate(b) + ", " + b.Format("15:04")
}

// one is the word of the event for a side: a team or a participant.
func (d Document) sides(n int64) string {
	return usertext.ReportSides(n, d.Story.Individual)
}

func (d Document) sideColumn() string {
	if d.Story.Individual {
		return usertext.ReportColParticipant
	}
	return usertext.ReportColTeam
}

type module struct {
	id            uuid.UUID
	name          string
	tasks         []eventAnalyticsUseCase.StoryTaskView
	solved, total int64
}

func (d Document) modules() []module {
	var out []module
	index := map[uuid.UUID]int{}
	for _, task := range d.Story.Tasks {
		i, ok := index[task.ModuleID]
		if !ok {
			i = len(out)
			index[task.ModuleID] = i
			out = append(out, module{id: task.ModuleID, name: task.ModuleName})
		}
		out[i].tasks = append(out[i].tasks, task)
		out[i].solved += task.Solved
		out[i].total += int64(len(d.Story.Teams))
	}
	return out
}

// hasParticipation says whether the last page has anything to tell.
func (d Document) hasParticipation() bool {
	s := d.Story
	return s.Totals.Registered > 0 || s.Totals.Solves > 0 || s.Hints != nil || (s.Stands != nil && s.Stands.Deployed > 0)
}

// ReportPDF draws the report of the event.
func ReportPDF(d Document) ([]byte, error) {
	return document(usertext.ReportTitle+" · "+d.Story.EventName, usertext.ReportTitle+" · "+usertext.Brand, func(c *canvas) {
		d.cover(c)
		c.newPage()
		d.main(c)
		// A section without data is not printed: no page with a bare head of a table.
		if len(d.Story.Teams) > 0 {
			c.newPage()
			d.rating(c)
		}
		if len(d.Story.Teams) > 0 && len(d.Story.Tasks) > 0 {
			c.newPage()
			d.board(c)
			d.moduleShares(c)
		}
		if len(d.Story.Tasks) > 0 {
			c.newPage()
			d.tasks(c)
		}
		if d.hasParticipation() {
			c.newPage()
			d.participation(c)
		}
	})
}

func (d Document) cover(c *canvas) {
	c.newPage()
	c.rect(0, 0, pageW, 700, brand)
	if len(d.Logo) > 0 {
		c.picture(d.Logo, 56, 64, 200, 96, true)
	}
	// A long name is set smaller, never cut.
	size := 46.0
	title := c.wrap(d.Story.EventName, size, bold, pageW-112)
	for len(title) > 3 && size > 18 {
		size -= 4
		title = c.wrap(d.Story.EventName, size, bold, pageW-112)
	}
	step := math.Round(size * 1.13)
	y := 520.0 - float64(len(title))*step
	for _, line := range title {
		c.text(56, y, size, bold, white, line)
		y += step
	}
	c.text(56, y+24, 18, regular, pale, usertext.ReportTitle)
	c.text(56, y+62, 18, regular, pale, d.when())
	if len(d.Partners) == 0 {
		return
	}
	c.text(56, 745, 13, semibold, muted, usertext.ReportPartners)
	const perRow, w, h, gap = 4, 160.0, 72.0, 14.0
	for i, partner := range d.Partners {
		if i >= perRow*4 {
			break
		}
		x, y := 56+float64(i%perRow)*(w+gap), 778+float64(i/perRow)*(h+gap)
		c.round(x, y, w, h, 8, white, &hairline)
		if !c.picture(partner.Data, x+10, y+10, w-20, h-20, false) {
			names := c.wrap(partner.Name, 10, regular, w-16)
			for n, name := range names {
				c.textCenter(x+w/2, y+(h-float64(len(names))*leading(10))/2+float64(n)*leading(10), 10, regular, muted, name)
			}
		}
	}
}

func (d Document) main(c *canvas) {
	t := d.Story.Totals
	c.heading(usertext.ReportMain, "")
	facts := [][2]string{{num(t.Teams), d.sides(t.Teams)}}
	if !d.Story.Individual {
		facts = append(facts, [2]string{num(t.Entered), usertext.ReportPlayed(t.Entered, t.Registered, num(t.Registered))})
	}
	hours := int64(math.Round(d.end().Sub(d.Story.StartAt).Hours()))
	facts = append(facts, [2]string{num(t.Solves), usertext.ReportSolves(t.Solves, hours)},
		[2]string{usertext.ReportOf(num(t.SolvedTasks), num(t.Tasks)), usertext.ReportFactSolved},
		[2]string{percent(t.Wrong, t.Answers), usertext.ReportFactWrong},
		[2]string{d.clockPtr(t.FirstSolveAt), usertext.ReportFactFirstSolve})
	const w, h, gap = 225.0, 92.0, 11.0
	for i, fact := range facts {
		x, y := marginX+float64(i%3)*(w+gap), c.y+float64(i/3)*(h+gap)
		c.round(x, y, w, h, 8, white, &hairline)
		c.text(x+15, y+14, 24, bold, ink, fact[0])
		c.lines(x+15, y+48, 12, regular, muted, fact[1], w-30)
	}
	c.y += float64((len(facts)+2)/3)*(h+gap) + 10

	if len(d.Story.Teams) > 0 && d.Story.Teams[0].Points > 0 {
		c.heading(usertext.ReportWinner(d.Story.Teams[0].Name, d.Story.Individual, d.Story.LeaderChanges), "")
	}
	// The last change of the leader of a finished event names who stayed on top.
	lastLead := -1
	for i, m := range d.Story.Moments {
		if m.Kind == "leader" && d.Story.Final {
			lastLead = i
		}
	}
	for i, m := range d.Story.Moments {
		x := marginX + 76
		if !d.days() {
			x = marginX + 54
		}
		width := marginX + contentW - x
		what := c.wrap(usertext.ReportMoments[m.Kind]+": "+m.TeamName, 12, regular, width)
		var detail []string
		if m.TaskName != "" {
			detail = c.wrap(usertext.ReportTaskPoints(m.TaskName, m.Points), 10, regular, width)
		} else if i == lastLead && len(d.Story.Teams) > 0 && d.Story.Teams[0].Name == m.TeamName {
			detail = []string{usertext.ReportToTheEnd}
		}
		h := 11 + float64(len(what))*leading(12) + float64(len(detail))*leading(10)
		c.room(h)
		c.text(marginX, c.y+6, 12, semibold, ink, d.clock(m.At))
		y := c.y + 6
		for _, line := range what {
			c.text(x, y, 12, regular, ink, line)
			y += leading(12)
		}
		for _, line := range detail {
			c.text(x, y, 10, regular, muted, line)
			y += leading(10)
		}
		c.y += h
		c.line(marginX, c.y, marginX+contentW, hairline)
	}
	c.y += 16
	d.buckets(c)
}

func (d Document) buckets(c *canvas) {
	most, peak := int64(0), -1
	for i, b := range d.Story.Buckets {
		if b.Solves > most {
			most, peak = b.Solves, i
		}
	}
	if peak < 0 {
		return
	}
	c.room(270)
	from := d.Story.Buckets[peak].At
	c.heading(d.bucketsTitle(), "")
	const height = 190.0
	step := contentW / float64(len(d.Story.Buckets))
	w := min(24, step*0.7)
	base := c.y + 20 + height
	// Labels that would run into each other are thinned out.
	every := max(1, int(math.Ceil((c.width(11, regular, d.clock(from))+8)/step)))
	for i, b := range d.Story.Buckets {
		x := marginX + float64(i)*step + step/2
		h := height * float64(b.Solves) / float64(most)
		col := paleBlue
		// Every column as high as the highest one is marked.
		if b.Solves == most {
			col = blue
		}
		if b.Solves > 0 {
			c.round(x-w/2, base-h, w, h, 3, col, nil)
			if step >= 22 || b.Solves == most {
				c.textCenter(x, base-h-16, 11, regular, ink, num(b.Solves))
			}
		}
		if i%every == 0 {
			c.textCenter(x, base+6, 11, regular, muted, d.clock(b.At))
		}
	}
	c.line(marginX, base, marginX+contentW, hairline)
	c.y = base + 30
}

// bucketsTitle names the hottest stretch of time; when two or more are equally hot there is none to name.
func (d Document) bucketsTitle() string {
	most, peak, equal := int64(0), 0, 0
	for i, b := range d.Story.Buckets {
		switch {
		case b.Solves > most:
			most, peak, equal = b.Solves, i, 1
		case b.Solves == most:
			equal++
		}
	}
	if most == 0 || equal > 1 {
		return usertext.ReportSolvesByHour
	}
	from := d.Story.Buckets[peak].At
	to := from.Add(time.Duration(d.Story.BucketMinutes) * time.Minute)
	return usertext.ReportHottest(d.clock(from), d.clock(to), most)
}

// modulesTitle names the strongest module of the sorted list; when the next one shows the same share there is none.
func modulesTitle(sorted []module) string {
	if len(sorted) > 1 && percent(sorted[0].solved, sorted[0].total) == percent(sorted[1].solved, sorted[1].total) {
		return usertext.ReportModules
	}
	return usertext.ReportStrongest(sorted[0].name)
}

// podium shows the first three of the rating.
func (d Document) podium(c *canvas) {
	if len(d.Story.Teams) < 3 {
		return
	}
	const w, gap = 225.0, 11.0
	// Long names make the three blocks taller together.
	names := make([][]string, 3)
	grow := 0.0
	for i := range names {
		names[i] = c.wrap(d.Story.Teams[i].Name, 15, semibold, w-20)
		grow = max(grow, extra(names[i], 15))
	}
	c.room(164 + grow)
	for i, place := range []struct {
		team, x int
		y, h    float64
	}{{1, 0, 24, 122}, {0, 1, 0, 146}, {2, 2, 24, 122}} {
		team := d.Story.Teams[place.team]
		x, y := marginX+float64(place.x)*(w+gap), c.y+place.y
		text, fill := ink, white
		border := &hairline
		if i == 1 {
			text, fill, border = white, brand, nil
		}
		c.round(x, y, w, place.h+grow, 10, fill, border)
		c.textCenter(x+w/2, y+18, 30, bold, text, count(team.Rank))
		for n, line := range names[place.team] {
			c.textCenter(x+w/2, y+place.h-64+float64(n)*leading(15), 15, semibold, text, line)
		}
		c.textCenter(x+w/2, y+place.h-40+grow, 20, bold, text, num(team.Points))
	}
	c.y += 164 + grow
}

func (d Document) ratingTable(c *canvas, height float64) {
	if len(d.Story.Teams) == 0 {
		return
	}
	columns := []column{{title: usertext.ReportColPlace, width: 44, weight: semibold}}
	nameW := 320.0
	if d.Story.Individual {
		nameW += 70
	}
	columns = append(columns, column{title: d.sideColumn(), width: nameW})
	if !d.Story.Individual {
		columns = append(columns, column{title: usertext.ReportColMembers, width: 70})
	}
	columns = append(columns, column{title: usertext.ReportColSolved, width: 90}, column{title: usertext.ReportColLast, width: 90},
		column{title: usertext.ReportColPoints, width: contentW - 44 - 320 - 70 - 180, right: true, weight: semibold})
	rows := make([][]string, 0, len(d.Story.Teams))
	for _, team := range d.Story.Teams {
		row := []string{count(team.Rank), team.Name}
		if !d.Story.Individual {
			row = append(row, num(team.Members))
		}
		row = append(row, usertext.ReportOf(num(team.Solved), num(d.Story.Totals.Tasks)), d.clockPtr(team.LastSolveAt), num(team.Points))
		rows = append(rows, row)
	}
	c.draw(table{columns: columns, rows: rows, height: height})
}

func (d Document) rating(c *canvas) {
	title := usertext.ReportRating
	if d.Story.Individual {
		title = usertext.ReportRatingPeople
	}
	c.heading(title, usertext.ReportRatingNote)
	// A small event shows the podium and who is strong in what.
	small := len(d.Story.Teams) <= 8
	if small {
		d.podium(c)
	}
	d.ratingTable(c, 34)
	if small {
		d.strength(c)
	}
}

func (d Document) strength(c *canvas) {
	modules := d.modules()
	if len(modules) == 0 || len(modules) > 8 || len(d.Story.Teams) == 0 {
		return
	}
	c.y += 30
	c.room(120)
	c.heading(usertext.ReportStrength, usertext.ReportStrengthNote)
	const nameW = 180.0
	step := (contentW - nameW) / float64(len(modules))
	names := make([][]string, len(modules))
	headGrow := 0.0
	for i, m := range modules {
		names[i] = c.wrap(m.name, 12, semibold, step-8)
		headGrow = max(headGrow, extra(names[i], 12))
	}
	head := func() {
		c.text(marginX, c.y+4, 12, semibold, muted, d.sideColumn())
		for i := range modules {
			for n, line := range names[i] {
				c.text(marginX+nameW+float64(i)*step, c.y+4+float64(n)*leading(12), 12, semibold, muted, line)
			}
		}
		c.y += 26 + headGrow
		c.line(marginX, c.y, marginX+contentW, brand)
	}
	head()
	solved := d.solvedCells()
	for _, team := range d.Story.Teams {
		label := c.wrap(team.Name, 12, semibold, nameW-8)
		height := 38 + extra(label, 12)
		if c.room(height) {
			head()
		}
		for i, line := range label {
			c.text(marginX, c.y+10+float64(i)*leading(12), 12, semibold, ink, line)
		}
		for i, m := range modules {
			n := 0
			for _, task := range m.tasks {
				if solved[cell{team.TeamID, task.ChallengeID}] == cellSolved {
					n++
				}
			}
			x := marginX + nameW + float64(i)*step
			c.text(x, c.y+8, 12, regular, ink, itoa(n))
			c.round(x, c.y+25, (step-30)*float64(n)/float64(len(m.tasks)), 5, 2, blue, nil)
		}
		c.y += height
		c.line(marginX, c.y, marginX+contentW, hairline)
	}
}

type cell struct{ team, task uuid.UUID }

const (
	cellNone = iota
	cellTried
	cellSolved
)

func (d Document) solvedCells() map[cell]int {
	out := make(map[cell]int, len(d.Story.Cells))
	for _, v := range d.Story.Cells {
		state := cellTried
		if v.Solved {
			state = cellSolved
		}
		out[cell{v.TeamID, v.ChallengeID}] = state
	}
	return out
}

// mapColumns bounds the tasks of one map; more go on to the next.
const mapColumns = 40

// board draws the map of who solved and tried what: tasks by module, then by points.
func (d Document) board(c *canvas) {
	var tasks []eventAnalyticsUseCase.StoryTaskView
	for _, m := range d.modules() {
		sorted := slices.Clone(m.tasks)
		sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].Points < sorted[j].Points })
		tasks = append(tasks, sorted...)
	}
	title := usertext.ReportMap
	if d.Story.Individual {
		title = usertext.ReportMapPeople
	}
	c.heading(title, usertext.ReportMapNote)
	legend := marginX
	for _, item := range []struct {
		state int
		label string
	}{{cellSolved, usertext.ReportMapSolved}, {cellTried, usertext.ReportMapTried}, {cellNone, usertext.ReportMapNone}} {
		d.square(c, legend, c.y, 14, 14, item.state)
		c.text(legend+20, c.y, 11, regular, muted, item.label)
		legend += 32 + c.width(11, regular, item.label)
	}
	// Round hundreds are written as hundreds, as short as the columns are narrow.
	hundreds := !slices.ContainsFunc(tasks, func(t eventAnalyticsUseCase.StoryTaskView) bool { return t.Points%100 != 0 })
	note := usertext.ReportMapPoints
	if hundreds {
		note = usertext.ReportMapHundreds
	}
	c.text(legend, c.y, 11, regular, muted, note)
	c.y += 28
	states := d.solvedCells()
	const nameW, rowH = 132.0, 27.0
	for start := 0; start < len(tasks); start += mapColumns {
		part := tasks[start:min(start+mapColumns, len(tasks))]
		step := min(30, (contentW-nameW)/float64(len(part)))
		// The columns of one module share its name over them, on as many lines as it takes.
		type group struct {
			x, w  float64
			lines []string
		}
		var groups []group
		grow := 0.0
		for i := 0; i < len(part); {
			j := i
			for j < len(part) && part[j].ModuleID == part[i].ModuleID {
				j++
			}
			g := group{x: marginX + nameW + float64(i)*step, w: float64(j-i)*step - 4}
			g.lines = c.wrap(part[i].ModuleName, 10, semibold, max(g.w, 14))
			grow = max(grow, extra(g.lines, 10))
			groups = append(groups, g)
			i = j
		}
		// Numbers wider than their column stand in two rows in turn.
		points := make([]string, len(part))
		stagger := 0.0
		for i, task := range part {
			points[i] = count(task.Points)
			if hundreds {
				points[i] = count(task.Points / 100)
			}
			if c.width(9, regular, points[i]) > step-6 {
				stagger = 10
			}
		}
		head := func() {
			for _, g := range groups {
				for n, line := range g.lines {
					c.textCenter(g.x+g.w/2, c.y+float64(n)*leading(10), 10, semibold, ink, line)
				}
				c.line(g.x, c.y+17+grow, g.x+g.w, hairline)
			}
			for i, value := range points {
				c.textCenter(marginX+nameW+float64(i)*step+(step-2)/2, c.y+22+grow+stagger*float64(i%2), 9, regular, muted, value)
			}
			c.y += 38 + grow + stagger
		}
		c.room(38 + grow + stagger + rowH*2)
		head()
		for _, team := range d.Story.Teams {
			label := c.wrap(team.Name, 11, regular, nameW-8)
			height := rowH + extra(label, 11)
			if c.room(height) {
				head()
			}
			for i, line := range label {
				c.text(marginX, c.y+6+float64(i)*leading(11), 11, regular, ink, line)
			}
			for i, task := range part {
				d.square(c, marginX+nameW+float64(i)*step, c.y+1, step-2, rowH-3, states[cell{team.TeamID, task.ChallengeID}])
			}
			c.y += height
		}
		c.y += 16
	}
}

// square is one cell of the map: filled when solved, framed with a dot when tried.
func (d Document) square(c *canvas, x, y, w, h float64, state int) {
	switch state {
	case cellSolved:
		c.round(x, y, w, h, 2, blue, nil)
	case cellTried:
		c.round(x+0.5, y+0.5, w-1, h-1, 2, white, &orange)
		dot := min(3, w/3)
		c.rect(x+(w-dot)/2, y+(h-dot)/2, dot, dot, orange)
	default:
		c.round(x, y, w, h, 2, faint, nil)
	}
}

func (d Document) moduleShares(c *canvas) {
	modules := d.modules()
	if len(modules) == 0 {
		return
	}
	sort.SliceStable(modules, func(i, j int) bool {
		return share(modules[i].solved, modules[i].total) > share(modules[j].solved, modules[j].total)
	})
	c.y += 14
	c.room(80 + 24*float64(min(len(modules), 6)))
	c.heading(modulesTitle(modules), usertext.ReportModuleShare)
	for _, m := range modules {
		c.room(24)
		c.bars(marginX, contentW, []bar{{label: m.name, share: share(m.solved, m.total), value: percent(m.solved, m.total)}})
	}
}

func (d Document) tasks(c *canvas) {
	c.heading(usertext.ReportTasks, "")
	teamsColumn := usertext.ReportColTeams
	if d.Story.Individual {
		teamsColumn = usertext.ReportColPeople
	}
	rows := make([][]string, 0, len(d.Story.Tasks))
	for _, task := range d.Story.Tasks {
		solved, first := usertext.ReportOf(num(task.Solved), num(d.Story.Totals.Teams)), usertext.ReportDash
		if task.Solved == 0 {
			solved = usertext.ReportNobody
			if d.Story.Individual {
				solved = usertext.ReportNobodyPeople
			}
		} else {
			first = task.FirstTeam + " · " + d.clockPtr(task.FirstAt)
		}
		level := usertext.ReportLevels[task.Difficulty]
		if level == "" {
			level = usertext.ReportDash
		}
		rows = append(rows, []string{task.Name, task.ModuleName, level, num(task.Points), solved, first})
	}
	c.draw(table{height: 30, rows: rows, strong: []string{usertext.ReportNobody, usertext.ReportNobodyPeople}, columns: []column{
		{title: usertext.ReportColTask, width: 220, weight: semibold},
		{title: usertext.ReportColModule, width: 90},
		{title: usertext.ReportColLevel, width: 108},
		{title: usertext.ReportColPoints, width: 40},
		{title: teamsColumn, width: 66},
		{title: usertext.ReportColFirst, width: contentW - 524},
	}})
}

func (d Document) participation(c *canvas) {
	t := d.Story.Totals
	if t.Registered > 0 {
		c.heading(usertext.ReportTakingPart(percent(t.Scored, t.Registered)), "")
		rows := []bar{{usertext.ReportRegistered, 1, num(t.Registered)}}
		if !d.Story.Individual {
			rows = append(rows, bar{usertext.ReportInTeams, share(t.InTeams, t.Registered), num(t.InTeams)})
		}
		c.bars(marginX, contentW, append(rows, bar{usertext.ReportEntered, share(t.Entered, t.Registered), num(t.Entered)},
			bar{usertext.ReportScored, share(t.Scored, t.Registered), num(t.Scored)}))
		c.y += 22
	}
	d.peopleAndFirsts(c)
	if h := d.Story.Hints; h != nil {
		c.room(110)
		c.heading(usertext.ReportHintsHelped(percent(h.SolvedAfter, h.Opened)), "")
		c.bars(marginX, contentW, []bar{
			{usertext.ReportHintsAfter, share(h.SolvedAfter, h.Opened), num(h.SolvedAfter)},
			{usertext.ReportHintsNever, share(h.Opened-h.SolvedAfter, h.Opened), num(h.Opened - h.SolvedAfter)},
		})
		c.y += 22
	}
	var shares []bar
	for _, level := range levels {
		solved, total := int64(0), int64(0)
		for _, task := range d.Story.Tasks {
			if task.Difficulty == level {
				solved += task.Solved
				total += int64(len(d.Story.Teams))
			}
		}
		if total > 0 {
			shares = append(shares, bar{usertext.ReportLevels[level], share(solved, total), percent(solved, total)})
		}
	}
	if len(shares) > 0 {
		c.room(40 + 24*float64(len(shares)))
		c.heading(usertext.ReportByLevel, "")
		c.bars(marginX, contentW, shares)
		c.y += 22
	}
	if s := d.Story.Stands; s != nil && s.Deployed > 0 {
		c.room(100)
		c.heading(usertext.ReportStands, "")
		for _, row := range [][2]string{{usertext.ReportDeployed, num(s.Deployed)}, {usertext.ReportFailures, num(s.Failures)}} {
			c.text(marginX, c.y+6, 12, regular, ink, row[0])
			c.textRight(marginX+contentW, c.y+6, 12, semibold, ink, row[1])
			c.y += 27
			c.line(marginX, c.y, marginX+contentW, hairline)
		}
	}
}

// peopleAndFirsts stands in two columns: the best participants, then who solved first and how long a level took.
func (d Document) peopleAndFirsts(c *canvas) {
	const gap = 20.0
	half := (contentW - gap) / 2
	firsts := map[string]int64{}
	for _, task := range d.Story.Tasks {
		if task.FirstTeam != "" {
			firsts[task.FirstTeam]++
		}
	}
	names := make([]string, 0, len(firsts))
	for name := range firsts {
		names = append(names, name)
	}
	sort.Slice(names, func(i, j int) bool {
		if firsts[names[i]] != firsts[names[j]] {
			return firsts[names[i]] > firsts[names[j]]
		}
		return strings.Compare(names[i], names[j]) < 0
	})
	names = names[:min(3, len(names))]
	var times []bar
	longest := int64(0)
	medians := map[string]int64{}
	for _, level := range levels {
		var values []int64
		for _, task := range d.Story.Tasks {
			if task.Difficulty == level && task.MedianSeconds != nil {
				values = append(values, *task.MedianSeconds)
			}
		}
		if len(values) == 0 {
			continue
		}
		slices.Sort(values)
		medians[level] = values[len(values)/2]
		longest = max(longest, medians[level])
	}
	for _, level := range levels {
		if v, ok := medians[level]; ok {
			times = append(times, bar{usertext.ReportLevels[level], share(v, longest), duration(v)})
		}
	}
	people := d.Story.Participants
	if !d.People || d.Story.Individual {
		people = nil
	}
	if len(people) == 0 && len(names) == 0 {
		return
	}
	c.room(max(36+40*float64(len(people)), 80+27*float64(len(names))+24*float64(len(times))))
	top, x := c.y, marginX
	bottom := top
	title := func(s string) {
		c.text(x, c.y, 16, bold, brand, s)
		c.y += 30
	}
	line := func(label, note, value string) {
		names := c.wrap(label, 12, regular, half-60)
		var notes []string
		if note != "" {
			notes = c.wrap(note, 10, regular, half-60)
		}
		c.textRight(x+half, c.y+4, 12, semibold, ink, value)
		y := c.y + 4
		for _, s := range names {
			c.text(x, y, 12, regular, ink, s)
			y += leading(12)
		}
		for _, s := range notes {
			c.text(x, y, 10, regular, muted, s)
			y += leading(10)
		}
		c.y = y + 6
		c.line(x, c.y, x+half, hairline)
	}
	if len(people) > 0 {
		title(usertext.ReportTopPeople)
		for i, p := range people {
			line(itoa(i+1)+". "+p.Name, p.TeamName, num(p.Points))
		}
		bottom = c.y
		c.y, x = top, marginX+half+gap
	} else {
		half = contentW
	}
	if len(names) > 0 {
		title(usertext.ReportFirsts)
		for _, name := range names {
			line(name, "", num(firsts[name]))
		}
		c.y += 16
	}
	if len(times) > 0 {
		title(usertext.ReportTime)
		c.bars(x, half, times)
	}
	c.y = max(bottom, c.y) + 26
}

func duration(seconds int64) string {
	return usertext.ReportDuration(int64(math.Round(float64(seconds) / 60)))
}

// ResultsPDF draws the results: the podium and the whole rating.
func ResultsPDF(d Document) ([]byte, error) {
	return document(usertext.ReportResults+" · "+d.Story.EventName, usertext.ReportResults+" · "+usertext.Brand, func(c *canvas) {
		c.newPage()
		x := marginX
		if len(d.Logo) > 0 && c.picture(d.Logo, marginX, c.y, 44, 44, true) {
			x += 58
		}
		c.text(x, c.y-4, 26, bold, brand, usertext.ReportResults)
		sub := c.lines(x, c.y+30, 12, regular, muted, d.Story.EventName+" · "+d.when(), pageW-marginX-x)
		c.y += 40 + max(sub, leading(12))
		d.podium(c)
		d.ratingTable(c, 26)
	})
}
