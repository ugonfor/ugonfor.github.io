"""Implement the planned test in measure() before running it."""
import json
import sys


def measure(run):
    # Read run["params"] and measure each figure assigned to run["id"].
    # Return {"points": {"1": {"base": [[x, y], ...]}}} for a single series.
    # Keep stdout for the result. Send progress messages to stderr.
    raise SystemExit("Implement measure(run) for this experiment first.")


if __name__ == "__main__":
    print(json.dumps(measure(json.load(sys.stdin)), allow_nan=False))
