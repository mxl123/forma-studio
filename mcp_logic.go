package main

import "fmt"

func matchesConnectorParams(params mcpObject, keys []string) bool {
	if len(params) != len(keys) {
		return false
	}
	for _, key := range keys {
		if _, present := params[key]; !present {
			return false
		}
	}
	return true
}

// Inspect static reachability without executing a guard. A rule following
// an unconditional one for the same (state, event) can never win.
func inspectLogic(design, report mcpObject, focused map[string]bool, filtered bool, record func(designIssue)) {
	if vars, ok := design["variables"].([]any); ok {
		types := map[string]scalarType{}
		for _, raw := range vars {
			v := raw.(mcpObject)
			id := str(v["id"])
			switch v["initial"].(type) {
			case bool:
				types[id] = booleanType
			case float64:
				types[id] = numberType
			case string:
				types[id] = stringType
			}
		}
		report["variableTypes"] = types
	}
	machines, ok := design["machines"].([]any)
	if !ok {
		return
	}
	stats := mcpObject{}
	for _, raw := range machines {
		m := raw.(mcpObject)
		id := str(m["id"])
		relevant := !filtered || focused[id]
		states := m["states"].([]any)
		rules := m["rules"].([]any)
		edges := map[string][]string{}
		closed := map[[2]string]bool{}
		for i, item := range rules {
			rule := item.(mcpObject)
			from, event := str(rule["from"]), str(rule["event"])
			key := [2]string{from, event}
			if closed[key] {
				if relevant {
					record(designIssue{Code: "shadowed_rule", MachineID: id, Message: fmt.Sprintf("规则 %d 永远不会命中，状态 %s 的事件 %s 已有更早的无条件规则", i+1, from, event)})
				}
				continue
			}
			edges[from] = append(edges[from], str(rule["to"]))
			closed[key] = rule["guard"] == nil
		}
		queue := []string{str(m["initial"])}
		reached := map[string]bool{queue[0]: true}
		for i := 0; i < len(queue); i++ {
			for _, to := range edges[queue[i]] {
				if !reached[to] {
					reached[to] = true
					queue = append(queue, to)
				}
			}
		}
		stats[id] = mcpObject{"initial": m["initial"], "stateCount": len(states), "ruleCount": len(rules), "reachableStates": queue}
		if relevant {
			for _, state := range states {
				if !reached[str(state)] {
					record(designIssue{Code: "unreachable_state", MachineID: id, Message: fmt.Sprintf("无法从初始状态到达 %s", state)})
				}
			}
		}
	}
	report["machineStats"] = stats
}
