#[derive(Debug, Clone)]
struct MatchChain {
    start: usize,
    end: usize,
    input: String,
    branches: Vec<Branch>,
    terminal: Terminal,
}

#[derive(Debug, Clone)]
struct Branch {
    patterns: Vec<Pattern>,
    guard: Option<String>,
    handler: String,
}

#[derive(Debug, Clone)]
enum Terminal {
    Otherwise(String),
    Exhaustive(Option<String>),
    Run,
}

#[derive(Debug, Clone)]
enum Pattern {
    Literal(String),
    Object(Vec<(ObjectKey, Pattern)>),
    Array(Vec<Pattern>),
    Wildcard,
    Select {
        name: Option<String>,
        subpattern: Option<Box<Pattern>>,
    },
    Primitive(&'static str),
    Nullish,
}

#[derive(Debug, Clone)]
enum ObjectKey {
    Static(String),
    Computed(String),
}

pub fn transform_source(source: &str) -> String {
    if !imports_ts_pattern_match(source) {
        return source.to_owned();
    }

    let mut out = String::with_capacity(source.len());
    let mut cursor = 0;
    while let Some(chain) = find_next_chain(source, cursor) {
        out.push_str(&source[cursor..chain.start]);
        out.push_str(&codegen_chain(&chain));
        cursor = chain.end;
    }
    out.push_str(&source[cursor..]);
    out
}

fn imports_ts_pattern_match(source: &str) -> bool {
    source.contains("from 'ts-pattern'") || source.contains("from \"ts-pattern\"")
}

fn find_next_chain(source: &str, from: usize) -> Option<MatchChain> {
    let mut search = from;
    while let Some(rel) = source[search..].find("match") {
        let start = search + rel;
        if !is_ident_boundary(source, start, start + 5) {
            search = start + 5;
            continue;
        }
        let after = skip_ws(source, start + 5);
        if source.as_bytes().get(after) != Some(&b'(') {
            search = after;
            continue;
        }
        if let Some(chain) = parse_chain(source, start, after) {
            return Some(chain);
        }
        search = start + 5;
    }
    None
}

fn parse_chain(source: &str, start: usize, match_paren: usize) -> Option<MatchChain> {
    let match_end = find_matching(source, match_paren, b'(', b')')?;
    let input = source[match_paren + 1..match_end].trim().to_owned();
    let mut pos = skip_ws(source, match_end + 1);
    let mut branches = Vec::new();

    loop {
        pos = skip_ws(source, pos);
        if !source[pos..].starts_with('.') {
            return None;
        }
        pos += 1;
        let (method, next) = read_ident(source, pos)?;
        pos = skip_ws(source, next);
        if source.as_bytes().get(pos) != Some(&b'(') {
            return None;
        }
        let call_end = find_matching(source, pos, b'(', b')')?;
        let args_src = &source[pos + 1..call_end];
        pos = call_end + 1;

        match method {
            "with" => {
                branches.push(parse_branch(args_src)?);
            }
            "otherwise" => {
                let args = split_top_level(args_src, b',');
                if args.len() != 1 {
                    return None;
                }
                return Some(MatchChain {
                    start,
                    end: pos,
                    input,
                    branches,
                    terminal: Terminal::Otherwise(args[0].trim().to_owned()),
                });
            }
            "exhaustive" => {
                let args = split_top_level(args_src, b',');
                let handler = if args.len() == 1 && !args[0].trim().is_empty() {
                    Some(args[0].trim().to_owned())
                } else {
                    None
                };
                return Some(MatchChain {
                    start,
                    end: pos,
                    input,
                    branches,
                    terminal: Terminal::Exhaustive(handler),
                });
            }
            "run" => {
                return Some(MatchChain {
                    start,
                    end: pos,
                    input,
                    branches,
                    terminal: Terminal::Run,
                });
            }
            _ => return None,
        }
    }
}

fn parse_branch(args_src: &str) -> Option<Branch> {
    let args = split_top_level(args_src, b',');
    if args.len() < 2 {
        return None;
    }
    let handler = args.last()?.trim().to_owned();
    let middle_is_guard = args.len() == 3 && looks_like_function(args[1].trim());
    let guard = middle_is_guard.then(|| args[1].trim().to_owned());
    let pattern_args = if middle_is_guard {
        &args[..1]
    } else {
        &args[..args.len() - 1]
    };
    let mut patterns = Vec::new();
    for arg in pattern_args {
        patterns.push(parse_pattern(arg.trim())?);
    }
    Some(Branch {
        patterns,
        guard,
        handler,
    })
}

fn parse_pattern(src: &str) -> Option<Pattern> {
    let src = strip_outer_parens(src.trim());
    if src == "P._" || src == "P.any" || src == "P.unknown" {
        return Some(Pattern::Wildcard);
    }
    match src {
        "P.string" => return Some(Pattern::Primitive("string")),
        "P.number" => return Some(Pattern::Primitive("number")),
        "P.boolean" => return Some(Pattern::Primitive("boolean")),
        "P.bigint" => return Some(Pattern::Primitive("bigint")),
        "P.symbol" => return Some(Pattern::Primitive("symbol")),
        "P.nullish" => return Some(Pattern::Nullish),
        "null" | "undefined" | "NaN" => return Some(Pattern::Literal(src.to_owned())),
        _ => {}
    }
    if is_string_literal(src)
        || is_number_literal(src)
        || src == "true"
        || src == "false"
        || src.ends_with('n') && src[..src.len() - 1].chars().all(|c| c.is_ascii_digit())
    {
        return Some(Pattern::Literal(src.to_owned()));
    }
    if src.starts_with("P.select(") && src.ends_with(')') {
        let inner = &src["P.select(".len()..src.len() - 1];
        let args = if inner.trim().is_empty() {
            vec![]
        } else {
            split_top_level(inner, b',')
        };
        return match args.len() {
            0 => Some(Pattern::Select {
                name: None,
                subpattern: None,
            }),
            1 if is_string_literal(args[0].trim()) => Some(Pattern::Select {
                name: Some(unquote(args[0].trim()).to_owned()),
                subpattern: None,
            }),
            1 => Some(Pattern::Select {
                name: None,
                subpattern: Some(Box::new(parse_pattern(args[0].trim())?)),
            }),
            2 if is_string_literal(args[0].trim()) => Some(Pattern::Select {
                name: Some(unquote(args[0].trim()).to_owned()),
                subpattern: Some(Box::new(parse_pattern(args[1].trim())?)),
            }),
            _ => None,
        };
    }
    if src.starts_with('{') && src.ends_with('}') {
        let body = &src[1..src.len() - 1];
        let mut props = Vec::new();
        for prop in split_top_level(body, b',') {
            let prop = strip_leading_comments(prop.trim());
            if prop.is_empty() {
                continue;
            }
            let (key, idx) = parse_object_key(prop)?;
            let pat = parse_pattern(prop[idx + 1..].trim())?;
            props.push((key, pat));
        }
        return Some(Pattern::Object(props));
    }
    if src.starts_with('[') && src.ends_with(']') {
        let body = &src[1..src.len() - 1];
        let mut items = Vec::new();
        if !body.trim().is_empty() {
            for item in split_top_level(body, b',') {
                items.push(parse_pattern(item.trim())?);
            }
        }
        return Some(Pattern::Array(items));
    }
    None
}

fn codegen_chain(chain: &MatchChain) -> String {
    let mut gen = Codegen { temp: 0 };
    let input_expr = chain.input.trim();
    let input_ref = if is_simple_expr(input_expr) {
        input_expr.to_owned()
    } else {
        "_match_input".to_owned()
    };
    let mut body = String::new();
    if input_ref != input_expr {
        body.push_str(&format!("const {input_ref} = {input_expr};\n"));
    }
    for branch in &chain.branches {
        for pattern in &branch.patterns {
            let mut selections = Vec::<(Option<String>, String)>::new();
            let mut cond = gen.pattern_check(pattern, &input_ref, &mut selections);
            if let Some(guard) = &branch.guard {
                cond = format!("({cond}) && Boolean(({guard})({input_ref}))");
            }
            body.push_str(&format!("if ({cond}) {{\n"));
            body.push_str(&handler_invocation(
                &branch.handler,
                &input_ref,
                &selections,
                "return",
            ));
            body.push_str("\n}\n");
        }
    }
    match &chain.terminal {
        Terminal::Otherwise(handler) => {
            body.push_str(&handler_invocation(handler, &input_ref, &[], "return"))
        }
        Terminal::Exhaustive(Some(handler)) => {
            body.push_str(&handler_invocation(handler, &input_ref, &[], "return"))
        }
        Terminal::Exhaustive(None) | Terminal::Run => body.push_str(&format!(
            "throw (typeof NonExhaustiveError === 'function' ? new NonExhaustiveError({input_ref}) : Object.assign(new Error(`Pattern matching error: no pattern matches value ${{safeStringify({input_ref})}}`), {{ input: {input_ref} }}));"
        )),
    }
    if matches!(chain.terminal, Terminal::Exhaustive(None) | Terminal::Run) {
        format!("(() => {{\nconst safeStringify = (value) => {{ try {{ return JSON.stringify(value); }} catch (_) {{ return String(value); }} }};\n{body}\n}})()")
    } else {
        format!("(() => {{\n{body}\n}})()")
    }
}

struct Codegen {
    temp: usize,
}

impl Codegen {
    fn pattern_check(
        &mut self,
        pat: &Pattern,
        expr: &str,
        selections: &mut Vec<(Option<String>, String)>,
    ) -> String {
        match pat {
            Pattern::Literal(lit) => format!("Object.is({expr}, {lit})"),
            Pattern::Wildcard => "true".to_owned(),
            Pattern::Primitive(kind) => format!("typeof {expr} === '{kind}'"),
            Pattern::Nullish => format!("({expr} == null)"),
            Pattern::Select { name, subpattern } => {
                selections.push((name.clone(), expr.to_owned()));
                subpattern
                    .as_ref()
                    .map(|p| self.pattern_check(p, expr, selections))
                    .unwrap_or_else(|| "true".to_owned())
            }
            Pattern::Array(items) => {
                let mut checks = vec![
                    format!("Array.isArray({expr})"),
                    format!("{expr}.length === {}", items.len()),
                ];
                for (idx, item) in items.iter().enumerate() {
                    checks.push(self.pattern_check(item, &format!("{expr}[{idx}]"), selections));
                }
                join_and(checks)
            }
            Pattern::Object(props) => {
                let tmp = format!("_m{}", self.temp);
                self.temp += 1;
                let mut checks = vec![
                    format!("{expr} !== null"),
                    format!("typeof {expr} === 'object'"),
                ];
                for (key, sub) in props {
                    let access = object_key_access(expr, key);
                    checks.push(format!("{} in {expr}", object_key_in_expr(key)));
                    checks.push(self.pattern_check(sub, &access, selections));
                }
                let _ = tmp;
                join_and(checks)
            }
        }
    }
}

fn handler_invocation(
    handler: &str,
    input_ref: &str,
    selections: &[(Option<String>, String)],
    prefix: &str,
) -> String {
    let selection_expr = selection_expr(selections, input_ref);
    let args = if selections.is_empty() {
        input_ref.to_owned()
    } else {
        format!("{selection_expr}, {input_ref}")
    };
    format!("{prefix} ({handler})({args});")
}

fn selection_expr(selections: &[(Option<String>, String)], input_ref: &str) -> String {
    if selections.is_empty() {
        return input_ref.to_owned();
    }
    if selections.len() == 1 && selections[0].0.is_none() {
        return selections[0].1.clone();
    }
    let props = selections
        .iter()
        .filter_map(|(name, expr)| {
            name.as_ref()
                .map(|name| format!("{}: {expr}", quote_key(name)))
        })
        .collect::<Vec<_>>();
    format!("{{ {} }}", props.join(", "))
}

fn join_and(parts: Vec<String>) -> String {
    let parts: Vec<String> = parts.into_iter().filter(|p| p != "true").collect();
    if parts.is_empty() {
        "true".to_owned()
    } else {
        parts
            .into_iter()
            .map(|p| format!("({p})"))
            .collect::<Vec<_>>()
            .join(" && ")
    }
}

fn skip_ws(source: &str, mut pos: usize) -> usize {
    while let Some(ch) = source[pos..].chars().next() {
        if !ch.is_whitespace() {
            break;
        }
        pos += ch.len_utf8();
    }
    pos
}

fn read_ident(source: &str, pos: usize) -> Option<(&str, usize)> {
    let mut end = pos;
    for ch in source[pos..].chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '$' {
            end += ch.len_utf8();
        } else {
            break;
        }
    }
    (end > pos).then(|| (&source[pos..end], end))
}

