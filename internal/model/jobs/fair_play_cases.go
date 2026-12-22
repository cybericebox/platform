package jobsModel

// FairPlayCasesArgs is the empty payload of the periodic scan that opens the cases of fair play.
type FairPlayCasesArgs struct{}

func (FairPlayCasesArgs) Kind() string { return "fair_play_cases" }
