package labagent

// SupportedContract is the laboratory agent API contract ("major.minor") this backend is written against: the contract of the laboratory module pinned in
// go.mod (pkg/agent/protobuf/contract.lock). The minimum contract of a single feature is a constant of its own (grantsContract, consoleLinesContract,
// kernelLogContract); this one is what the pinned code, and so the compiled wire types, are. TestPinnedContract fails when go.mod is moved to
// another laboratory contract without this line, so the bump is made on purpose, together with what the new contract adds.
const SupportedContract = "3.6"