fn is_ident_boundary(source: &str, start: usize, end: usize) -> bool {
    let before = source[..start].chars().next_back();
    let after = source[end..].chars().next();
    !before.is_some_and(is_ident_char) && !after.is_some_and(is_ident_char)
}

fn is_ident_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_' || ch == '$'
}

fn find_matching(source: &str, open: usize, open_b: u8, close_b: u8) -> Option<usize> {
    let bytes = source.as_bytes();
    let mut depth = 0usize;
    let mut i = open;
    while i < bytes.len() {
        match bytes[i] {
            b'\'' | b'"' | b'`' => i = skip_string(source, i)?,
            b'/' if bytes.get(i + 1) == Some(&b'/') => i = skip_line_comment(source, i),
            b'/' if bytes.get(i + 1) == Some(&b'*') => i = skip_block_comment(source, i)?,
            b if b == open_b => depth += 1,
            b if b == close_b => {
                depth -= 1;
                if depth == 0 {
                    return Some(i);
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

fn split_top_level(src: &str, sep: u8) -> Vec<&str> {
    let bytes = src.as_bytes();
    let mut out = Vec::new();
    let mut depth = 0isize;
    let mut start = 0usize;
    let mut i = 0usize;
    while i < bytes.len() {
        match bytes[i] {
            b'\'' | b'"' | b'`' => i = skip_string(src, i).unwrap_or(bytes.len() - 1),
            b'(' | b'{' | b'[' => depth += 1,
            b')' | b'}' | b']' => depth -= 1,
            b if b == sep && depth == 0 => {
                out.push(&src[start..i]);
                start = i + 1;
            }
            _ => {}
        }
        i += 1;
    }
    out.push(&src[start..]);
    out
}

fn find_top_level_colon(src: &str) -> Option<usize> {
    let bytes = src.as_bytes();
    let mut depth = 0isize;
    let mut i = 0usize;
    while i < bytes.len() {
        match bytes[i] {
            b'\'' | b'"' | b'`' => i = skip_string(src, i)?,
            b'(' | b'{' | b'[' => depth += 1,
            b')' | b'}' | b']' => depth -= 1,
            b':' if depth == 0 => return Some(i),
            _ => {}
        }
        i += 1;
    }
    None
}

fn skip_string(src: &str, start: usize) -> Option<usize> {
    let quote = src.as_bytes()[start];
    let bytes = src.as_bytes();
    let mut i = start + 1;
    while i < bytes.len() {
        if bytes[i] == b'\\' {
            i += 2;
            continue;
        }
        if bytes[i] == quote {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn skip_line_comment(src: &str, start: usize) -> usize {
    src[start..]
        .find('\n')
        .map(|n| start + n)
        .unwrap_or(src.len())
}

fn skip_block_comment(src: &str, start: usize) -> Option<usize> {
    src[start + 2..].find("*/").map(|n| start + 2 + n + 1)
}

fn looks_like_function(src: &str) -> bool {
    src.contains("=>") || src.starts_with("function")
}

fn strip_leading_comments(mut src: &str) -> &str {
    loop {
        let trimmed = src.trim_start();
        if let Some(rest) = trimmed.strip_prefix("//") {
            if let Some(newline) = rest.find('\n') {
                src = &rest[newline + 1..];
                continue;
            }
            return "";
        }
        if let Some(rest) = trimmed.strip_prefix("/*") {
            if let Some(end) = rest.find("*/") {
                src = &rest[end + 2..];
                continue;
            }
            return "";
        }
        return trimmed;
    }
}

fn parse_object_key(prop: &str) -> Option<(ObjectKey, usize)> {
    let prop = prop.trim_start();
    if prop.starts_with('[') {
        let close = find_matching(prop, 0, b'[', b']')?;
        let colon = skip_ws(prop, close + 1);
        if prop.as_bytes().get(colon) != Some(&b':') {
            return None;
        }
        return Some((ObjectKey::Computed(prop[1..close].trim().to_owned()), colon));
    }

    let idx = find_top_level_colon(prop)?;
    let key = prop[..idx]
        .trim()
        .trim_matches('"')
        .trim_matches('\'')
        .to_owned();
    Some((ObjectKey::Static(key), idx))
}

fn strip_outer_parens(src: &str) -> &str {
    let mut out = src;
    loop {
        if out.starts_with('(')
            && out.ends_with(')')
            && find_matching(out, 0, b'(', b')') == Some(out.len() - 1)
        {
            out = out[1..out.len() - 1].trim();
        } else {
            return out;
        }
    }
}

fn is_string_literal(src: &str) -> bool {
    (src.starts_with('\'') && src.ends_with('\'')) || (src.starts_with('"') && src.ends_with('"'))
}

fn is_number_literal(src: &str) -> bool {
    !src.is_empty()
        && src.chars().all(|c| c.is_ascii_digit() || c == '.')
        && src.chars().any(|c| c.is_ascii_digit())
}

fn unquote(src: &str) -> &str {
    if src.len() >= 2 {
        &src[1..src.len() - 1]
    } else {
        src
    }
}

fn object_key_access(expr: &str, key: &ObjectKey) -> String {
    match key {
        ObjectKey::Static(key) => format!("{expr}{}", member_access(key)),
        ObjectKey::Computed(key) => format!("{expr}[{key}]"),
    }
}

fn object_key_in_expr(key: &ObjectKey) -> String {
    match key {
        ObjectKey::Static(key) => quote_key(key),
        ObjectKey::Computed(key) => key.to_owned(),
    }
}

fn member_access(key: &str) -> String {
    if key
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
        && !key.chars().next().is_some_and(|c| c.is_ascii_digit())
    {
        format!(".{key}")
    } else {
        format!("[{}]", quote_key(key))
    }
}

fn quote_key(key: &str) -> String {
    format!("{key:?}")
}

fn is_simple_expr(expr: &str) -> bool {
    expr.chars().all(|c| {
        c.is_ascii_alphanumeric()
            || c == '_'
            || c == '$'
            || c == '.'
            || c == '['
            || c == ']'
            || c == '\''
            || c == '"'
            || c.is_ascii_digit()
    })
}

#[cfg(test)]
mod tests {
    use super::transform_source;

    #[test]
    fn transforms_literal_match() {
        let src = "import { match } from 'ts-pattern';\nconst x = match(v).with(1, () => 'one').otherwise(() => 'other');";
        let out = transform_source(src);
        assert!(out.contains("Object.is(v, 1)"));
        assert!(!out.contains("match(v).with"));
    }

    #[test]
    fn transforms_object_select() {
        let src = "import { match, P } from 'ts-pattern';\nconst x = match(v).with({ type: 'ok', value: P.select() }, (value) => value).exhaustive();";
        let out = transform_source(src);
        assert!(out.contains("\"type\" in v"));
        assert!(out.contains("v.value"));
    }
}
