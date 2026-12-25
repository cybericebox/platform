package coverModel

import "github.com/cybericebox/platform/backend/internal/model/usertext"

// topics is the table of what a word means: usertext.CoverTopics.
var topics = usertext.CoverTopics

// wide are the tags that say little about a module: a narrower one takes the main place.
var wide = map[string]bool{
	"linux": true, "windows": true, "web": true, "network": true, "crypto": true, "forensics": true, "cloud": true,
	"database": true, "programming": true, "osint": true, "defense": true, "attack": true,
}
