package main

import "regexp"

var (
	figmaFile    = regexp.MustCompile("^[a-zA-Z0-9]{6,64}$")
	figmaNode    = regexp.MustCompile("^[0-9]{1,16}-[0-9]{1,16}$")
	figmaVersion = regexp.MustCompile("^[0-9]{1,32}$")
)

// References never supply a URL, credential or remote payload. UI versions
// are resolved exclusively within the project that owns this design.
func validDesignGuide(value any, base int) bool {
	g, _ := value.(map[string]any)
	switch str(g["kind"]) {
	case "ui":
		// An imported UI draft can have no project-local history yet.
		return len(g) == 1 || len(g) == 2 && inRange(g["sourceVersion"], 1, float64(base))
	case "figma":
		if !figmaFile.MatchString(str(g["fileKey"])) {
			return false
		}
		for k, v := range g {
			switch k {
			case "kind", "fileKey":
			case "nodeId":
				if !figmaNode.MatchString(str(v)) {
					return false
				}
			case "versionId":
				if !figmaVersion.MatchString(str(v)) {
					return false
				}
			default:
				return false
			}
		}
		return true
	}
	return false
}
