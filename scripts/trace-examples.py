"""Build decision tables for the repository's trusted Python fixtures only."""
import ast
import json
import sys
from collections import Counter


class Trace(ast.NodeTransformer):
    """Record each decision outcome and each trip through a for loop."""

    def __init__(self):
        self.rows = {}

    def visit_Assign(self, node):
        target = node.targets[0] if isinstance(node, ast.Assign) else node.target
        names = sorted({n.id for n in ast.walk(target) if isinstance(n, ast.Name)})
        return self.record(node, names)

    visit_AugAssign = visit_Assign

    def visit_Expr(self, node):
        call = node.value
        if isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute):
            return self.record(node, [call.func.value.id])
        return node

    def record(self, node, names):
        args = [ast.Constant(node.lineno), ast.Constant(",".join(names))]
        return [node, ast.Expr(ast.Call(ast.Name("record", ast.Load()), args, []))]

    def visit_If(self, node):
        self.rows[node.lineno] = Counter(yes=0, no=0)
        node.test = ast.Call(ast.Name("decide", ast.Load()),
                             [ast.Constant(node.lineno), node.test], [])
        return self.generic_visit(node)

    visit_While = visit_If

    def visit_For(self, node):
        self.rows[node.lineno] = Counter(trips=0)
        node.body.insert(0, ast.Expr(ast.Call(ast.Name("trip", ast.Load()),
                                              [ast.Constant(node.lineno)], [])))
        return self.generic_visit(node)


def run(source, expected, slug):
    trace = Trace()
    tree = ast.fix_missing_locations(trace.visit(ast.parse(source)))
    output = []
    history = []

    def record(line, names):
        history.append([line, ", ".join(f"{key} = {scope[key]!r}" for key in names.split(","))])

    def decide(line, value):
        trace.rows[line]["yes" if value else "no"] += 1
        return value

    def trip(line):
        trace.rows[line]["trips"] += 1

    def capture(*args):
        output.append(" ".join(map(str, args)))

    # Only the checked-in samples run at build time. Never accept editor inputs.
    helpers = (abs, range, len, str, int, max, min, sum, sorted, list, round, ord, chr)
    scope = {"__builtins__": {f.__name__: f for f in helpers},
             "print": capture, "decide": decide, "trip": trip, "record": record}
    exec(compile(tree, slug, "exec"), scope)
    if output != [expected]:
        raise ValueError(f"{slug} expected {expected!r}, got {output!r}")
    return trace.rows, history


def compare(example):
    lines = example["source"].splitlines()
    main, history = run(example["source"], example["output"], example["slug"])
    lines[0] = example["alternate"]
    second, alternate = run("\n".join(lines), example["other"], example["slug"])
    return dict(rows=[[n, main[n], second[n]] for n in sorted(main)],
                history=history, alternate=alternate)


if __name__ == "__main__":
    json.dump([compare(e) for e in json.load(sys.stdin)], sys.stdout)
