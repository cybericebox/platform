package exercise

// pickExerciseDocument returns the one document at the task folder root: exercise.json xor
// exercise.yaml.
func pickExerciseDocument(files map[string][]byte) (string, []byte, error) {
	jsonBody, hasJSON := files["exercise.json"]
	yamlBody, hasYAML := files["exercise.yaml"]
	switch {
	case hasJSON && hasYAML:
		return "", nil, archiveBothDocuments()
	case hasJSON:
		return "exercise.json", jsonBody, nil
	case hasYAML:
		return "exercise.yaml", yamlBody, nil
	}
	return "", nil, archiveInvalid("missing exercise.json or exercise.yaml")
}
