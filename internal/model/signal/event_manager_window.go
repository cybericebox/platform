package signalModel

import "time"

// EventManagerNoticeWindow is how long the notice "you became staff of the event" is not repeated for the same person, event and role:
// a grant, a removal and a grant again is one notice.
const EventManagerNoticeWindow = time.Hour
