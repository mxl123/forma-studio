package main

import "strings"

// Each bit represents one of the machine's declared states, including any
// unreachable states. Build one mask per layer, never a product of machines.
type stateDomain struct {
	symbols map[string]scalarType
	states  map[string]map[string]uint64
}

func newStateDomain(design mcpObject) stateDomain {
	d := stateDomain{symbols: map[string]scalarType{}, states: map[string]map[string]uint64{}}
	machines, _ := design["machines"].([]any)
	for _, raw := range machines {
		m := raw.(mcpObject)
		id := str(m["id"])
		d.symbols[id] = stringType
		d.states[id] = map[string]uint64{}
		for i, name := range m["states"].([]any) {
			d.states[id][str(name)] = uint64(1) << i
		}
	}
	return d
}

type showMask struct {
	machine string
	bits    uint64
	known   bool
}

func (a showMask) excludes(b showMask) bool {
	if a.known && a.bits == 0 || b.known && b.bits == 0 {
		return true
	}
	return a.known && b.known && a.machine == b.machine && a.bits&b.bits == 0
}

// Accept only state names, plain string and boolean literals, comparisons,
// !, && and ||. Unknowns keep the warning. The shared parser supplies both
// precedence and operand types, independent of the initial/current state.
func (d stateDomain) visibility(source string) showMask {
	if source == "" {
		return showMask{}
	}
	p := expressionParser{symbols: d.symbols, postfix: []string{}}
	if p.check(source, booleanType) != nil {
		return showMask{}
	}
	type operand struct {
		kind string // "state", "literal", or empty for a boolean
		text string
		bits uint64
	}
	var machine string
	var stack []operand
	const all = ^uint64(0)
	for _, token := range p.postfix {
		switch token {
		case "true":
			stack = append(stack, operand{bits: all})
		case "false":
			stack = append(stack, operand{})
		case "!":
			stack[len(stack)-1].bits = ^stack[len(stack)-1].bits
		case "&&", "||", "==", "===", "!=", "!==":
			i := len(stack) - 2
			a, b := stack[i], stack[i+1]
			var bits uint64
			switch token {
			case "&&":
				bits = a.bits & b.bits
			case "||":
				bits = a.bits | b.bits
			default:
				switch {
				case a.kind == "":
					bits = ^(a.bits ^ b.bits) // equality of booleans
				case a.kind == b.kind && a.text == b.text:
					bits = all
				case a.kind == "state":
					bits = d.states[machine][b.text]
				case b.kind == "state":
					bits = d.states[machine][a.text]
				}
				if token[0] == '!' {
					bits = ^bits
				}
			}
			stack[i] = operand{bits: bits}
			stack = stack[:i+1]
		default:
			if d.symbols[token] == stringType {
				if machine != "" && machine != token {
					return showMask{}
				}
				machine = token
				stack = append(stack, operand{kind: "state"})
			} else if (token[0] == '\'' || token[0] == '"') && !strings.Contains(token, "\\") {
				stack = append(stack, operand{kind: "literal", text: token[1 : len(token)-1]})
			} else {
				return showMask{}
			}
		}
	}
	mask := stack[0].bits
	if machine != "" {
		mask &= (uint64(1) << len(d.states[machine])) - 1
	}
	return showMask{machine: machine, bits: mask, known: true}
}
