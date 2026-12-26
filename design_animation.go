package main

// Fixed-size numeric keyframes keep the editor, player, MCP and export on
// the same contract. No CSS expressions, arbitrary timelines or event code.
func validLayerAnimation(v any, layerType string) bool {
	a, _ := v.(map[string]any)
	if layerType == "hotspot" || len(a) != 6 || !oneOf(a["trigger"], "enter tap") ||
		layerType == "input" && a["trigger"] == "tap" ||
		!oneOf(a["easing"], "linear ease-in ease-out ease-in-out") ||
		!inRange(a["duration"], 160, 10000) || !inRange(a["delay"], 0, 5000) ||
		!inRange(a["iterations"], 1, 3) {
		return false
	}
	frames, _ := a["frames"].([]any)
	if len(frames) < 2 || len(frames) > 12 {
		return false
	}
	last := -1.
	for i, raw := range frames {
		f, _ := raw.(map[string]any)
		if len(f) != 6 || !inRange(f["at"], 0, 100) || !inRange(f["x"], -3000, 3000) || !inRange(f["y"], -3000, 3000) ||
			!inRange(f["scale"], 1, 300) || !inRange(f["rotate"], -1080, 1080) || !inRange(f["opacity"], 0, 100) {
			return false
		}
		at := f["at"].(float64)
		if at <= last || (i == 0 && at != 0) {
			return false
		}
		last = at
		// Release the animation at rest without jumping or leaving an invisible
		// control that still responds to clicks.
		if i == len(frames)-1 && (at != 100 || f["x"] != float64(0) || f["y"] != float64(0) || f["scale"] != float64(100) || f["rotate"] != float64(0) || f["opacity"] != float64(100)) {
			return false
		}
	}
	return true
}
