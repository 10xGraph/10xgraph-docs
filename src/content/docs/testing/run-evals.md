---
title: "Run evaluations and read reports"
seoTitle: "Run agent evaluations from the CLI"
description: "Run agent evaluations with 10xgraph eval or inside pytest, set pass-rate thresholds and CI gates, and read the HTML, JSON and JUnit XML reports."
section: "Test & evaluate"
group: "Evaluation"
order: 50
label: "Run evaluations"
updated: "2026-12-23"
faq:
  - question: "How are evaluation tests different from unit tests?"
    answer: "Unit tests mock the LLM and tools, running fast and deterministically. Evaluation tests run your agent against real LLM calls and measure quality (correct tool usage, accurate responses, safety). They run at a different speed and cost."
  - question: "Can I run evals without pytest?"
    answer: "Yes. Use AgentEvaluator, QuickEval, or the CLI directly. pytest integration is optional, for teams that want evals to run as part of their test suite."
  - question: "Do evaluations run in parallel in pytest?"
    answer: "No. pytest runs each test sequentially. For parallel evaluation runs, use the --parallel flag from the CLI instead."
---

This page shows how to run evaluations: from the CLI with `10xgraph eval`, [inside pytest](#in-pytest) next to your unit tests, and how to read the [reports](#reports) each run writes. What to evaluate (eval sets, criteria, presets) is on [Evaluation](/docs/testing/evaluation).

## On this page

- [What is evaluation](#what-is-evaluation-and-why-it-matters), [prerequisites](#prerequisites), [quick start](#quick-start)
- [Running evaluations](#running-evaluations), [defaults in 10xgraph.json](#configure-evaluation-defaults-in-10xgraphjson), [criteria defaults](#how-criteria-work-and-what-the-defaults-are)
- [Eval file protocols](#eval-file-protocols) and [config precedence](#config-priority-and-precedence)
- [Recipes](#common-scenarios-and-recipes) and [troubleshooting](#troubleshooting)
- [Run evals in pytest](#in-pytest)
- [Reports](#reports): HTML, JSON, JUnit XML, `EvalReport`

## What is evaluation and why it matters

Evaluation is the measurement of your agent's behavior against criteria that matter to your application. The `10xgraph eval` command discovers evaluation files in your project, runs all test cases in a single async event loop, and produces machine-readable reports so you can track agent quality over time, gate merges on minimum pass rates, and identify regressions before they reach production.

Unlike unit tests (which verify isolated functions), evaluations score your entire agent graph end-to-end against realistic scenarios, criteria like correct tool usage or response accuracy, and can include LLM-based judges to assess semantic quality. Cases run sequentially unless you pass `--parallel`. The command generates both HTML dashboards and JSON results for CI tooling, and supports everything from quick local checks to comprehensive test suites with custom scoring rules.

## Prerequisites

Your project must have been initialized with `10xgraph init`. The standard project layout includes an `evals/` directory where evaluation files live. When you choose the **Production** setup during initialization, the directory structure and a sample evaluation file are generated for you.

If you created a project without the Production setup, create an `evals/` directory manually at the project root, next to `10xgraph.json`.

## Quick start

From the folder that contains `10xgraph.json`:

```bash
10xgraph eval
```

The CLI scans `evals/` for files matching `*_eval.py` or `eval_*.py`, collects every case from every file into a single pool, runs them all, and writes timestamped JSON and HTML reports to `eval_reports/`:

```
eval_reports/
  <eval-set-id>_20260513_142301.json
```

`EvalSetBuilder` assigns a random UUID as the eval set id, so that is what appears in the file name for a single set. When a run covers more than one eval set, the results are merged into one report named `combined_eval_<timestamp>`.

The JSON report is machine-readable for CI systems or custom analysis. After the run the command prints the HTML and JSON paths and opens the HTML report in your default browser. Pass `--no-open` to skip that; it is also skipped with `--no-report`, `-q`, `--format json` or `jsonl`, `--non-interactive`, when `CI` is set, and when stdout is not a terminal. The playground Evals page shows the summary pass rate, criterion scores, and per-case results, and can download a Markdown report. A progress display updates as cases complete.

## Running evaluations

### Run a specific file or directory

To evaluate only certain cases, pass a path:

```bash
# One file
10xgraph eval evals/weather_eval.py

# All files in a subdirectory
10xgraph eval evals/regression/
```

When a file is given, only that file runs. When a directory is given, all matching `*_eval.py` and `eval_*.py` files are discovered recursively. Results from several eval sets are merged into one combined report.

### Run in parallel

By default all cases run sequentially. For faster feedback on large suites, use `--parallel`:

```bash
10xgraph eval --parallel
10xgraph eval --parallel --max-concurrency 8
```

**How it works:** All cases from all files are collected into a flat pool before execution starts. A single asyncio event loop runs the entire pool under a concurrency semaphore capped at `--max-concurrency` (default 4). Cases complete out of order as they finish; this is expected and intentional.

The run ends with a summary line such as:

```
Results: 47/50 passed (94.0%)
```

You can enable parallel by default in `10xgraph.json` (see [Configure evaluation defaults](#configure-evaluation-defaults-in-10xgraphjson)).

### Reports and output

Every run produces one JSON file and one HTML file in `eval_reports/` (or a custom directory via `--output`):

| File | Format | Purpose |
| --- | --- | --- |
| `<eval-id>_<timestamp>.json` | JSON | Machine-readable results for CI tooling, dashboards, or programmatic analysis. Open it in the playground Evals page for review |

The progress display shows each case as `<file>::<case>` with its status and duration. The report file is written after all cases finish. To skip writing files and see only console output:

```bash
10xgraph eval --no-report
```

The HTML report opens automatically. To review the JSON report instead, open the playground, go to Evals, and choose Open report file (or drag the JSON file onto the page). Nothing is served by the API, so no server is needed for viewing. The page can also download a Markdown report.

### Exit codes and thresholds

The command exits with code 0 when the pass rate meets the gate and 1 otherwise. Without `--threshold` the gate is 100%, so only a run where every case passes exits 0. For CI this already gates merges on any regression.

```bash
10xgraph eval --threshold 0.8
```

`--threshold` sets the gate: the command exits 0 at 80% or more, and otherwise prints an error ("Pass rate ... is below threshold ...") and exits 1. The HTML report states the gate in its verdict. The threshold can also be set in `10xgraph.json` (see below).

### Custom output directory

```bash
10xgraph eval --output ci/reports
```

Reports are written to `ci/reports/` instead of the default `eval_reports/`.

## Configure evaluation defaults in 10xgraph.json

Add an `evaluation` block to `10xgraph.json` to set project-level defaults. CLI flags always take precedence over these settings.

```json
{
  "agent": "graph.agent:app",
  "evaluation": {
    "directory": "evals",
    "output_dir": "eval_reports",
    "threshold": 0.75,
    "parallel": false,
    "max_concurrency": 4
  }
}
```

| Field | Default | Description |
| --- | --- | --- |
| `directory` | `"evals"` | Directory scanned when no `TARGET` argument is given |
| `output_dir` | `"eval_reports"` | Directory where the JSON and HTML reports are written |
| `threshold` | (none) | Pass-rate gate: below it the command prints an error and exits 1. Without it the gate is 100% |
| `parallel` | `false` | Run all cases concurrently instead of sequentially |
| `max_concurrency` | `4` | Maximum cases running simultaneously when `parallel` is true |
| `open_report` | `true` | Open the HTML report in the browser when the run ends; `--open` / `--no-open` overrides it |

Report filenames always include a timestamp; there is no configuration setting for it.

### Enforce minimum quality in CI

```yaml
# .github/workflows/ci.yml
- name: Run evaluations
  run: 10xgraph eval --parallel
```

The step fails (exit code 1) whenever any case fails, which gates the merge.

## How criteria work and what the defaults are

Every evaluation case is scored against one or more criteria. A criterion is a rule that produces a pass/fail or a numeric score. The CLI applies default criteria when none are specified; you can override them per-file, globally, or use preset configurations.

### Default criteria (applied when no config is specified)

When an eval file has no `get_eval_config()` or `EVAL_CONFIG`, and no `confeval.py` is found, these built-in defaults apply:

| Criterion | Threshold | Purpose |
| --- | --- | --- |
| `tool_name_match` | 1.0 | Agent must call the correct tool (exact match required) |
| `rouge_match` | 0.5 | Agent response must have at least 50% token overlap with expected response (fast, no LLM) |
| `node_order` | 0.8 | Agent must visit graph nodes in the expected order (score of at least 0.8) |

These defaults are intentionally strict on tool correctness (1.0) but lenient on response content (0.5 ROUGE), because the order of tool calls often matters more than exact text matching. For applications where response wording must match precisely, you would override with stricter criteria.

## Eval file protocols

An eval file is any module matching `*_eval.py` or `eval_*.py`. The CLI auto-detects which protocol you are using. Each protocol suits different evaluation needs.

### `get_eval_set()`, standard fixed cases

The simplest protocol: define your test cases once, the CLI runs them repeatedly. You only provide the cases; the CLI loads the agent from `10xgraph.json`, applies criteria, and produces results.

```python
# evals/weather_eval.py
from tenxgraph.qa.evaluation import EvalSet, EvalSetBuilder

def get_eval_set() -> EvalSet:
    return (
        EvalSetBuilder(name="weather-regression")
        .add_tool_test(
            query="What is the weather in London?",
            tool_name="get_weather",
            tool_args={"location": "London"},
            expected_response="London",
            case_id="london_forecast",
        )
        .add_tool_test(
            query="What is the weather in Tokyo?",
            tool_name="get_weather",
            tool_args={"location": "Tokyo"},
            expected_response="Tokyo",
            case_id="tokyo_forecast",
        )
        .build()
    )
```

**When to use:** Regression suites with fixed inputs and known good outputs. Best for deterministic behavior like tool selection, API behavior, or structured data extraction.

### `get_eval_config()` or `EVAL_CONFIG`, per-file criteria

Override the criteria and thresholds for a specific file. The recommended approach is to use one of the preset configurations, which cover common patterns:

```python
from tenxgraph.qa.evaluation import EvalConfig, EvalSet, EvalSetBuilder
from tenxgraph.qa.evaluation.config.presets import EvalPresets

def get_eval_config() -> EvalConfig:
    return EvalPresets.tool_usage(threshold=0.6)

def get_eval_set() -> EvalSet:
    return (
        EvalSetBuilder(name="weather-regression")
        .add_tool_test(...)
        .build()
    )
```

Or as a constant instead of a function:

```python
from tenxgraph.qa.evaluation.config.presets import EvalPresets

EVAL_CONFIG = EvalPresets.tool_usage(threshold=0.6)
```

### Available EvalPresets

| Preset | Default threshold | What it checks |
| --- | --- | --- |
| `response_quality(threshold, use_llm_judge=True)` | 0.7 | LLM response match plus LLM judge on response quality |
| `tool_usage(threshold, strict=True, check_args=True)` | 1.0 | Tool name match plus trajectory match (exact order by default, arguments checked) |
| `conversation_flow(threshold)` | 0.8 | LLM response match plus in-order tool trajectory |
| `quick_check()` | 0.5 (fixed) | Fast ROUGE token overlap, no LLM cost, instant feedback |
| `comprehensive(threshold, use_llm_judge=True)` | 0.8 | Tool name match and trajectory (fixed 1.0), ROUGE, plus LLM judge, factual accuracy, hallucination and safety |
| `safety_check(threshold)` | 0.8 | Hallucination and safety criteria via LLM judge |

Presets that use an LLM judge accept an optional `judge_model` parameter (defaults to `"gemini-2.5-flash"`; `tool_usage` and `quick_check` use no judge):

```python
config = EvalPresets.response_quality(threshold=0.7, judge_model="gpt-4o")
```

You can combine multiple presets:

```python
from tenxgraph.qa.evaluation.config.presets import EvalPresets

def get_eval_config():
    return EvalPresets.combine(
        EvalPresets.tool_usage(threshold=0.7),
        EvalPresets.response_quality(threshold=0.6),
    )
```

### `confeval.py`, global evaluation config

Place a file named exactly `confeval.py` in your `evals/` directory (or the project root) to set a global default `EvalConfig` that applies to every eval file that does not define its own `get_eval_config()` or `EVAL_CONFIG`. If a file does provide its own config, that takes precedence.

The file must expose either a module-level `EVAL_CONFIG` variable or a callable `get_eval_config()` that returns an `EvalConfig`:

```python
# evals/confeval.py
from tenxgraph.qa.evaluation import CriteriaConfig, CriterionConfig, EvalConfig

EVAL_CONFIG = EvalConfig(
    criteria=CriteriaConfig(
        tool_name_match=CriterionConfig.tool_name_match(threshold=1.0),
        rouge_match=CriterionConfig.rouge_match(threshold=0.5),
        node_order=CriterionConfig.node_order(threshold=0.8),
    )
)
```

Or as a function:

```python
# confeval.py
from tenxgraph.qa.evaluation import CriteriaConfig, CriterionConfig, EvalConfig

def get_eval_config() -> EvalConfig:
    return EvalConfig(
        criteria=CriteriaConfig(
            tool_name_match=CriterionConfig.tool_name_match(threshold=1.0),
            rouge_match=CriterionConfig.rouge_match(threshold=0.5),
        )
    )
```

This is useful for enforcing consistent evaluation standards across many eval files without repeating the config in each one.

### Annotated functions `-> EvalSet`, multiple eval sets per file

Any module-level function with return type annotation `-> EvalSet` is auto-discovered as an eval set. This lets you organize multiple related eval sets in one file:

```python
from tenxgraph.qa.evaluation import EvalSet, EvalSetBuilder
from tenxgraph.qa.evaluation.config.presets import EvalPresets

def get_eval_config():
    return EvalPresets.tool_usage(threshold=0.6)

def weather_cases() -> EvalSet:
    return EvalSetBuilder(name="weather").add_tool_test(...).build()

def booking_cases() -> EvalSet:
    return EvalSetBuilder(name="booking").add_tool_test(...).build()
```

Both `weather_cases` and `booking_cases` are discovered and run, and their cases are merged into the report. A file that has `get_eval_set()` uses that instead of annotation discovery. A function annotated `-> EvalConfig` is also picked up as the file's config.

### `get_scenarios()` or `SCENARIOS`, user simulator (dynamic conversations)

Use this protocol when you want the LLM to drive a multi-turn conversation against your agent, rather than using fixed prompt/response pairs. The simulator generates contextual follow-up messages after each agent response, letting you test realistic conversation flows.

You define the scenarios; the CLI handles running the simulator, scoring goal achievement, and writing results:

```python
# evals/simulator_eval.py
from tenxgraph.qa.evaluation import ConversationScenario, UserSimulatorConfig

# Optional: configure simulator model and settings for this file.
# If omitted, defaults are used (gemini-2.5-flash, max 10 invocations, temperature 0.7).
SIMULATOR_CONFIG = UserSimulatorConfig(
    model="gemini/gemini-2.5-flash",
    max_invocations=8,
    temperature=0.7,
)

def get_scenarios() -> list[ConversationScenario]:
    return [
        ConversationScenario(
            scenario_id="weather_travel",
            description="User planning a trip wants weather and packing advice",
            starting_prompt="Hi! I'm planning a trip to Paris this weekend.",
            conversation_plan=(
                "1. Ask about current weather in Paris\n"
                "2. Ask whether to bring a jacket\n"
                "3. Ask about outdoor activity timing"
            ),
            goals=[
                "User receives weather information for Paris",
                "User gets clothing or packing advice",
                "User learns about outdoor activity timing",
            ],
            max_turns=8,
        ),
        ConversationScenario(
            scenario_id="flight_booking",
            description="User wants help finding a flight",
            starting_prompt="I need to fly from London to New York next Friday.",
            goals=[
                "User receives flight options",
                "User gets pricing information",
            ],
            max_turns=10,
        ),
    ]
```

**How it works:**

1. The CLI detects `get_scenarios()` or a `SCENARIOS` constant and switches to simulator mode.
2. Each `ConversationScenario` becomes one eval case.
3. The simulator drives up to `max_turns` turns, generating contextual user messages after each agent response.
4. An LLM judge scores how many of the stated `goals` were achieved across the conversation.
5. Pass/fail and results appear in the report like regular eval cases.

**`ConversationScenario` fields:**

| Field | Required | Description |
| --- | --- | --- |
| `scenario_id` | Yes | Unique ID for the scenario (appears in reports) |
| `description` | No | Human-readable name shown in the report |
| `starting_prompt` | Yes | First user message to start the conversation |
| `conversation_plan` | No | Hints to the simulator about how to progress |
| `goals` | Yes | List of outcomes the user wants to achieve (scored by LLM judge) |
| `max_turns` | No | Maximum conversation turns (default: 10) |

**`SIMULATOR_CONFIG` fields:**

| Field | Default | Description |
| --- | --- | --- |
| `model` | `"gemini-2.5-flash"` | LLM used to generate user messages |
| `max_invocations` | `10` | Maximum turns per scenario |
| `temperature` | `0.7` | Temperature for user message generation |

**When to use:** Multi-turn conversations where the exact dialogue matters. Useful for customer support agents, question-answering over sessions, or any scenario where realistic back-and-forth is important.

## Config priority and precedence

When the same setting is configured in multiple places, this precedence applies (highest first):

```
Run settings (parallel, max concurrency, threshold, output directory):
1. CLI flags
2. 10xgraph.json "evaluation" section
3. Built-in defaults

Criteria (the 10xgraph.json "evaluation" section holds no criteria):
1. Per-file config   get_eval_config() / EVAL_CONFIG inside the eval file
2. confeval.py       get_eval_config() / EVAL_CONFIG (global fallback)
3. Built-in defaults (tool_name_match 1.0, rouge_match 0.5, node_order 0.8)
```

A CLI flag overrides `10xgraph.json` for run settings. For criteria, the eval file wins over `confeval.py`, which wins over the built-in defaults.

## Common scenarios and recipes

**Fast local check on a single file:**

```bash
10xgraph eval evals/weather_eval.py
```

Run one file sequentially, and write the JSON report; open it in the playground Evals page for inspection.

**Parallel run with 8 concurrent cases:**

```bash
10xgraph eval --parallel --max-concurrency 8
```

All cases run concurrently (up to 8 at a time) for faster feedback on large suites.

**Strict CI gate at 80% pass rate:**

In `10xgraph.json`:

```json
{
  "evaluation": {
    "threshold": 0.8,
    "parallel": true,
    "max_concurrency": 8
  }
}
```

Then in your CI:

```bash
10xgraph eval
```

The command prints an error when the pass rate is below 80% and exits with code 1 (it also exits 1 for any pass rate under 100%).

**Run only a regression suite in a subdirectory:**

```bash
10xgraph eval evals/regression/ --output reports/regression
```

All eval files under `evals/regression/` run, reports go to `reports/regression/`.

**Mix regular eval cases and user simulator in one run:**

```
evals/
  weather_eval.py        ← get_eval_set() protocol
  user_simulator_eval.py ← get_scenarios() protocol
```

```bash
10xgraph eval --parallel
```

Both files are discovered. Cases and scenarios are collected into the same flat pool and run concurrently. Results appear in a single merged report.

## Troubleshooting

**"Eval directory 'evals/' not found"**

The CLI cannot find your evaluation directory. Either:
- Create an `evals/` directory at the project root
- Pass the correct path: `10xgraph eval path/to/evals`
- Run `10xgraph init` and choose the Production setup to scaffold the standard layout

**"No eval cases found"**

Eval files were discovered but contained no test cases. Ensure:
- At least one file exposes `get_eval_set()`, `get_scenarios()`, `SCENARIOS`, or a function annotated `-> EvalSet`
- Files match `*_eval.py` or `eval_*.py` (rename if needed, or pass the file explicitly)

**"File skipped with warning"**

A file was found but does not expose any recognized entry point. Add `get_eval_set()` or `get_scenarios()` to the file.

**Exit code 1 although most cases pass**

The exit code is 1 whenever the pass rate is below 100%, including cases that errored. Check the summary line and the report in the playground Evals page for cases with status `error`.

**Simulator scenarios always fail**

Ensure:
- The agent is reachable (either `app` is exported in the eval file, or `"agent"` is set in `10xgraph.json`)
- Goals are specific enough for the LLM judge to verify. Vague goals like "have a conversation" will not score well
- `max_turns` is large enough for the agent to satisfy all goals (increase if needed)

**Different results on different runs**

Simulator scenarios and LLM-based criteria include randomness (temperature > 0). Exact reproducibility is not guaranteed. For deterministic evaluation, use `quick_check()` or fixed `get_eval_set()` cases only.

<a id="in-pytest"></a>

## Run evals in pytest

Embed agent evaluations into your pytest test suite to measure quality alongside your unit tests. Unlike unit tests, evaluations run real LLM calls and score your agent's responses and tool usage against expected outcomes. This section covers how to integrate the evaluation framework into pytest using decorators, standalone functions, and custom assertions.

### Prerequisites

You have already installed 10xGraph and pytest:

```bash
pip install pytest pytest-asyncio "10xgraph[google-genai]"
```

`tenxgraph.qa.evaluation` is built into 10xgraph, no extra package needed.

You have eval cases defined in an evalset file (`.evalset.json`) or as Python code. See [Building eval sets](/docs/testing/eval-sets) for how to structure cases and [Criteria reference](/docs/testing/criteria) for scoring rules. You also have a compiled graph ready for evaluation (see [Quick start](/docs/testing/evaluation) for setup examples).

### Quick start

The simplest way is to use the `@eval_test` decorator on an async test function that returns a `(graph, collector)` tuple:

```python
import pytest
from tenxgraph.qa.evaluation.testing import eval_test, create_eval_app

# Fixture that builds your graph once
@pytest.fixture(scope="session")
def eval_graph():
    from my_agents import build_weather_agent
    graph = build_weather_agent()
    app, collector = create_eval_app(graph)
    return app, collector

# Evaluation test
@eval_test("tests/fixtures/weather_agent.evalset.json")
async def test_weather_agent_quality(eval_graph):
    return eval_graph
```

Run it with pytest:

```bash
pytest test_evals.py::test_weather_agent_quality -v
```

With no `config`, `@eval_test` uses `EvalConfig.default()`: an exact tool trajectory match (threshold 1.0) plus an LLM response match (threshold 0.8), so a judge model API key must be available. Pass `config=EvalPresets.tool_usage()` or `EvalPresets.quick_check()` to change that. The decorator's default `threshold` is `1.0`, so every case must pass. It fails with details of which cases failed and why.

### Set up evaluation fixtures

Create a shared fixture that compiles your graph with evaluation instrumentation. This fixture wires in a `TrajectoryCollector` to capture the agent's execution trace, which the evaluator then scores.

```python
# conftest.py
import pytest
from tenxgraph.qa.evaluation.testing import create_eval_app

@pytest.fixture(scope="session")
def weather_agent_app():
    """Compile the weather agent for evaluation.
    
    The create_eval_app helper does the plumbing: it creates a
    TrajectoryCollector, wires in the callback manager, and compiles
    the graph. You only provide the uncompiled StateGraph.
    """
    from my_agents import build_weather_agent
    
    graph = build_weather_agent()  # Uncompiled StateGraph
    app, collector = create_eval_app(
        graph,
        capture_all_events=True,  # Capture all runtime events for detailed scoring
    )
    return app, collector
```

The fixture returns `(compiled_app, collector)`. The app is the compiled graph; the collector records every node execution and tool call. Pass both to your evaluation tests.

### Run evals with the @eval_test decorator

The `@eval_test` decorator wraps a test function, runs an entire eval set, and asserts that the overall pass rate meets a threshold. Point it at an evalset file:

```python
from tenxgraph.qa.evaluation.testing import eval_test

@eval_test(
    eval_file="tests/fixtures/weather_agent.evalset.json",
    threshold=0.9,  # Require 90% of cases to pass
)
async def test_weather_agent_regression(weather_agent_app):
    """Evaluate the weather agent against a regression suite."""
    return weather_agent_app
```

The test function receives the fixture and returns `(graph, collector)`. The decorator:

1. Runs every case in the eval file against your graph.
2. Scores each case using the criteria from `config` (or `EvalConfig.default()`).
3. Asserts that the pass rate is >= `threshold`.
4. On failure, prints which cases failed and why.

If the test fails:

```
AssertionError: Evaluation failed: 80.0% pass rate (threshold: 90.0%)
Failed cases:
  - weather_london: tool_trajectory_avg_score
  - booking_flight: response_match_score
```

#### Auto-detect eval files

If you omit `eval_file`, the decorator searches for a file named after your test:

```python
@eval_test(threshold=0.95)
async def test_booking_agent(booking_agent_app):
    # Searches for: tests/fixtures/booking_agent.evalset.json
    #              tests/eval/booking_agent.evalset.json
    #              eval/booking_agent.evalset.json
    return booking_agent_app
```

### Run evals with the standalone `run_eval` function

For tests that need more control, use `run_eval` to run an evaluation and capture the full report:

```python
from tenxgraph.qa.evaluation.testing import run_eval
from tenxgraph.qa.evaluation.config.presets import EvalPresets

async def test_agent_with_custom_checks(weather_agent_app):
    """Run evals and make custom assertions on the report."""
    app, collector = weather_agent_app
    
    # Run evaluation with a specific config
    config = EvalPresets.tool_usage(threshold=0.8)
    report = await run_eval(
        graph=app,
        collector=collector,
        eval_set_path="tests/fixtures/weather_agent.evalset.json",
        config=config,
        verbose=True,
    )
    
    # Make custom assertions
    assert report.summary.pass_rate >= 0.8
    assert len(report.failed_cases) <= 2
    print(f"Passed {len(report.passed_cases)} cases")
```

This approach gives you the full `EvalReport` object, so you can inspect and assert on:

- `report.summary.pass_rate`: overall pass rate (0.0 to 1.0)
- `report.summary.total_cases`: how many cases ran
- `report.passed_cases`: list of cases that passed
- `report.failed_cases`: list of cases that failed with error details
- `report.summary.criterion_stats`: per-criterion score breakdowns, keyed by criterion name

### Assert on specific criteria

Use `assert_criterion_passed` to verify that a single criterion met a minimum average score. The `criterion` argument is the criterion's reported name (for example `tool_name_match_score`, `rouge_match`, `tool_trajectory_avg_score`, `response_match_score`), and it must be enabled in the config you ran with, otherwise the helper raises "not found in report":

```python
from tenxgraph.qa.evaluation.config.presets import EvalPresets
from tenxgraph.qa.evaluation.testing import (
    run_eval,
    assert_criterion_passed,
    assert_eval_passed,
)

async def test_tool_selection_quality(weather_agent_app):
    """Ensure tool selection is accurate."""
    app, collector = weather_agent_app
    
    report = await run_eval(
        graph=app,
        collector=collector,
        eval_set_path="tests/fixtures/weather_agent.evalset.json",
        config=EvalPresets.comprehensive(use_llm_judge=False),
    )
    
    # At least 95% of cases must have passed overall
    assert_eval_passed(report, min_pass_rate=0.95)
    
    # Tool name accuracy must be high
    assert_criterion_passed(
        report,
        criterion="tool_name_match_score",
        min_score=0.98,  # Average score across all cases
    )
    
    # Response overlap must be good
    assert_criterion_passed(
        report,
        criterion="rouge_match",
        min_score=0.85,
    )
```

This pattern is useful when you care about specific aspects of agent quality and want to fail the test if a particular criterion degrades.

### Parametrize tests with individual eval cases

Use `parametrize_eval_cases` to run each eval case as a separate pytest test. This produces granular pass/fail reporting. Test ids are the case `eval_id` values. To run them in parallel you need a plugin such as pytest-xdist:

```python
from tenxgraph.qa.evaluation.testing import parametrize_eval_cases

@parametrize_eval_cases("tests/fixtures/weather_agent.evalset.json")
async def test_weather_agent_case(weather_agent_app, eval_case):
    """Test a single eval case."""
    from tenxgraph.qa.evaluation import AgentEvaluator
    from tenxgraph.qa.evaluation.config.presets import EvalPresets
    
    app, collector = weather_agent_app
    
    config = EvalPresets.tool_usage()
    evaluator = AgentEvaluator(app, collector, config=config)
    result = await evaluator.evaluate_case(eval_case)
    
    assert result.passed, f"Case failed: {', '.join(c.criterion for c in result.failed_criteria)}"
```

Running this test:

```bash
pytest test_evals.py::test_weather_agent_case -v
```

produces:

```
test_evals.py::test_weather_agent_case[weather_london] PASSED
test_evals.py::test_weather_agent_case[weather_tokyo] PASSED
test_evals.py::test_weather_agent_case[weather_paris] FAILED
```

Each case is a separate test item, so you can run a subset:

```bash
pytest test_evals.py::test_weather_agent_case[weather_london] -v
```

### Build eval sets programmatically

Instead of loading from a `.evalset.json` file, create eval sets in code using `create_simple_eval_set`:

```python
from tenxgraph.qa.evaluation.config.presets import EvalPresets
from tenxgraph.qa.evaluation.testing import create_simple_eval_set, run_eval

async def test_agent_with_inline_cases(weather_agent_app):
    """Run evals with cases defined inline."""
    app, collector = weather_agent_app
    
    # Create a simple eval set
    eval_set = create_simple_eval_set(
        eval_set_id="weather-quick-check",
        cases=[
            ("What is the weather in London?", "London", "weather_london"),
            ("Weather in Tokyo?", "Tokyo", "weather_tokyo"),
            ("Tell me about Paris weather.", "Paris", "weather_paris"),
        ],
    )
    
    # run_eval passes the EvalSet through to AgentEvaluator.evaluate, which
    # accepts either an EvalSet object or a path to a JSON file.
    report = await run_eval(
        graph=app,
        collector=collector,
        eval_set_path=eval_set,
        config=EvalPresets.quick_check(),
    )
    
    assert report.summary.pass_rate == 1.0
```

Each tuple is `(user_query, expected_response, case_name)`; case ids are generated as `case_0`, `case_1`, and so on. `quick_check()` scores response text with ROUGE overlap only (no LLM). Without a `config`, `EvalConfig.default()` applies (exact tool trajectory plus LLM response match), and these cases have no expected tools. For more control, build an `EvalSet` directly using the eval-sets API (see [Building eval sets](/docs/testing/eval-sets)).

### Common errors and fixes

#### "Eval file not found: auto-detected"

**Cause:** You used `@eval_test` without `eval_file`, and the decorator could not find a matching file.

**Fix:** Either provide the full path:

```python
@eval_test("tests/fixtures/my_agent.evalset.json")
async def test_my_agent(app_fixture):
    ...
```

Or place the eval file in one of the auto-detected locations:

```
tests/fixtures/{test_name}.evalset.json
tests/eval/{test_name}.evalset.json
eval/{test_name}.evalset.json
```

#### "eval_test decorated function must return (graph, collector) tuple"

**Cause:** Your test function returned something other than a tuple of two items.

**Fix:** Ensure you return exactly `(compiled_graph, collector)`:

```python
@eval_test("tests/fixtures/my_eval.evalset.json")
async def test_my_agent(my_fixture):
    # my_fixture should be (graph, collector)
    return my_fixture  # Correct

# Wrong:
async def test_my_agent(my_fixture):
    return my_fixture.graph  # Missing collector
```

#### "Evaluation failed: ... pass rate (threshold: ...)"

**Cause:** One or more eval cases failed to meet the criteria thresholds.

**Fix:** Inspect the failure details in the error message. It lists which cases failed and which criteria they missed. Then either:

- Improve the agent to pass those cases.
- Adjust the eval set expectations if they are wrong.
- Lower the `threshold` parameter temporarily for debugging.

Use `verbose=True` in `run_eval` to see detailed scoring for each case:

```python
report = await run_eval(
    ...,
    verbose=True,
)
```

### Next steps

- [Building eval sets](/docs/testing/eval-sets): structure eval cases, multi-turn scenarios, and custom expectations
- [Criteria reference](/docs/testing/criteria): scoring rules and thresholds for each criterion
- [How to run evaluations](#running-evaluations): CLI commands, parallel runs, and CI integration
- [Reports](#reports): HTML dashboards and JSON export for evals


## Reports

After every evaluation run, 10xGraph generates structured reports so you can understand what passed, what failed, and why. Reports are always generated by default, no flags required.

### Report types

| Format | File | Best for |
|---|---|---|
| HTML | `eval_reports/<id>_<timestamp>.html` | Human review, scorecard (written and opened by `10xgraph eval`; opt-in with `ReporterConfig(html=True)` in the library) |
| JSON | `eval_reports/<id>_<timestamp>.json` | Programmatic analysis, dashboards; the file `10xgraph eval` writes and the playground Evals page opens |
| JUnit XML | `eval_reports/<id>_<timestamp>_junit.xml` | CI systems (GitHub Actions test summary) |
| Console | stdout | Quick local feedback during development |

### HTML report

`10xgraph eval` writes a self-contained HTML scorecard next to the JSON report, and library code gets the same file with `ReporterConfig(html=True)`. It is one file with no external requests, so it opens offline from disk. From top to bottom:

- **Verdict**: "Gate passed" or "Gate failed", with the pass rate against the gate. The gate is the `--threshold` value (for example "the gate is 62%"). Without a threshold the gate is every case ("the gate requires every case to pass"), which matches the exit code of `10xgraph eval`. A report built outside the CLI has no recorded threshold and uses the same every-case wording.
- **Key numbers**: pass rate, average score (the mean of all criterion scores), latency per case and tokens, each with its change from the previous report.
- **Regression line**: cases that newly fail, newly pass, still fail, are new or were removed since the previous report.
- **Scorecard matrix**: one row per case, one column per criterion. Each cell shows a mark and the score: a check for a pass, a half circle for a pass within 0.10 of the threshold, a cross for a fail, a dash when the criterion did not run. A corner mark flags cells that changed since the previous report. Filter by status, search cases, and sort by failures, lowest score, slowest, most tokens or changed first.
- **Case drawer**: click a row (or press Enter on it) to see the input, expected and actual output or the simulation conversation, each criterion's score against its threshold with the judge's reasoning, tool calls, node order, trajectory and tokens. Use the arrow buttons or the down and up keys to move between cases and Esc to close. The URL fragment is the case id, so `report.html#london_weather` opens that case.
- **Run over run, cost and latency, run details**: per-criterion score bars against the previous report, per-case duration and token bars, and collapsed token, criteria-per-file and configuration tables.

The page has light and dark themes (a toggle in the header), a phone layout and a print layout.

#### Comparison with the previous report

The report finds its own baseline: the most recent earlier JSON report with the same eval set id in the folder the HTML file is written to. The JSON file written by the current run is never used. If there is none, the page says so and shows no deltas. Keep the JSON reports in the same folder (the default `eval_reports/` does this) to get comparisons. Durations recorded as 0.0s in older simulation reports cannot be compared, so the latency delta is shown as not comparable in that case.

Report content (model output, user input, tool results) is treated as untrusted: it is embedded as data, rendered as text, and a Content-Security-Policy in the file blocks scripts that do not come from the report itself.

Open it manually:

```bash
open eval_reports/weather-agent-regression_20260519_142301.html
```

### JSON report

The JSON report contains every piece of data from the run in a machine-readable format. `10xgraph eval` writes it next to the HTML report. To view it in the playground: Evals > Open report file (file picker or drag and drop). The page can also download a Markdown report. You can consume it in post-processing scripts, ingest it into a metrics dashboard, or archive it for trend analysis.

Structure (simplified):

```json
{
  "eval_set_id": "weather-agent",
  "eval_set_name": "Weather Agent Regression",
  "summary": {
    "total_cases": 5,
    "passed_cases": 4,
    "failed_cases": 1,
    "error_cases": 0,
    "pass_rate": 0.8,
    "criterion_stats": {
      "tool_trajectory_avg_score": {
        "total": 5, "passed": 5, "failed": 0,
        "avg_score": 1.0, "pass_rate": 1.0
      },
      "rouge_match": {
        "total": 5, "passed": 4, "failed": 1,
        "avg_score": 0.72, "pass_rate": 0.8
      }
    }
  },
  "results": [
    {
      "eval_id": "london_weather",
      "name": "London weather",
      "passed": true,
      "criterion_results": [
        {"criterion": "tool_trajectory_avg_score", "score": 1.0, "passed": true, "threshold": 1.0},
        {"criterion": "rouge_match", "score": 0.65, "passed": true, "threshold": 0.5}
      ],
      "actual_response": "The weather in London is sunny.",
      "actual_tool_calls": [{"name": "get_weather", "args": {"location": "London"}}]
    }
  ]
}
```

Note that `criterion_results` is a **list**, and per-criterion aggregates live under `summary.criterion_stats` keyed by criterion name.

### JUnit XML report

JUnit XML output lets CI systems (GitHub Actions, Jenkins, GitLab CI) display eval results as structured test results, with pass/fail summaries, per-case details, and failure messages in the test tab.

Enable it via `ReporterConfig`:

```python
from tenxgraph.qa.evaluation import ReporterConfig, ReporterManager

manager = ReporterManager(
    ReporterConfig(
        output_dir="eval_reports",
        junit_xml=True,
        html=True,
        json_report=True,
    )
)
manager.run_all(report)
```

The `10xgraph eval` command always writes only HTML and JSON (console off, JUnit not available as a flag). To get JUnit XML in CI, run your evaluation from a Python script or pytest and use `ReporterManager` as above. The file is written as `<id>_<timestamp>_junit.xml`.

GitHub Actions example that publishes JUnit XML produced by such a script:

```yaml
- name: Run evaluations
  run: python run_evals.py

- name: Publish eval results
  uses: EnricoMi/publish-unit-test-result-action@v2
  if: always()
  with:
    files: eval_reports/*.xml
```

### EvalReport object

When running programmatically, `AgentEvaluator.evaluate()` returns an `EvalReport`:

```python
from tenxgraph.qa.evaluation import AgentEvaluator, EvalPresets

evaluator = AgentEvaluator(app, collector, config=EvalPresets.tool_usage())
report = await evaluator.evaluate(eval_set)
```

#### Summary

```python
summary = report.summary

summary.total_cases            # int, total number of cases
summary.passed_cases           # int, cases where all criteria passed
summary.failed_cases           # int, cases that failed a criterion without erroring
summary.error_cases            # int, cases that raised during the run
summary.pass_rate              # float 0.0-1.0
summary.criterion_stats        # dict[str, dict], per-criterion aggregates
summary.total_duration_seconds # float
summary.total_token_usage      # TokenUsage, agent + judge tokens
```

Each entry in `criterion_stats` is keyed by the criterion's reported name and holds `total`, `passed`, `failed`, `avg_score` and `pass_rate`:

```python
for name, stats in report.summary.criterion_stats.items():
    print(f"{name}: avg {stats['avg_score']:.2f}, {stats['passed']}/{stats['total']} passed")
```

The counting invariant is `total_cases == passed_cases + failed_cases + error_cases`, an errored case is counted in `error_cases`, never also in `failed_cases`.

#### Per-case results

`criterion_results` is a list of `CriterionResult` objects, not a dict:

```python
for result in report.results:
    print(result.eval_id, "PASS" if result.passed else "FAIL")

    for cr in result.criterion_results:
        print(f"  {cr.criterion}: {cr.score:.2f} ({'PASS' if cr.passed else 'FAIL'})")

    # Look one up by name
    traj = result.get_criterion_result("tool_trajectory_avg_score")
```

`result.failed_criteria` and `result.passed_criteria` are ready-made filters over the same list.

#### Print to console

```python
from tenxgraph.qa.evaluation import print_report

print_report(report, verbose=False, use_color=True)
```

`report.format_summary()` returns the same kind of overview as a plain string if you would rather log it than print it.

### ReporterConfig reference

`ReporterConfig` controls all automatic reporting. Pass it to `ReporterManager` when generating reports manually.

```python
from tenxgraph.qa.evaluation import ReporterConfig

config = ReporterConfig(
    enabled=True,
    output_dir="eval_reports",
    console=True,
    json_report=True,
    html=True,
    junit_xml=False,
    verbose=True,
    include_details=True,
    include_trajectory=True,
    include_node_responses=True,
    include_actual_response=True,
    include_tool_call_details=True,
    timestamp_files=True,
)
```

| Field | Default | Description |
|---|---|---|
| `enabled` | `True` | Master switch, when `False`, no reporters run |
| `output_dir` | `eval_reports` | Directory for generated files |
| `console` | `True` | Print summary to stdout |
| `json_report` | `True` | Write JSON file |
| `html` | `True` | Write HTML file |
| `junit_xml` | `False` | Write JUnit XML file |
| `verbose` | `True` | Show all cases; when `False`, show only failures |
| `include_details` | `True` | Include per-criterion details in file reports |
| `include_trajectory` | `True` | Include tool call trajectory in JSON |
| `include_node_responses` | `True` | Include per-node intermediate data |
| `include_actual_response` | `True` | Include the agent's final response |
| `include_tool_call_details` | `True` | Include tool arguments and results |
| `timestamp_files` | `True` | Append a timestamp and an 8-character unique suffix so runs do not overwrite each other |

### Running reporters manually

```python
from tenxgraph.qa.evaluation import ReporterManager, ReporterConfig

manager = ReporterManager(
    ReporterConfig(
        output_dir="my_reports",
        html=True,
        json_report=True,
        console=False,
        timestamp_files=True,
    )
)

output = manager.run_all(report)

if output.html_path:
    print(f"HTML: {output.html_path}")
if output.json_path:
    print(f"JSON: {output.json_path}")
if output.has_errors:
    for name, err in output.errors:
        print(f"Reporter error [{name}]: {err}")
```

### Combined reports from multiple eval files

When `10xgraph eval` produces more than one eval set (for example from several eval files), the results are merged into a single combined report with `eval_set_id="combined_eval"`. If there is only one eval set, its own id is used.

If you run multiple files manually, merge them the same way:

```python
from tenxgraph.qa.evaluation import EvalReport

merged = EvalReport.create(
    eval_set_id="combined",
    results=[*report_a.results, *report_b.results],
    eval_set_name="Combined Evaluation",
)
```

`EvalReport.create()` recomputes `summary` from the results you pass in.

### Interpreting results

#### Pass rate

A case passes only when **all enabled criteria** meet their thresholds. The pass rate is `passed_cases / total_cases`.

- `1.0` (100%): every criterion passed for every case
- `< 1.0`: at least one case has at least one criterion below threshold

The `10xgraph eval` CLI exits with code `0` when the pass rate meets the gate and `1` otherwise. Without `--threshold` the gate is `1.0`, so only a clean run passes. With `--threshold 0.8`, a run at 80% or more exits `0`. The gate is recorded in the report metadata as `pass_rate_threshold`, with `pass_rate_threshold_source` set to `threshold` or `default`, and the HTML report shows it in its verdict.

#### Diagnosing failures

1. Open the JSON report in the playground Evals page (or the HTML report that `10xgraph eval` opens) and look at the matrix for the crosses and half circles, then open the case.
2. Find which criterion scored lowest.
3. If it is a trajectory criterion, the trajectory section shows which tool calls were expected vs actual.
4. If it is an LLM criterion, the detail section shows the judge's reasoning (when `include_details=True`).
5. Adjust the eval set (add missing tool expectations), tighten the prompt, or revise the threshold.

### Next steps

- [Eval sets](/docs/testing/eval-sets): defining test cases
- [Criteria reference](/docs/testing/criteria): understanding each score
- [Presets](/docs/testing/evaluation#presets): choosing the right config
- [How to run evaluations](#running-evaluations): CLI reference
