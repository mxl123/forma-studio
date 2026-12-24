package main

import (
	"errors"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Parse only the prototype's scalar expression language. The server checks
// every branch against the declared types, without executing the expression.
type scalarType string

const (
	numberType      scalarType = "number"
	stringType      scalarType = "string"
	booleanType     scalarType = "boolean"
	maxScalarNumber            = 1<<53 - 1
)

var expressionLexeme = regexp.MustCompile(`^(?:[A-Za-z_][A-Za-z0-9_]*|[0-9]+(?:\.[0-9]*)?|\.[0-9]+|"(?:[^"\\\x00-\x1f]|\\["'\\ntr])*"|'(?:[^'\\\x00-\x1f]|\\["'\\ntr])*'|===|!==|==|!=|<=|>=|&&|\|\||[!+*/%<>()?:,-])`)

type expressionParser struct {
	tokens  []string
	offset  int
	symbols map[string]scalarType
	// Optional postfix trace for the static visibility check. Regular
	// saves only check types and allocate no trace.
	postfix []string
}

func (p *expressionParser) emit(token string) {
	if p.postfix != nil {
		p.postfix = append(p.postfix, token)
	}
}

// Empty expected type allows any scalar for a display or request parameter.
func checkExpression(raw any, expected scalarType, symbols map[string]scalarType) error {
	p := expressionParser{symbols: symbols}
	return p.check(str(raw), expected)
}

func (p *expressionParser) check(source string, expected scalarType) error {
	if !validText(source, 500) {
		return errors.New("表达式需要 1–500 个字符")
	}
	for remaining := source; remaining != ""; {
		remaining = strings.TrimLeftFunc(remaining, func(r rune) bool {
			// Match JavaScript's \s, including the byte-order mark.
			return r == '\uFEFF' || r != '\u0085' && unicode.IsSpace(r)
		})
		if remaining == "" {
			break
		}
		if len(p.tokens) >= 200 {
			return errors.New("表达式最多 200 个词法单元")
		}
		token := expressionLexeme.FindString(remaining)
		if token == "" {
			return fmt.Errorf("表达式第 %d 个字符无效，请检查运算符、引号或转义", utf8.RuneCountInString(source[:len(source)-len(remaining)])+1)
		}
		p.tokens = append(p.tokens, token)
		remaining = remaining[len(token):]
	}
	actual, err := p.parse(0, 0)
	if err != nil {
		return err
	}
	if p.peek() != "" {
		return fmt.Errorf("表达式第 %d 个词法单元前缺少运算符或存在多余内容", p.offset+1)
	}
	if expected != "" && actual != expected {
		return fmt.Errorf("需要 %s 表达式，实际为 %s", expected, actual)
	}
	return nil
}

func (p *expressionParser) peek() string {
	if p.offset == len(p.tokens) {
		return ""
	}
	return p.tokens[p.offset]
}

func (p *expressionParser) take(token string) bool {
	if p.peek() != token {
		return false
	}
	p.offset++
	return true
}

var precedence = map[string]int{
	"||": 1, "&&": 2,
	"==": 3, "!=": 3, "===": 3, "!==": 3,
	"<": 4, "<=": 4, ">": 4, ">=": 4,
	"+": 5, "-": 5, "*": 6, "/": 6, "%": 6,
}

func (p *expressionParser) parse(minimum, depth int) (scalarType, error) {
	if depth > 32 {
		return "", errors.New("表达式嵌套不能超过 32 层")
	}
	left, err := p.prefix(depth)
	if err != nil {
		return "", err
	}
	for {
		op := p.peek()
		level := precedence[op]
		if level <= minimum {
			break
		}
		p.offset++
		right, err := p.parse(level, depth)
		if err != nil {
			return "", err
		}
		p.emit(op)
		switch op {
		case "||", "&&":
			if left != booleanType || right != booleanType {
				return "", fmt.Errorf("%s 两侧应为布尔值", op)
			}
		case "==", "!=", "===", "!==":
			if left != right {
				return "", fmt.Errorf("%s 两侧类型应一致", op)
			}
			left = booleanType
		default:
			if op == "+" && (left == stringType || right == stringType) {
				left = stringType
			} else if left != numberType || right != numberType {
				return "", fmt.Errorf("%s 两侧应为数字", op)
			} else if level == 4 {
				left = booleanType
			}
		}
	}
	if minimum == 0 && p.take("?") {
		if left != booleanType {
			return "", errors.New("三元表达式要求布尔条件")
		}
		yes, err := p.parse(0, depth+1)
		if err != nil {
			return "", err
		}
		if !p.take(":") {
			return "", errors.New("三元表达式缺少 :")
		}
		no, err := p.parse(0, depth+1)
		if err != nil {
			return "", err
		}
		if yes != no {
			return "", errors.New("三元表达式两个分支的类型应一致")
		}
		p.emit("?:")
		return yes, nil
	}
	return left, nil
}

func (p *expressionParser) prefix(depth int) (scalarType, error) {
	token := p.peek()
	if token == "" {
		return "", errors.New("表达式缺少值")
	}
	p.offset++
	switch token {
	case "true", "false":
		p.emit(token)
		return booleanType, nil
	case "(":
		value, err := p.parse(0, depth+1)
		if err != nil {
			return "", err
		}
		if !p.take(")") {
			return "", errors.New("表达式缺少右括号")
		}
		return value, nil
	case "!", "+", "-":
		value, err := p.parse(6, depth+1)
		if err != nil {
			return "", err
		}
		if token == "!" && value != booleanType || token != "!" && value != numberType {
			return "", fmt.Errorf("一元运算符 %s 类型不匹配", token)
		}
		p.emit(token)
		return value, nil
	}
	switch token[0] {
	case '\'', '"':
		p.emit(token)
		return stringType, nil
	case '.', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9':
		value, err := strconv.ParseFloat(token, 64)
		if err != nil || math.Abs(value) > maxScalarNumber {
			return "", errors.New("表达式数字超出范围")
		}
		p.emit(token)
		return numberType, nil
	}
	if p.take("(") {
		p.emit("@call")
		return p.call(token, depth+1)
	}
	if t, ok := p.symbols[token]; ok {
		p.emit(token)
		return t, nil
	}
	return "", fmt.Errorf("未知的变量或状态机 %.40s", token)
}

func (p *expressionParser) call(name string, depth int) (scalarType, error) {
	arg, result := numberType, numberType
	maxArgs := 1
	switch name {
	case "len":
		arg = stringType
	case "trim":
		arg, result = stringType, stringType
	case "round":
		maxArgs = 2
	case "max", "min":
		maxArgs = 16
	default:
		return "", fmt.Errorf("不支持函数 %.40s", name)
	}
	for i := 1; ; i++ {
		if i > maxArgs {
			return "", fmt.Errorf("%s 最多接受 %d 个参数", name, maxArgs)
		}
		actual, err := p.parse(0, depth)
		if err != nil {
			return "", err
		}
		if actual != arg {
			return "", fmt.Errorf("%s 第 %d 个参数应为 %s", name, i, arg)
		}
		if !p.take(",") {
			break
		}
	}
	if !p.take(")") {
		return "", fmt.Errorf("%s 参数需要逗号或右括号", name)
	}
	return result, nil
}
