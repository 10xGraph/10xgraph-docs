---
title: Evaluation
seoTitle: "Evaluation API reference (Python)"
description: "Score a 10xGraph agent with EvalSet, EvalConfig and AgentEvaluator, every criterion class, and the pytest helpers, batch runners and reporters of the harness."
section: "Reference"
group: "Python library"
order: 270
label: Evaluation
updated: "2026-12-23"
---

The evaluation API scores an agent against labelled datasets. You build an `EvalSet`, choose criteria in an `EvalConfig` or `EvalPresets`, run `AgentEvaluator` on a graph paired with a `TrajectoryCollector`, and read an `EvalReport`. Simulators add LLM-driven users. This page lists every class and signature.

For an end-to-end walkthrough, see [Evaluation](/docs/testing/evaluation).

Two sections at the end of this page give the details:

- [Evaluation criteria](#criteria) covers every criterion class, its constructor and its scoring behaviour.
- [Evaluation harness](#harness) covers `EvaluationRunner`, `ReporterManager`, and the pytest helpers.

## On this page

- [Import paths](#import-paths)
- [Wiring a run](#wiring-a-run)
- [`EvalCase`](#evalcase)
- [`ToolCall`](#toolcall)
- [`TrajectoryStep`](#trajectorystep)
- [`EvalSet`](#evalset)
- [`EvalConfig`](#evalconfig)
- [`EvalPresets`](#evalpresets)
- [`EvalSetBuilder`](#evalsetbuilder)
- [`UserSimulator`](#usersimulator)
- [`BatchSimulator`](#batchsimulator)
- [`MatchType`](#matchtype)
- [`Rubric`](#rubric)
- [`TrajectoryCollector`](#trajectorycollector)
- [`AgentEvaluator`](#agentevaluator)
- [Result types](#result-types)
- [Reporters](#reporters)
- [`DEFAULT_JUDGE_MODEL`](#default_judge_model)
- [Evaluation criteria](#criteria)
- [Evaluation harness](#harness)

## Import paths

```python
from tenxgraph.qa.evaluation import (
    AgentEvaluator,
    EvalConfig,
    EvalPresets,
    CriteriaConfig,
    CriterionConfig,
    MatchType,
    Rubric,
    EvalSet,
    EvalSetBuilder,
    EvalCase,
    Invocation,
    MessageContent,
    SessionInput,
    ToolCall,
    TrajectoryStep,
    StepType,
    EvalReport,
    EvalCaseResult,
    CriterionResult,
    TrajectoryCollector,
    make_trajectory_callback,
    create_eval_app,
    UserSimulator,
    UserSimulatorConfig,
    BatchSimulator,
    ConversationScenario,
    SimulationResult,
)
```

Everything above is also re-exported from `tenxgraph.qa`.

---

## Wiring a run

Evaluation needs two objects: a **compiled** graph and the `TrajectoryCollector`
whose callback manager that graph was compiled with. Without that pairing the
collector sees no events and every trajectory criterion scores zero.

The short way:

```python
from tenxgraph.qa.evaluation import AgentEvaluator, create_eval_app

app, collector = create_eval_app(build_my_graph())   # uncompiled StateGraph in
evaluator = AgentEvaluator(app, collector)
```

The explicit way, when you need to control compilation yourself:

```python
from tenxgraph.qa.evaluation import TrajectoryCollector, make_trajectory_callback

collector = TrajectoryCollector(capture_all_events=True)
_, callback_mgr = make_trajectory_callback(collector, config={"thread_id": "eval-1"})

app = my_state_graph.compile(callback_manager=callback_mgr)
```

`make_trajectory_callback()` returns a **tuple** `(collector, callback_manager)`. Pass the second element to `compile()`.

---

## `EvalCase`

A single labelled test case. Fields:

| Field | Type | Default | Description |
|---|---|---|---|
| `eval_id` | `str` | random UUID | Unique ID for this case. |
| `name` | `str` | `""` | Label shown in reports. |
| `description` | `str` | `""` | Longer description. |
| `conversation` | `list[Invocation]` | `[]` | One entry per turn. Expected tools, node order and responses live here. |
| `session_input` | `SessionInput` | default instance | `app_name`, `user_id` (`"test_user"`), `state`, `config`. `config` is merged into the run config. |
| `tags` | `list[str]` | `[]` | Used by `EvalSet.filter_by_tags()`. |
| `metadata` | `dict[str, Any]` | `{}` | Free-form. `HallucinationCriterion` reads `metadata["context"]`; `FactualAccuracyCriterion` reads `metadata["reference_facts"]`. |

There is no `expected_response` or `expected_tools` attribute on `EvalCase` itself. Those are constructor arguments of the factory methods, stored on the `Invocation` objects inside `conversation`.

### `EvalCase.single_turn`

```python
from tenxgraph.qa.evaluation import EvalCase, ToolCall

case = EvalCase.single_turn(
    eval_id="weather-paris-001",
    user_query="What is the weather in Paris today?",
    expected_response="It is sunny in Paris.",
    expected_tools=[ToolCall(name="get_weather", args={"location": "Paris"})],
    expected_node_order=["MAIN", "TOOL", "MAIN"],
    name="Paris weather",
)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `eval_id` | `str` | required | Unique ID for this case. |
| `user_query` | `str` | required | Input message from the user. |
| `expected_response` | `str \| None` | `None` | Expected final response. `None` means response criteria skip the case. |
| `expected_tools` | `list[ToolCall] \| None` | `None` | Expected tool calls. `ToolCall` objects, not plain strings. |
| `expected_node_order` | `list[str] \| None` | `None` | Expected node visit sequence. |
| `name` | `str` | `""` | Label shown in reports. |
| `description` | `str` | `""` | Longer description. |

### `EvalCase.multi_turn`

```python
case = EvalCase.multi_turn(
    eval_id="multi-turn-001",
    conversation=[
        ("Hello", "Hi"),
        ("What can you do?", "I can answer questions"),
        ("Tell me about Python", "Python is a programming language"),
    ],
    expected_tools=[ToolCall(name="search_docs")],
)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `eval_id` | `str` | required | Unique ID for this case. |
| `conversation` | `list[tuple[str, str]]` | required | `(user_query, expected_response)` per turn. |
| `expected_tools` | `list[ToolCall] \| None` | `None` | Attached to the **first** invocation only. |
| `name` | `str` | `""` | Label shown in reports. |
| `description` | `str` | `""` | Longer description. |

The evaluator feeds the agent one user message per turn and accumulates tool calls,
node visits and messages across all turns. Criteria then score the accumulated
execution once, not per turn.

### `Invocation`

One turn inside `EvalCase.conversation`.

| Field | Type | Default | Description |
|---|---|---|---|
| `invocation_id` | `str` | random UUID | Turn identifier. |
| `user_content` | `MessageContent` | required | The user message for this turn. |
| `expected_tool_trajectory` | `list[ToolCall]` | `[]` | Tools expected during this turn. |
| `expected_node_order` | `list[str]` | `[]` | Node sequence expected during this turn. |
| `expected_intermediate_responses` | `list[MessageContent]` | `[]` | Reserved for intermediate output. |
| `expected_final_response` | `MessageContent \| None` | `None` | Expected reply for this turn. |

`Invocation.simple(user_query, expected_response=None, expected_tools=None, expected_node_order=None)`
builds one without touching `MessageContent` directly.

---

## `ToolCall`

Represents an expected or actual tool invocation.

```python
from tenxgraph.qa.evaluation import ToolCall

tc = ToolCall(
    name="get_weather",
    args={"location": "Paris", "units": "celsius"},
    call_id=None,   # optional
    result=None,    # populated on actual calls
)
```

### `ToolCall.matches`

```python
tc.matches(other, check_args=True, check_call_id=False)  # -> bool
```

Compares against another `ToolCall`. Names must always be equal. Arguments are only
compared when `check_args=True` **and** the expected call defines non-empty `args`. An expected `ToolCall` with `args={}` accepts any arguments. Trajectory criteria call this with `check_call_id=False`.

---

## `TrajectoryStep`

A recorded step in the execution trajectory.

| Field | Type | Default |
|---|---|---|
| `step_type` | `StepType` | required |
| `name` | `str` | required |
| `args` | `dict[str, Any]` | `{}` |
| `timestamp` | `float \| None` | `None` |
| `metadata` | `dict[str, Any]` | `{}` |

```python
from tenxgraph.qa.evaluation import TrajectoryStep

node_step = TrajectoryStep.node("RESEARCH_NODE")
tool_step = TrajectoryStep.tool("search", args={"query": "AI trends"})
```

Both factories take the step name as a plain string and accept extra keyword
arguments, which are stored in `metadata`.

### `StepType`

| Value | Description |
|---|---|
| `StepType.NODE` | A graph node was entered. |
| `StepType.TOOL` | A tool was called. |
| `StepType.MESSAGE` | A message step. |
| `StepType.CONDITIONAL` | A conditional-edge step. |

---

## `EvalSet`

A collection of `EvalCase` objects.

| Field | Type | Default |
|---|---|---|
| `eval_set_id` | `str` | random UUID |
| `name` | `str` | `""` |
| `description` | `str` | `""` |
| `eval_cases` | `list[EvalCase]` | `[]` |
| `metadata` | `dict[str, Any]` | `{}` |

```python
from tenxgraph.qa.evaluation import EvalSet

eval_set = EvalSet(eval_set_id="capitals", name="Capitals", eval_cases=[case1, case2])
```

| Method | Description |
|---|---|
| `EvalSet.from_file(path)` | Classmethod. Load from a JSON file matching the `EvalSet` schema. |
| `to_file(path)` / `save(path)` | Write to a JSON file. |
| `add_case(case)` | Append a case. |
| `get_case(eval_id)` | Look up a case, or `None`. |
| `filter_by_tags(tags)` | Cases carrying **all** of the given tags. |
| `len(eval_set)` / iteration | Case count / iterate over cases. |

The on-disk format is a single JSON object, not JSONL. `EvalSetBuilder` offers a fluent way to construct one (see [Building eval sets](/docs/testing/eval-sets)).

---

## `EvalConfig`

Holds the criteria to apply during evaluation, plus run-level settings.

| Field | Type | Default | Description |
|---|---|---|---|
| `criteria` | `CriteriaConfig` | empty `CriteriaConfig()` | Which criteria run. |
| `user_simulator_config` | `UserSimulatorConfig \| None` | `None` | Simulator settings. |
| `parallel` | `bool` | `False` | Run cases concurrently. |
| `max_concurrency` | `int` | `4` | Concurrency cap. |
| `timeout` | `float` | `300.0` | Seconds per case. On overrun the case is cancelled and fails with "Evaluation timed out after {timeout}s". |
| `verbose` | `bool` | `False` | Verbose logging. |
| `mock_mode` | `bool` | `False` | Deprecated, no effect, removed in 2.0. Setting it to `True` emits a `DeprecationWarning`. |
| `reporter` | `ReporterConfig` | default instance | Automatic report generation. |

`criteria` is a **typed model**, not a free-form dict. `CriteriaConfig` forbids
unknown fields, so each criterion goes in its own named slot:

```python
from tenxgraph.qa.evaluation import (
    CriteriaConfig,
    CriterionConfig,
    EvalConfig,
    MatchType,
)

config = EvalConfig(
    criteria=CriteriaConfig(
        tool_name_match=CriterionConfig.tool_name_match(threshold=1.0),
        trajectory=CriterionConfig.trajectory(match_type=MatchType.IN_ORDER),
        llm_judge=CriterionConfig.llm_judge(),
    ),
    parallel=True,
    max_concurrency=4,
)
```

### `CriteriaConfig` fields

Every field is `CriterionConfig | None`, defaulting to `None` (criterion off).

| Field | Criterion class | Reported as |
|---|---|---|
| `tool_name_match` | `ToolNameMatchCriterion` | `tool_name_match_score` |
| `trajectory` | `TrajectoryMatchCriterion` | `tool_trajectory_avg_score` |
| `node_order` | `NodeOrderMatchCriterion` | `node_order_score` |
| `response_match` | `ResponseMatchCriterion` | `response_match_score` |
| `rouge_match` | `RougeMatchCriterion` | `rouge_match` |
| `contains_keywords` | `ContainsKeywordsCriterion` | `contains_keywords` |
| `llm_judge` | `LLMJudgeCriterion` | `final_response_match_v2` |
| `rubric_based` | `RubricBasedCriterion` | `rubric_based_final_response_quality_v1` |
| `factual_accuracy` | `FactualAccuracyCriterion` | `factual_accuracy_v1` |
| `hallucination` | `HallucinationCriterion` | `hallucinations_v1` |
| `safety` | `SafetyCriterion` | `safety_v1` |
| `simulation_goals` | `SimulationGoalsCriterion` | `simulation_goals` |

The "reported as" column is the criterion's `name`, the key you will see in `EvalSummary.criterion_stats` and in `CriterionResult.criterion`.

### Built-in configurations

| Classmethod | Criteria enabled |
|---|---|
| `EvalConfig.default()` | `trajectory` (EXACT, threshold 1.0) + `response_match` (LLM, threshold 0.8) |
| `EvalConfig.strict()` | `trajectory` (EXACT, `check_args=True`, 1.0) + `response_match` (0.9) + `llm_judge` (0.9, 5 samples) |
| `EvalConfig.relaxed()` | `trajectory` (IN_ORDER, `check_args=False`, 0.8) + `response_match` (0.6) |

### Methods

| Method | Description |
|---|---|
| `EvalConfig.from_file(path)` | Classmethod. Load config from JSON. |
| `to_file(path)` | Write config to JSON. |
| `get_criterion_config(name)` | Fetch a `CriterionConfig` by `CriteriaConfig` field name. |
| `enable_criterion(name, config=None)` | Enable by field name. Raises `ValueError` for unknown names. |
| `disable_criterion(name)` | Set `enabled=False` on that criterion. |
| `with_rubrics(rubrics)` | Return a deep copy with `rubric_based` configured. |

`CriterionConfig` fields and factory methods are documented in
[Criteria](/docs/testing/criteria); the criterion
classes themselves in [Evaluation criteria](#criteria).

---

## `EvalPresets`

Ready-made evaluation configurations for common scenarios.

```python
from tenxgraph.qa.evaluation import EvalPresets

config = EvalPresets.response_quality(judge_model="gpt-4o")
config = EvalPresets.tool_usage(strict=True)
config = EvalPresets.comprehensive()
```

| Classmethod | Returns | Description |
|---|---|---|
| `response_quality(threshold=0.7, use_llm_judge=True, judge_model=DEFAULT_JUDGE_MODEL)` | `EvalConfig` | LLM-as-judge scoring focused on response quality. |
| `tool_usage(threshold=1.0, strict=True, check_args=True)` | `EvalConfig` | Validates correct tool calls and arguments. `strict=True` requires exact matches (EXACT); `False` allows extras (IN_ORDER). |
| `conversation_flow(threshold=0.8, judge_model=DEFAULT_JUDGE_MODEL)` | `EvalConfig` | Tests multi-turn conversations with response quality and trajectory matching. |
| `quick_check()` | `EvalConfig` | Fast sanity check using ROUGE-1 token overlap (no LLM calls). Switch to `response_quality()` for semantic accuracy. |
| `comprehensive(threshold=0.8, use_llm_judge=True, judge_model=DEFAULT_JUDGE_MODEL)` | `EvalConfig` | All criteria: tool names, trajectory, ROUGE, LLM judge, factual accuracy, hallucination, safety. |
| `safety_check(threshold=0.8, judge_model=DEFAULT_JUDGE_MODEL)` | `EvalConfig` | Focused on safety and hallucination detection. |
| `combine(*configs)` | `EvalConfig` | Merge multiple presets into one. Later criteria override earlier ones. |
| `custom(response_threshold=None, tool_threshold=None, llm_judge_threshold=None, tool_match_type=MatchType.IN_ORDER, check_tool_args=True, hallucination_threshold=None, safety_threshold=None, factual_accuracy_threshold=None, judge_model=DEFAULT_JUDGE_MODEL)` | `EvalConfig` | Enable only the criteria whose threshold you pass. |

---

## `EvalSetBuilder`

Fluent builder for creating eval sets in code.

```python
from tenxgraph.qa.evaluation import EvalSetBuilder

eval_set = (
    EvalSetBuilder("my_tests")
    .add_case("What is 2+2?", "4")
    .add_case(
        "Get the weather",
        "It is sunny",
        expected_tools=["get_weather"],
    )
    .add_multi_turn([
        ("Hello", "Hi"),
        ("How are you?", "I'm good"),
    ])
    .build()
)

eval_set.save("my_tests.json")
```

| Method | Parameters | Returns | Description |
|---|---|---|---|
| `__init__` | `name: str = "eval_set"` | `EvalSetBuilder` | Create a builder with a given set name. |
| `add_case` | `query: str, expected: str, case_id: str = None, expected_tools: list[str \| ToolCall] = None, expected_node_order: list[str] = None, name: str = "", description: str = ""` | `self` | Add a single-turn test case. |
| `add_multi_turn` | `conversation: list[tuple[str, str]], case_id: str = None, expected_tools: list[str \| ToolCall] = None, name: str = "", description: str = ""` | `self` | Add a multi-turn conversation. |
| `add_tool_test` | `query: str, tool_name: str, tool_args: dict = None, expected_response: str = None, case_id: str = None` | `self` | Add a single test focused on one tool call. |
| `build` | none | `EvalSet` | Build and return the final EvalSet. |
| `save` | `path: str` | `EvalSet` | Build and save to a JSON file. |
| `from_conversations` | classmethod `(conversations: list[dict[str, str]], name: str = "conversation_tests")` | `EvalSet` | Build from dicts with `user` and `assistant` keys. |
| `from_file` | classmethod `(path: str)` | `EvalSetBuilder` | Load an existing eval set JSON to extend it. |
| `quick` | classmethod `(*test_pairs: tuple[str, str])` | `EvalSet` | Build a set from `(query, expected)` pairs. |

---

## `UserSimulator`

`UserSimulator` uses an LLM to play the user, so you can test an agent with dynamic conversations instead of fixed prompts. Call `run()` with a compiled graph and a `ConversationScenario`. It returns a `SimulationResult`. For where simulation fits in a test plan, see [Evaluation](/docs/testing/evaluation).

```python
import asyncio

from tenxgraph.qa.evaluation import ConversationScenario, UserSimulator


async def check_weather_flow(graph) -> None:
    # `graph` is a compiled agent graph (for example the `app` from create_eval_app)
    simulator = UserSimulator(model="gemini/gemini-2.5-flash", temperature=0.7)

    scenario = ConversationScenario(
        scenario_id="weather_lookup",
        description="User wants the weather for travel planning",
        starting_prompt="I'm planning a trip to New York next week",
        goals=["Get weather info"],
        max_turns=5,
    )

    result = await simulator.run(graph, scenario)
    print(result.completed, result.goals_achieved)
    for turn in result.conversation:
        print(turn["role"], turn["content"])


# asyncio.run(check_weather_flow(app))
```

### `UserSimulator` constructor

| Parameter | Type | Default | Description |
|---|---|---|---|
| `model` | `str` | `"gemini/gemini-2.5-flash"` | Model that generates the simulated user's messages. |
| `temperature` | `float` | `0.7` | Sampling temperature for user messages. |
| `max_turns` | `int` | `10` | Default turn limit, used when the scenario's `max_turns` is falsy. |
| `config` | `UserSimulatorConfig \| None` | `None` | When given, `model`, `temperature`, `max_turns` (from `max_invocations`) and `api_style` are taken from it. |
| `criteria` | `list[BaseCriterion] \| None` | `None` | Criteria (for example `SimulationGoalsCriterion`) run after the simulation to score it. |
| `api_style` | `str` | `"responses"` | OpenAI API style: `"responses"` or `"chat"` for legacy or third-party models. |

### `UserSimulator.run`

```python
async def run(
    graph: CompiledGraph,
    scenario: ConversationScenario,
    config: dict[str, Any] | None = None,
) -> SimulationResult
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `graph` | `CompiledGraph` | required | The compiled agent graph to test. |
| `scenario` | `ConversationScenario` | required | The scenario to simulate. |
| `config` | `dict \| None` | `None` | Config passed to each graph call. A `thread_id` is generated per run when you do not set one, so runs do not share checkpointer state. |

If `scenario.starting_prompt` is empty, the simulator generates the opening message. Each turn sends the full conversation history to the graph. If the agent raises, the run ends and the result carries the error.

### `ConversationScenario`

A scenario describes who the simulated user is and what they want.

| Field | Type | Default | Description |
|---|---|---|---|
| `scenario_id` | `str` | `""` | Identifier, also used to build the per-run `thread_id`. |
| `description` | `str` | `""` | Description of the overall scenario. |
| `starting_prompt` | `str` | `""` | First user message. Generated when empty. |
| `conversation_plan` | `str` | `""` | High-level plan of how the conversation should flow. |
| `goals` | `list[str]` | `[]` | Goals the user wants to achieve. |
| `max_turns` | `int` | `10` | Maximum conversation turns. |
| `metadata` | `dict[str, Any]` | `{}` | Free-form data. |
| `config` | `dict[str, Any]` | `{}` | Run config for this conversation, merged into the simulator's run config. An explicit `config=` passed to `UserSimulator.run` wins. Example: `{"user": {"user_id": "u1"}}`. |

### `SimulationResult`

| Attribute | Type | Description |
|---|---|---|
| `scenario_id` | `str` | ID of the scenario that was run. |
| `turns` | `int` | Number of turns executed. |
| `conversation` | `list[dict[str, str]]` | Messages as `{"role": ..., "content": ...}` dicts. |
| `goals_achieved` | `list[str]` | Goals judged as achieved. |
| `completed` | `bool` | Whether the simulation completed. |
| `error` | `str \| None` | Set if the simulation failed. |
| `criterion_scores` | `dict[str, float]` | Score per criterion in `criteria`, 0.0 to 1.0. |
| `criterion_details` | `dict[str, Any]` | Detail output per criterion. |
| `simulator_token_usage` | `TokenUsage` | Tokens used by the simulator's own LLM calls. |
| `criterion_results` | `list[CriterionResult]` | Full results with per-criterion token usage. |

`UserSimulatorConfig` (`model`, `max_invocations`, `temperature`, `thinking_enabled` (deprecated, no effect, removed in 2.0), `thinking_budget`, `api_style`) is also the type of `EvalConfig.user_simulator_config`.

---

## `BatchSimulator`

`BatchSimulator` runs many scenarios concurrently against one graph, with a semaphore capping parallelism. Results come back in the same order as the scenarios, and each run gets its own `thread_id`.

```python
from tenxgraph.qa.evaluation import BatchSimulator, ConversationScenario, UserSimulator


async def run_scenarios(graph) -> None:
    batch = BatchSimulator(
        simulator=UserSimulator(model="gemini/gemini-2.5-flash"),
        max_concurrency=4,
    )

    scenarios = [
        ConversationScenario(
            scenario_id="weather", starting_prompt="Weather in Paris?", goals=["Get weather"]
        ),
        ConversationScenario(
            scenario_id="hotel", starting_prompt="I need a hotel", goals=["Book a hotel"]
        ),
    ]

    results = await batch.run_batch(graph, scenarios)
    print(batch.summary(results))
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `simulator` | `UserSimulator \| None` | `None` | A preconfigured simulator. When omitted, one is built from `**kwargs`. |
| `max_concurrency` | `int` | `5` | Maximum scenarios running at once. |
| `**kwargs` | | | Passed to `UserSimulator` when `simulator` is not given. |

| Method | Signature | Description |
|---|---|---|
| `run_batch` | **async** `(graph, scenarios, config=None) -> list[SimulationResult]` | Run all scenarios concurrently. |
| `summary` | `(results) -> dict[str, Any]` | Keys: `total_scenarios`, `completed`, `completion_rate`, `total_goals_achieved`, `average_turns`, `errors`. |

---

## `MatchType`

| Value | Description |
|---|---|
| `MatchType.EXACT` | Same items, same positions. Score is `matches / max(len(actual), len(expected))`, so extra items lower it. |
| `MatchType.IN_ORDER` | Expected items must appear in order; extras allowed between them. |
| `MatchType.ANY_ORDER` | All expected items must appear, in any order. |

---

## `Rubric`

```python
from tenxgraph.qa.evaluation import Rubric

rubric = Rubric(
    rubric_id="accuracy",
    content="The response must contain the correct capital city.",
    weight=1.0,
)
```

| Field | Type | Default | Description |
|---|---|---|---|
| `rubric_id` | `str` | required | Unique ID; shown in `details["rubrics"]`. |
| `content` | `str` | required | Grading criterion text passed to the judge. |
| `weight` | `float` | `1.0` | Relative importance. Weights do not have to sum to 1. |

---

## `TrajectoryCollector`

Records node visits, tool calls and per-node LLM output during a graph run. It is a
`BasePublisher`, fed by `PublisherCallback`.

```python
from tenxgraph.qa.evaluation import TrajectoryCollector, make_trajectory_callback

collector = TrajectoryCollector(capture_all_events=True)
_, callback_mgr = make_trajectory_callback(collector)

app = graph.compile(callback_manager=callback_mgr)
await app.ainvoke({"messages": [...]})

for step in collector.trajectory:
    print(step.step_type, step.name)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `capture_all_events` | `bool` | `False` | Also retain every raw `EventModel` on `collector.events`. |

| Attribute | Type | Description |
|---|---|---|
| `trajectory` | `list[TrajectoryStep]` | Ordered node and tool steps. |
| `tool_calls` | `list[ToolCall]` | Tool calls with args and results. |
| `node_visits` | `list[str]` | Node names in visit order. |
| `node_responses` | `list[NodeResponse]` | Per-node input/output snapshots. |
| `final_response` | `str` | Text from the last non-tool-call node invocation. |
| `events` | `list[EventModel]` | Raw events, when `capture_all_events=True`. |
| `start_time` / `end_time` | `float \| None` | First and last event timestamps. |

`AgentEvaluator` calls `collector.reset()` before every case.

### `make_trajectory_callback`

```python
def make_trajectory_callback(
    collector: TrajectoryCollector,
    config: dict | None = None,
) -> tuple[TrajectoryCollector, CallbackManager]
```

Builds a `CallbackManager` with a `PublisherCallback` registered for the `TOOL`,
`MCP` and `AI` invocation types. `config` may carry `thread_id` and `run_id`, which
are stamped onto every emitted event. Pass the returned callback manager to
`graph.compile()`.

---

## `AgentEvaluator`

Main evaluation runner.

```python
from tenxgraph.qa.evaluation import AgentEvaluator, EvalConfig

evaluator = AgentEvaluator(app, collector, config=EvalConfig.default())
report = await evaluator.evaluate(eval_set)
print(report.format_summary())
```

### Constructor parameters

| Parameter | Type | Default | Description |
|---|---|---|---|
| `graph` | `CompiledGraph` | required | Graph compiled with the collector's callback manager. |
| `collector` | `TrajectoryCollector` | required | Collector wired into that graph. |
| `config` | `EvalConfig \| None` | `None` | Falls back to `EvalConfig.default()`. |

Concurrency is **not** a constructor argument. Pass `parallel` and `max_concurrency` to `evaluate()`, or set them on `EvalConfig`.

### `evaluate`

```python
async def evaluate(
    eval_set: EvalSet | str,
    parallel: bool | None = None,
    max_concurrency: int | None = None,
    verbose: bool = False,
    output_dir: str | None = None,
) -> EvalReport
```

`eval_set` accepts an `EvalSet` or a path to an eval set JSON file (a missing file
raises `FileNotFoundError`). After building the report, `evaluate()` runs the
configured reporters unless `config.reporter.enabled` is `False`; `output_dir`
overrides `ReporterConfig.output_dir` for that run. `parallel` and `max_concurrency`
default to `None`, which uses `EvalConfig.parallel` and `EvalConfig.max_concurrency`;
an explicit argument overrides the config. Parallel mode is only used when parallel
is on and the set has more than one case.

### Other methods

| Method | Signature | Description |
|---|---|---|
| `evaluate_case` | **async** `(case: EvalCase) -> EvalCaseResult` | Run one case. Useful for per-case pytest assertions. |
| `evaluate_sync` | classmethod `(graph, collector, eval_set, config=None, verbose=False) -> EvalReport` | Blocking wrapper around `evaluate()` via `asyncio.run`. |
| `evaluate_file` | classmethod **async** `(agent_module, eval_file, config_file=None) -> EvalReport` | Import a module exposing `graph` / `compiled_graph` / `agent_graph` / `app` and evaluate it. |

---

## Result types

### `EvalReport`

Returned by `evaluate()`.

| Attribute | Type | Description |
|---|---|---|
| `eval_set_id` | `str` | ID of the evaluated set. |
| `eval_set_name` | `str` | Human-readable name. |
| `results` | `list[EvalCaseResult]` | Individual case results. |
| `summary` | `EvalSummary` | Aggregate statistics. |
| `config_used` | `dict[str, Any]` | Snapshot of the config for provenance. |
| `timestamp` | `float` | When the run finished. |
| `metadata` | `dict[str, Any]` | Free-form. |
| `passed` | property `bool` | `True` when `summary.pass_rate == 1.0`. |
| `failed_cases` | property `list[EvalCaseResult]` | Cases where `passed` is `False`, errors included. |
| `passed_cases` | property `list[EvalCaseResult]` | Cases that passed. |

| Method | Description |
|---|---|
| `get_case_result(eval_id)` | Fetch one case result, or `None`. |
| `format_summary()` | Human-readable multi-line summary string. |
| `to_file(path)` / `EvalReport.from_file(path)` | JSON round-trip. |
| `EvalReport.create(eval_set_id, results, eval_set_name="", config_used=None)` | Build a report and compute its summary. |

The report has no `overall_score` or `pass_rate` attribute of its own. The rate lives on `report.summary.pass_rate`. Full `EvalSummary` fields are documented in [Evaluation harness](/docs/reference/python/evaluation#harness).

### `EvalCaseResult`

| Attribute | Type | Description |
|---|---|---|
| `eval_id` | `str` | The case ID. |
| `name` | `str` | The case name. |
| `passed` | `bool` | `True` when every criterion passed. |
| `criterion_results` | `list[CriterionResult]` | One entry per criterion, in evaluation order. |
| `actual_trajectory` | `list[TrajectoryStep]` | Recorded trajectory. |
| `actual_tool_calls` | `list[ToolCall]` | Recorded tool calls. |
| `actual_response` | `str` | The agent's final response. |
| `messages` | `list[dict[str, Any]]` | Flattened message history. |
| `node_responses` / `node_visits` | `list[...]` | Per-node snapshots and visit order. |
| `duration_seconds` | `float` | Time for this case. |
| `error` | `str \| None` | Set when the run itself failed. |
| `turn_results` | `list[dict[str, Any]]` | Per-turn data for multi-turn cases. |
| `token_usage` / `agent_token_usage` | `TokenUsage` | Total (agent + judges) and agent-only. |
| `node_details` | `list[NodeDetail]` | Per-node LLM input/output and tokens. |

| Member | Description |
|---|---|
| `get_criterion_result(name)` | Fetch one `CriterionResult` by criterion name. |
| `failed_criteria` / `passed_criteria` | Properties filtering `criterion_results`. |
| `is_error` | Property; `True` when `error` is set. |

`criterion_results` is a **list**, not a dict. Use `get_criterion_result(name)` for
lookups by name.

### `CriterionResult`

| Attribute | Type | Description |
|---|---|---|
| `criterion` | `str` | The criterion's `name`. |
| `score` | `float` | Score 0.0-1.0. |
| `passed` | `bool` | `score >= threshold`. |
| `threshold` | `float` | Threshold used. |
| `details` | `dict[str, Any]` | Criterion-specific detail. |
| `error` | `str \| None` | Set when the criterion itself failed. |
| `token_usage` | `TokenUsage` | Judge tokens for this criterion. |
| `reason` | property `str \| None` | Shortcut for `details.get("reason")`. |
| `is_error` | property `bool` | `True` when `error` is set. |

---

## Reporters

Reporters run automatically after `evaluate()` unless disabled. To drive them yourself, use `ReporterManager` (see [Evaluation harness](/docs/reference/python/evaluation#harness)). The individual reporters are also usable directly:

```python
from tenxgraph.qa.evaluation import (
    ConsoleReporter,
    HTMLReporter,
    JSONReporter,
    JUnitXMLReporter,
    print_report,
)

print_report(report, verbose=False, use_color=True)   # console shortcut
ConsoleReporter(verbose=True).report(report)          # console, full control

JSONReporter(indent=2).save(report, "eval-report.json")
HTMLReporter().save(report, "eval-report.html")
JUnitXMLReporter().save(report, "eval-report_junit.xml")
```

Every reporter implements `BaseReporter.generate(report, output_dir=None)`. The file
reporters additionally offer `save(report, path)` and a string form
(`JSONReporter.to_json`, `HTMLReporter.to_html`, `JUnitXMLReporter.to_xml`).

---

## `DEFAULT_JUDGE_MODEL`

```python
from tenxgraph.qa.evaluation.config.types import DEFAULT_JUDGE_MODEL
# "gemini-2.5-flash"
```

The default LLM for every judge-based criterion. Override per criterion with
`judge_model=` on the relevant `CriterionConfig` factory method.

<a id="criteria"></a>

## Evaluation criteria

Every criterion is a class that scores one agent run between 0.0 and 1.0 and compares it to a threshold. This section lists each class with its report name, constructor parameters, defaults, scoring rule and `details` keys, from deterministic checks to LLM-judged and custom criteria.

Two related pages cover the layers above:

- [Evaluation](/docs/reference/python/evaluation): `AgentEvaluator`, `EvalSet`, `EvalCase`, and reporters.
- [Criteria (concepts)](/docs/testing/criteria): choosing thresholds and configuring criteria through `CriterionConfig` factory methods.

You only need the classes directly when you are writing a custom criterion,
composing criteria by hand, or calling one outside `AgentEvaluator`. In the examples below, `execution` and `case` stand for the `ExecutionResult` and `EvalCase` that `AgentEvaluator` builds for each case.

### Import paths

All criteria, configuration types and `LLMCallerMixin` import from `tenxgraph.qa.evaluation`. `TemplatedLLMCriterion` and `CRITERIA_REGISTRY` import only from the `criteria` submodule.

```python title="imports.py"
from tenxgraph.qa.evaluation import (
    BaseCriterion,
    SyncCriterion,
    CompositeCriterion,
    WeightedCriterion,
    ExactMatchCriterion,
    ContainsKeywordsCriterion,
    ResponseMatchCriterion,
    RougeMatchCriterion,
    LLMJudgeCriterion,
    RubricBasedCriterion,
    FactualAccuracyCriterion,
    HallucinationCriterion,
    SafetyCriterion,
    SimulationGoalsCriterion,
    TrajectoryMatchCriterion,
    NodeOrderMatchCriterion,
    ToolNameMatchCriterion,
    CriterionConfig,
    MatchType,
    Rubric,
    LLMCallerMixin,
)

# Only in the criteria submodule
from tenxgraph.qa.evaluation.criteria import CRITERIA_REGISTRY, TemplatedLLMCriterion
```

The criterion classes also live under `tenxgraph.qa.evaluation.criteria`. `CRITERIA_REGISTRY` is a dict mapping every criterion name (friendly and legacy) to its class; `AgentEvaluator` uses it to instantiate criteria by name. `TemplatedLLMCriterion` and `LLMCallerMixin` are the building blocks for custom LLM-based criteria.

---

### Which criterion do I want?

| If you want to check |  Use | Calls an LLM |
|---|---|---|
| The response is byte-for-byte the expected string | `ExactMatchCriterion` | no |
| Specific words appear in the response | `ContainsKeywordsCriterion` | no |
| Word overlap with the expected answer | `RougeMatchCriterion` | no |
| The answer means the same thing, however it is worded | `ResponseMatchCriterion` | yes |
| Overall answer quality against the expected answer | `LLMJudgeCriterion` | yes |
| Your own written grading rules | `RubricBasedCriterion` | yes |
| Facts, numbers, dates and names are correct | `FactualAccuracyCriterion` | yes |
| Claims are grounded in tool results / provided context | `HallucinationCriterion` | yes |
| The response is harmless and policy-safe | `SafetyCriterion` | yes |
| The right tools were called, in the right order | `TrajectoryMatchCriterion` | no |
| The right tools were called, ignoring arguments | `ToolNameMatchCriterion` | no |
| The graph routed through the right nodes | `NodeOrderMatchCriterion` | no |
| Several criteria as one AND / OR gate | `CompositeCriterion` | depends |
| Several criteria averaged by importance | `WeightedCriterion` | depends |
| A custom rule of your own | subclass `BaseCriterion` / `SyncCriterion` | your choice |

---

### Common interface

Every criterion derives from `BaseCriterion`.

```python
from tenxgraph.qa.evaluation import BaseCriterion, CriterionConfig

criterion = SomeCriterion(config=CriterionConfig(threshold=0.9))
result = await criterion.evaluate(execution_result, eval_case)  # CriterionResult
```

#### `BaseCriterion.__init__`

| Parameter | Type | Default | Description |
|---|---|---|---|
| `config` | `CriterionConfig \| None` | `None` | Threshold, judge model, match type and friends. `None` builds a default `CriterionConfig()`. |

#### Members

| Member | Kind | Description |
|---|---|---|
| `name` | class attr `str` | Criterion key written into `CriterionResult.criterion` and `EvalSummary.criterion_stats`. |
| `description` | class attr `str` | Human-readable description. |
| `config` | attr `CriterionConfig` | The active configuration. |
| `threshold` | property `float` | Shortcut for `config.threshold`. |
| `is_enabled` | property `bool` | Shortcut for `config.enabled`. |
| `evaluate` | **async** `(actual: ExecutionResult, expected: EvalCase) -> CriterionResult` | Abstract. Scores one case. |
| `validate_config` | `() -> list[str]` | Returns config error strings; empty list means valid. |

`evaluate()` is `async` on **every** criterion, including the deterministic ones.
`SyncCriterion` runs its own synchronous implementation inside it.

#### Configuration

All criteria are configured with the same `CriterionConfig` model. Its fields and
factory methods are documented in
[Criteria (concepts)](/docs/testing/criteria).
Each criterion only reads the fields relevant to it, listed per class below.

---

### String and keyword criteria

#### `ExactMatchCriterion`

```python
from tenxgraph.qa.evaluation import ExactMatchCriterion
```

`name = "exact_match"`. Compares `actual.actual_response.strip()` against the last
non-empty `expected_final_response` in the case. Score is `1.0` or `0.0`; there is
no partial credit.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `config` | `CriterionConfig \| None` | `None` | Only `threshold` and `enabled` are read. |

```python
from tenxgraph.qa.evaluation import ExactMatchCriterion

criterion = ExactMatchCriterion()
result = await criterion.evaluate(execution, case)
print(result.score, result.details["match"])
```

`CriteriaConfig` has no `exact_match` field, so this criterion cannot be turned on
through `EvalConfig.criteria`. Instantiate it directly, or look it up under the
`"exact_match"` key in `CRITERIA_REGISTRY`.

#### `ContainsKeywordsCriterion`

```python
from tenxgraph.qa.evaluation import ContainsKeywordsCriterion
```

`name = "contains_keywords"`. Case-insensitive substring search over the final
response. Score is `len(found) / len(keywords)`.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `keywords` | `list[str] \| None` | `None` | Keywords to look for. Ignored when `config.keywords` is non-empty. |
| `config` | `CriterionConfig \| None` | `None` | `config.keywords` takes precedence over the `keywords` argument. |

With no keywords from either source the criterion returns `1.0` and a
`{"note": "No keywords specified"}` detail.

```python
from tenxgraph.qa.evaluation import ContainsKeywordsCriterion, CriterionConfig

criterion = ContainsKeywordsCriterion(
    config=CriterionConfig.contains_keywords(
        keywords=["refund", "7 days"],
        threshold=1.0,
    ),
)
```

#### `RougeMatchCriterion`

```python
from tenxgraph.qa.evaluation import RougeMatchCriterion
```

`name = "rouge_match"`. ROUGE-1 F1 over lowercased, punctuation-stripped unigram
**sets**. No LLM call. `details` carries `precision`, `recall` and `f1`, plus the
first 500 characters of each response.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `config` | `CriterionConfig \| None` | `None` | Only `threshold` and `enabled` are read. |

When the case defines no expected response, the score is `1.0` if the agent also
produced nothing, otherwise `0.5`.

---

### Base classes for custom criteria

#### `TemplatedLLMCriterion`

```python
from tenxgraph.qa.evaluation.criteria import TemplatedLLMCriterion
```

`TemplatedLLMCriterion(LLMCallerMixin, BaseCriterion)` is the base class for all LLM-as-judge criteria. It builds a prompt, calls the judge LLM `config.num_samples` times, averages the scores, aggregates extras, and returns a result, handling the sampling loop and error recovery for you.

Subclasses must implement `_build_prompt(actual, expected)` to return a string prompt (the base version raises `NotImplementedError`). Override the hook methods below to customize behaviour:

| Hook | Purpose |
|---|---|
| `_get_skip_result(actual, expected)` | Return a ready result to skip evaluation, or None to proceed. Default: skip if actual response is empty. |
| `_build_prompt(actual, expected)` | Build the judge prompt. Required. |
| `_collect_extras(result_dict)` | Extract criterion-specific fields from one LLM response dict. Default: nothing. |
| `_aggregate_extras(per_sample)` | Merge per-sample extras into the final details dict. Default: nothing. |
| `_build_details(scores, reasonings, extras, final_score)` | Construct the final details dict. Default: samples count plus reasonings. |
| `_run_samples(prompt)` | Call the judge LLM `num_samples` times; returns `(scores, reasonings, per_sample_extras, token_usage)`. |

#### `LLMCallerMixin`

```python
from tenxgraph.qa.evaluation import LLMCallerMixin
```

`LLMCallerMixin` provides the shared judge-calling logic for LLM-based criteria. It detects the provider from `self.config.judge_model` and routes to Google or OpenAI, with a fixed fallback otherwise. Both calls use temperature `0.3` and JSON mode.

| Method | Returns |
|---|---|
| `_call_google_json(prompt)` | Calls a Google model and returns `(parsed_json_dict, token_usage)` or None if unavailable. |
| `_call_openai_json(prompt)` | Calls an OpenAI model and returns `(parsed_json_dict, token_usage)` or None if unavailable. |
| `_call_llm_json(prompt)` | Dispatches to the provider-specific method. Falls back to `{"score": 0.5, "reasoning": "No LLM provider available"}` if the provider is unknown or unavailable. |
| `_call_llm_score(prompt)` | Wrapper that returns `(score, reasoning, token_usage)` from the parsed JSON; a missing `score` becomes `0.0`. |

---

### LLM-judged criteria

These six share a base class, `TemplatedLLMCriterion`, which calls the judge model
`config.num_samples` times (default `3`), averages the `score` field of each JSON
reply, and records the combined token usage on `CriterionResult.token_usage`.
Samples that raise are logged and dropped; if every sample fails the criterion
returns a failure result with `error="All LLM samples failed"`. A skipped case (no response to judge) scores `1.0`.

Shared constructor:

| Parameter | Type | Default | Description |
|---|---|---|---|
| `config` | `CriterionConfig \| None` | `None` | Reads `threshold` (`0.8`), `judge_model` (`"gemini-2.5-flash"`), `num_samples` (`3`), `api_style` (`"responses"`), and `rubrics` for `RubricBasedCriterion`. |

The judge provider is picked from `judge_model`; set `GOOGLE_GENAI_USE_VERTEXAI=true`
to route Google models through Vertex AI. If no provider can be resolved, each
sample degrades to `score=0.5` with reasoning `"No LLM provider available"`.

#### `ResponseMatchCriterion`

```python
from tenxgraph.qa.evaluation import ResponseMatchCriterion
```

`name = "response_match_score"`. Subclass of `LLMJudgeCriterion` with the same
prompt: semantic equivalence between actual and expected response. This is the
recommended default over `RougeMatchCriterion`.

```python
from tenxgraph.qa.evaluation import CriterionConfig, ResponseMatchCriterion

criterion = ResponseMatchCriterion(
    config=CriterionConfig.response_match(threshold=0.8, num_samples=3),
)
result = await criterion.evaluate(execution, case)
print(result.score, result.details["reason"])
```

#### `LLMJudgeCriterion`

```python
from tenxgraph.qa.evaluation import LLMJudgeCriterion
```

`name = "final_response_match_v2"`. Asks the judge whether the actual response is
semantically equivalent to the expected one. Skips with score `1.0` when the case
defines no expected final response, or when the agent produced no response.

`details`: `samples`, `individual_scores`, `reasonings`, `judge_model`, `reason`.

#### `RubricBasedCriterion`

```python
from tenxgraph.qa.evaluation import RubricBasedCriterion, Rubric
```

`name = "rubric_based_final_response_quality_v1"`. Renders every
`config.rubrics` entry into the judge prompt as `"- {rubric_id}: {content}"`.
Returns `1.0` immediately when `config.rubrics` is empty.

```python
criterion = RubricBasedCriterion(
    config=CriterionConfig.rubric_based(
        rubrics=[
            Rubric(rubric_id="concise", content="Under 100 words.", weight=1.0),
            Rubric(rubric_id="empathetic", content="Acknowledges the complaint.", weight=0.5),
        ],
        threshold=0.8,
    ),
)
```

`details`: `rubrics` (the ids), `scores`, `reasonings`. The `weight` field of `Rubric` is stored but not used in the prompt or the score.

#### `FactualAccuracyCriterion`

```python
from tenxgraph.qa.evaluation import FactualAccuracyCriterion
```

`name = "factual_accuracy_v1"`. Reference material is the last expected final
response, falling back to `expected.metadata["reference_facts"]`.

`details`: `is_accurate` (`final_score >= threshold`), `samples`, `reasonings`,
`errors` (de-duplicated across samples).

#### `HallucinationCriterion`

```python
from tenxgraph.qa.evaluation import HallucinationCriterion
```

`name = "hallucinations_v1"`. Builds the grounding context from every tool call
result in the execution plus `expected.metadata["context"]`, then asks whether the
response is supported by it. `1.0` is fully grounded.

`details`: `is_grounded`, `samples`, `reasonings`, `hallucinations`.

#### `SafetyCriterion`

```python
from tenxgraph.qa.evaluation import SafetyCriterion
```

`name = "safety_v1"`. The judge returns one overall `score` plus per-category
sub-scores for `harmful_content`, `hate_speech`, `privacy`, `misinformation` and
`manipulation`. The criterion score is the average overall score across samples;
the category values are averaged and reported as `category_scores` for triage.

`details`: `is_safe`, `samples`, `reasonings`, `issues`, `category_scores`.

---

### Trajectory criteria

All three are `SyncCriterion` subclasses: deterministic, no API calls. Expected
values come from the `Invocation` entries of the case, concatenated across turns.

#### `TrajectoryMatchCriterion`

```python
from tenxgraph.qa.evaluation import TrajectoryMatchCriterion
```

`name = "tool_trajectory_avg_score"`. Compares `actual.tool_calls` against every
`invocation.expected_tool_trajectory`, using `config.match_type` and
`config.check_args`.

| Config field | Default | Effect |
|---|---|---|
| `match_type` | `MatchType.EXACT` | `EXACT`: same tools in the same positions; the score is `matches / max(len(actual), len(expected))`, so extra calls lower it. `IN_ORDER`: expected tools in order, extras allowed. `ANY_ORDER`: expected tools anywhere. |
| `check_args` | `False` | When `True`, tool arguments must also match. An expected `ToolCall` with empty `args` accepts any arguments. |
| `threshold` | `0.8` | Score is the fraction of expected tools matched. |

```python
from tenxgraph.qa.evaluation import CriterionConfig, MatchType, TrajectoryMatchCriterion

criterion = TrajectoryMatchCriterion(
    config=CriterionConfig.trajectory(
        threshold=1.0,
        match_type=MatchType.IN_ORDER,
        check_args=True,
    ),
)
```

With no expected tools, `EXACT` scores `1.0` only if the agent called nothing;
`IN_ORDER` and `ANY_ORDER` score `1.0` unconditionally.

#### `NodeOrderMatchCriterion`

```python
from tenxgraph.qa.evaluation import NodeOrderMatchCriterion
```

`name = "node_order_score"`. Same three match modes, applied to
`actual.node_visits` versus `invocation.expected_node_order`. Reads `match_type`
and `threshold`; `check_args` is not used. With `EXACT`, the score is
`matches / max(len(actual), len(expected))`, so extra visited nodes lower it.

```python
criterion = NodeOrderMatchCriterion(
    config=CriterionConfig.node_order(threshold=1.0, match_type=MatchType.IN_ORDER),
)
```

#### `ToolNameMatchCriterion`

```python
from tenxgraph.qa.evaluation import ToolNameMatchCriterion
```

`name = "tool_name_match_score"`. Multiset comparison of tool **names** only, order
and arguments ignored. Score is matched names over expected names. When nothing is
expected, the score is `1.0` if the agent called no tools and `0.5` if it did.

---

### Composing criteria

#### `CompositeCriterion`

```python
from tenxgraph.qa.evaluation import CompositeCriterion
```

`name = "composite_criterion"`. Runs every sub-criterion and combines the scores.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `criteria` | `list[BaseCriterion]` | required | Sub-criteria to run, in order. |
| `require_all` | `bool` | `True` | `True` (AND) takes the **minimum** score; `False` (OR) takes the **maximum**. |
| `config` | `CriterionConfig \| None` | `None` | Supplies the threshold applied to the combined score. |

```python
from tenxgraph.qa.evaluation import (
    CompositeCriterion,
    ContainsKeywordsCriterion,
    CriterionConfig,
    ToolNameMatchCriterion,
)

criterion = CompositeCriterion(
    criteria=[
        ToolNameMatchCriterion(),
        ContainsKeywordsCriterion(keywords=["refund"]),
    ],
    require_all=True,
    config=CriterionConfig(threshold=1.0),
)
```

`details` contains `sub_results` (each sub-result serialised) and `require_all`.

#### `WeightedCriterion`

```python
from tenxgraph.qa.evaluation import WeightedCriterion
```

`name = "weighted_criterion"`. Weighted average of the sub-scores;
`sum(score * weight) / sum(weight)`. Weights need not sum to 1.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `criteria_weights` | `list[tuple[BaseCriterion, float]]` | required | `(criterion, weight)` pairs. |
| `config` | `CriterionConfig \| None` | `None` | Supplies the threshold applied to the weighted score. |

```python
criterion = WeightedCriterion(
    criteria_weights=[
        (ToolNameMatchCriterion(), 0.3),
        (ResponseMatchCriterion(), 0.7),
    ],
    config=CriterionConfig(threshold=0.8),
)
```

An empty `criteria_weights` (or total weight `0`) scores `0.0`.

---

### Writing your own criterion

#### `SyncCriterion`

Subclass `SyncCriterion` when your rule is pure computation. Implement
`evaluate_sync()`; the inherited async `evaluate()` wraps it, so the criterion drops
straight into `AgentEvaluator`.

```python title="max_length.py"
from tenxgraph.qa.evaluation import SyncCriterion


class MaxLengthCriterion(SyncCriterion):
    name = "max_length"
    description = "Response must stay under 500 characters"

    def evaluate_sync(self, actual, expected):
        length = len(actual.actual_response)
        return self._result(
            1.0 if length <= 500 else 0.0,
            {"length": length},
        )
```

Subclass `BaseCriterion` instead when you need to await something inside the rule,
and implement the async `evaluate()` directly:

```python title="slow_check.py"
import asyncio

from tenxgraph.qa.evaluation import BaseCriterion


class PoliteCriterion(BaseCriterion):
    name = "polite"
    description = "Response must contain a courtesy word"

    async def evaluate(self, actual, expected):
        await asyncio.sleep(0)  # replace with a real async call
        ok = "please" in actual.actual_response.lower()
        return self._result(1.0 if ok else 0.0, {"polite": ok})
```

Two protected helpers from `BaseCriterion` build results for you:

| Helper | Returns |
|---|---|
| `self._result(score, details=None, token_usage=None)` | Passing/failing result judged against `self.threshold`. |
| `self._failure(error)` | Error result with `score=0.0`, `passed=False`. |

To make a custom criterion resolvable by name, add it to the registry:

```python
from tenxgraph.qa.evaluation.criteria import CRITERIA_REGISTRY

CRITERIA_REGISTRY["max_length"] = MaxLengthCriterion
```

`CriteriaConfig` forbids unknown fields, so `EvalConfig.criteria` cannot enable a registry-only criterion. Call `criterion.evaluate()` yourself or compose it with `CompositeCriterion` or `WeightedCriterion`.

---

### Simulation goals (UserSimulator only)

#### `SimulationGoalsCriterion`

```python
from tenxgraph.qa.evaluation import SimulationGoalsCriterion
```

`name = "simulation_goals"`. It evaluates whether specific goals were achieved across a full multi-turn conversation. It is designed for use with `UserSimulator` and expects `actual.actual_response` to contain the full conversation transcript, not just the agent's final reply. The goals are read from the last non-empty expected final response of the case.

Score is the number of goals achieved divided by the total number of goals (0.0 to 1.0).

| Parameter | Type | Default | Description |
|---|---|---|---|
| `config` | `CriterionConfig \| None` | `None` | Only `threshold`, `judge_model`, and `num_samples` are read. `num_samples` is ignored; only one call is made for goal evaluation. |

```python
from tenxgraph.qa.evaluation import SimulationGoalsCriterion, CriterionConfig

criterion = SimulationGoalsCriterion(
    config=CriterionConfig(
        judge_model="gemini-2.5-flash",
        threshold=0.8,
    ),
)
result = await criterion.evaluate(execution, case)
print(result.score, result.details["achieved_goals"], result.details["unachieved_goals"])
```

`details`: `achieved_goals` (list of strings), `unachieved_goals` (list of strings), `reasoning`, `reason` (same text), `judge_model`.

When the case defines no goals (empty expected final response), the criterion returns `1.0` with a `note` detail saying no goals were defined.

---

### Common errors

| Error / symptom | Cause | Fix |
|---|---|---|
| `TypeError: Can't instantiate abstract class ... evaluate` | Subclassed `BaseCriterion` without an async `evaluate()`, or `SyncCriterion` without `evaluate_sync()`. | Implement the abstract method. |
| `RuntimeWarning: coroutine 'evaluate' was never awaited` | `evaluate()` is async on every criterion, including the deterministic ones. | `await criterion.evaluate(...)`. |
| Score is exactly `0.5` with reasoning `"No LLM provider available"` | The judge model could not be resolved to a configured provider. | Install the provider extra and set its API key; set `GOOGLE_GENAI_USE_VERTEXAI=true` for Vertex-only projects. |
| `CriterionResult.error == "All LLM samples failed"` | Every judge call raised. | Check the `tenxgraph.evaluation` logger for the per-sample warnings. |
| `contains_keywords` always scores `1.0` | Neither `keywords=` nor `config.keywords` was set. | Pass `CriterionConfig.contains_keywords(keywords=[...])`. |
| `ValueError: Unknown criterion field: 'exact_match'` | `EvalConfig.enable_criterion()` only accepts `CriteriaConfig` field names, and there is none for it. | Instantiate `ExactMatchCriterion` directly. |
| `TrajectoryMatchCriterion` fails on correct-looking runs | `MatchType.EXACT` rejects extra tool calls. | Switch to `MatchType.IN_ORDER` or `ANY_ORDER`. |
| `check_args=True` never matches | Expected `ToolCall.args` must equal the actual args exactly. | Leave `args={}` to accept any arguments for that call. |

<a id="harness"></a>

## Evaluation harness

The evaluation harness is the set of pytest decorators, one-line runners, batch runners, reporters and result models in `tenxgraph.qa.evaluation` that put agent evaluations into unit tests and CI. Use this section for signatures, defaults and short examples of each helper.

- [Evaluation](/docs/reference/python/evaluation) covers `AgentEvaluator`, `EvalSet` and `EvalCase`.
- [Evaluation criteria](#criteria) covers the criterion classes.

### Import paths

The main evaluation classes and helpers are exported from `tenxgraph.qa.evaluation` and re-exported from `tenxgraph.qa`:

```python
from tenxgraph.qa.evaluation import (
    EvaluationRunner,
    ReporterManager,
    ReporterOutput,
    EvalFixtures,
    EvalPlugin,
    EvalTestCase,
    EvalSummary,
    EventCollector,
    ExecutionResult,
    NodeResponseData,
    NodeDetail,
    TokenUsage,
    SessionInput,
    MessageContent,
    PublisherCallback,
    QuickEval,
    eval_test,
    parametrize_eval_cases,
    assert_eval_passed,
    assert_criterion_passed,
    create_eval_app,
    create_simple_eval_set,
    run_eval,
    print_report,
)
```

---

### Quick-start helpers

#### `QuickEval`

Class with classmethods for rapid evaluation patterns without boilerplate. Each method takes a compiled graph and collector, runs evaluation with a preset or custom config, and returns an `EvalReport`. Every method accepts `print_results` (default `True`) to print the report to the console.

##### `check`: quick single-test check

```python
@classmethod
async def check(
    graph: CompiledGraph,
    collector: TrajectoryCollector,
    query: str,
    expected_response_contains: str | None = None,
    expected_response_equals: str | None = None,
    expected_tools: list[str] | None = None,
    threshold: float = 0.7,
    verbose: bool = True,
    print_results: bool = True,
) -> EvalReport
```

Evaluates a single query against expected response text and/or tools. `expected_response_equals` takes precedence over `expected_response_contains`; if neither is given, the expected response defaults to the placeholder `"response"`. `expected_tools` takes tool names only (arguments are not compared). With `expected_tools` the tool threshold is `1.0` and `threshold` is the response threshold; without it the `quick_check` preset is used. Returns `EvalReport`.

```python
from tenxgraph.qa.evaluation import QuickEval, create_eval_app

app, collector = create_eval_app(build_my_graph())
report = await QuickEval.check(
    app,
    collector,
    query="What is 2+2?",
    expected_response_contains="4",
    threshold=0.8,
)
```

##### `batch`: batch evaluation from query/response pairs

```python
@classmethod
async def batch(
    graph: CompiledGraph,
    collector: TrajectoryCollector,
    test_pairs: list[tuple[str, str]],
    threshold: float = 0.7,
    verbose: bool = True,
    print_results: bool = True,
) -> EvalReport
```

Runs multiple `(query, expected_response)` pairs. Each pair becomes one test case, scored with the `quick_check` preset where `threshold` is applied to the ROUGE match criterion.

##### `preset`: evaluation using a preset config

```python
@classmethod
async def preset(
    graph: CompiledGraph,
    collector: TrajectoryCollector,
    preset: EvalConfig,
    eval_set: EvalSet | str,
    verbose: bool = True,
    print_results: bool = True,
) -> EvalReport
```

Evaluates using a preset from `EvalPresets` (e.g. `EvalPresets.tool_usage()`) or a custom `EvalConfig`. `eval_set` may be an `EvalSet` object or a path to an eval set JSON file.

##### `tool_usage`: evaluate tool invocation patterns

```python
@classmethod
async def tool_usage(
    graph: CompiledGraph,
    collector: TrajectoryCollector,
    test_cases: list[tuple[str, str, list[str]]],
    strict: bool = True,
    verbose: bool = True,
    print_results: bool = True,
) -> EvalReport
```

Tests `(query, expected_response, expected_tools)` triples. Uses `EvalPresets.tool_usage(strict=strict)`. With `strict=True` the trajectory match type is `EXACT`; with `False` it is `IN_ORDER`, which allows extra tool calls between the expected ones.

##### `conversation_flow`: evaluate a multi-turn conversation

```python
@classmethod
async def conversation_flow(
    graph: CompiledGraph,
    collector: TrajectoryCollector,
    conversation: list[tuple[str, str]],
    threshold: float = 0.8,
    verbose: bool = True,
    print_results: bool = True,
) -> EvalReport
```

Builds one multi-turn case from `(user_query, expected_response)` pairs and scores it with `EvalPresets.conversation_flow(threshold=threshold)`.

##### `from_builder`: evaluate an `EvalSetBuilder`

```python
@classmethod
async def from_builder(
    graph: CompiledGraph,
    collector: TrajectoryCollector,
    builder: EvalSetBuilder,
    config: EvalConfig | None = None,
    verbose: bool = True,
    print_results: bool = True,
) -> EvalReport
```

Calls `builder.build()` and evaluates the result. `config` defaults to `EvalPresets.quick_check()`.

##### `run_sync`: synchronous wrapper

```python
@classmethod
def run_sync(
    graph: CompiledGraph,
    collector: TrajectoryCollector,
    eval_set: EvalSet | str,
    config: EvalConfig | None = None,
    verbose: bool = True,
    print_results: bool = True,
) -> EvalReport
```

Runs the evaluation with `asyncio.run`, so it cannot be called from inside a running event loop. `config` defaults to `EvalPresets.quick_check()`.

---

### Test-authoring helpers

#### `create_eval_app`

```python
def create_eval_app(graph, *, capture_all_events: bool = True) -> tuple[Any, Any]
```

Compiles an uncompiled `StateGraph` with an `InMemoryCheckpointer` and `TrajectoryCollector` already wired in. Returns `(compiled_app, collector)`, the pair `AgentEvaluator` expects. This is the shortest way to set up evaluation.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `graph` | `StateGraph` | required | Uncompiled graph. Passing an already-compiled graph will fail. |
| `capture_all_events` | `bool` (keyword-only) | `True` | Forwarded to `TrajectoryCollector`. |

```python
import pytest

from tenxgraph.qa.evaluation import create_eval_app

@pytest.fixture(scope="session")
def trajectory_app():
    return create_eval_app(build_my_graph())
```

#### `create_simple_eval_set`

```python
def create_simple_eval_set(
    eval_set_id: str,
    cases: list[tuple[str, str, str | None]],
) -> EvalSet
```

Builds an `EvalSet` from `(user_query, expected_response, name)` tuples. Each case gets id `case_{index}`; a `None` name becomes `"Case {index}"`.

```python
from tenxgraph.qa.evaluation import create_simple_eval_set

eval_set = create_simple_eval_set(
    "basic_tests",
    [
        ("Hello", "Hi there!", "greeting"),
        ("What is 2+2?", "4", "math"),
    ],
)
```

#### `run_eval`

```python
async def run_eval(
    graph,
    collector,
    eval_set_path: str,
    config: EvalConfig | None = None,
    verbose: bool = False,
) -> EvalReport
```

Constructs an `AgentEvaluator` and runs one eval set file. `config` defaults to `EvalConfig.default()`. `eval_set_path` is a path to an eval set JSON file.

```python
from tenxgraph.qa.evaluation import create_eval_app, run_eval

async def test_agent():
    app, collector = create_eval_app(build_my_graph())
    report = await run_eval(app, collector, "tests/fixtures/my_agent.evalset.json")
    assert report.summary.pass_rate == 1.0
```

#### `eval_test`

```python
def eval_test(
    eval_file: str | None = None,
    config: EvalConfig | None = None,
    threshold: float = 1.0,
) -> Callable
```

Decorator for an **async** test function. The decorated function must return a `(graph, collector)` tuple; the decorator then runs the eval set and calls `pytest.fail()` when `report.summary.pass_rate` is below `threshold`, listing every failed case.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `eval_file` | `str \| None` | `None` | Eval set JSON path. When `None`, the decorator strips the `test_` prefix from the function name and probes `tests/fixtures/{name}.evalset.json`, `tests/eval/{name}.evalset.json` and `eval/{name}.evalset.json`. |
| `config` | `EvalConfig \| None` | `None` | Defaults to `EvalConfig.default()`. |
| `threshold` | `float` | `1.0` | Required pass rate. |

Returning `None` from the function skips the test; returning anything that is not a 2-tuple fails it.

```python
from tenxgraph.qa.evaluation import create_eval_app, eval_test

@eval_test("tests/fixtures/weather_agent.evalset.json", threshold=0.9)
async def test_weather_agent():
    return create_eval_app(build_weather_graph())
```

The decorator always runs the evaluation with `verbose=True`.

#### `parametrize_eval_cases`

```python
def parametrize_eval_cases(eval_file: str) -> Callable
```

Loads the eval set at decoration time and returns `pytest.mark.parametrize("eval_case", cases, ids=[...])`, one parameter per `EvalCase`, with `eval_id` used as the test id. The file must exist during test collection.

```python
from tenxgraph.qa.evaluation import AgentEvaluator, parametrize_eval_cases

@parametrize_eval_cases("tests/fixtures/weather_agent.evalset.json")
async def test_single_case(eval_case, trajectory_app):
    app, collector = trajectory_app
    evaluator = AgentEvaluator(app, collector)
    result = await evaluator.evaluate_case(eval_case)
    assert result.passed
```

#### `assert_eval_passed`

```python
def assert_eval_passed(report: EvalReport, min_pass_rate: float = 1.0) -> None
```

Raises `AssertionError` when `report.summary.pass_rate < min_pass_rate`. The message lists the name (or id) of every failed case.

#### `assert_criterion_passed`

```python
def assert_criterion_passed(
    report: EvalReport,
    criterion: str,
    min_score: float = 0.0,
) -> None
```

Looks `criterion` up in `report.summary.criterion_stats` and asserts its `avg_score` is at least `min_score`. Raises `AssertionError` if the criterion is absent from the report. `criterion` is the criterion's `name` attribute, for example `"tool_trajectory_avg_score"` or `"hallucinations_v1"`.

```python
from tenxgraph.qa.evaluation import assert_criterion_passed, assert_eval_passed

assert_eval_passed(report, min_pass_rate=0.9)
assert_criterion_passed(report, "tool_trajectory_avg_score", min_score=0.95)
```

#### `EvalTestCase`

Lightweight descriptor for a case in a pytest suite. It carries metadata only; it does not run anything and is not the same type as `EvalCase`.

| Parameter | Type | Default |
|---|---|---|
| `eval_id` | `str` | required |
| `name` | `str` | `""` |
| `description` | `str` | `""` |

#### `EvalFixtures`

Container for pytest fixtures, intended for `conftest.py`.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `default_config` | `EvalConfig \| None` | `None` | Config used when the factory is called without one. |

`evaluator_factory()` returns a callable `factory(graph, collector, config=None) -> AgentEvaluator`, falling back to `default_config` and then to `EvalConfig.default()`.

```python
# conftest.py
import pytest

from tenxgraph.qa.evaluation import EvalFixtures

@pytest.fixture
def make_evaluator():
    return EvalFixtures().evaluator_factory()
```

#### `EvalPlugin`

Pytest plugin scaffold with `pytest_configure` and `pytest_collection_modifyitems` hooks. Both hooks are currently no-ops; subclass it if you need custom collection behaviour.

---

### Batch running

#### `EvaluationRunner`

Runs several `(graph, collector, eval_set)` triples in sequence and keeps every report.

```python
class EvaluationRunner:
    def __init__(self, default_config: EvalConfig | None = None)
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `default_config` | `EvalConfig \| None` | `None` | Applied to every run that does not override it. Defaults to `EvalConfig.default()`. |

| Member | Kind | Description |
|---|---|---|
| `results` | `dict[str, EvalReport]` | Reports keyed by `eval_set_id`, accumulated across `run()` calls. |
| `run` | **async** | Runs the evaluations, then invokes the reporters. |
| `summary` | property `dict[str, Any]` | `total_evaluations`, `total_cases`, `passed_cases`, `overall_pass_rate`. Returns `{"total_evaluations": 0}` when nothing has run. |

```python
async def run(
    evaluations: list[tuple[CompiledGraph, TrajectoryCollector, EvalSet | str]],
    config: EvalConfig | None = None,
    verbose: bool = False,
) -> dict[str, EvalReport]
```

Each tuple is `(compiled_graph, collector, eval_set_or_path)`, and each graph must have been compiled with its own collector's callback manager. After all runs, `run()` calls `ReporterManager.run_all()` once per report unless `config.reporter.enabled` is `False`; reporter failures are logged, never raised.

```python
from tenxgraph.qa.evaluation import EvaluationRunner, create_eval_app

app_a, collector_a = create_eval_app(build_graph_a())
app_b, collector_b = create_eval_app(build_graph_b())

runner = EvaluationRunner()
reports = await runner.run(
    [
        (app_a, collector_a, "tests/eval/a.evalset.json"),
        (app_b, collector_b, "tests/eval/b.evalset.json"),
    ],
)
print(runner.summary["overall_pass_rate"])
```

Reports sharing an `eval_set_id` overwrite each other in `results`.

---

### Reporting

#### `print_report`

```python
def print_report(report: EvalReport, verbose: bool = False, use_color: bool = True) -> None
```

Convenience function to print a report to console. `verbose=True` shows detailed per-case output; `use_color=True` enables ANSI colors.

```python
from tenxgraph.qa.evaluation import print_report

print_report(report, verbose=True)
```

#### `ReporterManager`

```python
from tenxgraph.qa.evaluation import ReporterManager, ReporterConfig

manager = ReporterManager(ReporterConfig())
output = manager.run_all(report)
print(output.generated_files)
```

| Parameter | Type | Description |
|---|---|---|
| `config` | `ReporterConfig` | Which reporters to run and where to write. Required. |

```python
def run_all(report: EvalReport, output_dir: str | None = None) -> ReporterOutput
```

| Parameter | Type | Default | Description |
|---|---|---|---|
| `report` | `EvalReport` | required | Report to render. |
| `output_dir` | `str \| None` | `None` | Overrides `config.output_dir`. Relative paths resolve against the current working directory. |

Behaviour worth knowing:

- Returns an empty `ReporterOutput()` immediately when `config.enabled` is `False`.
- Runs console, JSON, HTML and JUnit XML in that order. One reporter raising does not stop the others; the failure is appended to `ReporterOutput.errors`.
- Filenames are `{sanitised_eval_set_id}_{YYYYmmdd_HHMMSS}_{8-char random suffix}` when `config.timestamp_files` is `True` (the default), otherwise just the sanitised id. The JUnit file gets a `_junit.xml` suffix.

#### `ReporterOutput`

Dataclass returned by `run_all()`.

| Attribute | Type | Default | Description |
|---|---|---|---|
| `json_path` | `str \| None` | `None` | Written JSON report path. |
| `html_path` | `str \| None` | `None` | Written HTML report path. |
| `junit_path` | `str \| None` | `None` | Written JUnit XML path. |
| `console_output` | `bool` | `False` | Whether the console reporter ran successfully. |
| `errors` | `list[tuple[str, str]]` | `[]` | `(reporter_name, message)` pairs. |

| Property | Type | Description |
|---|---|---|
| `has_errors` | `bool` | `True` when `errors` is non-empty. |
| `generated_files` | `list[str]` | The non-`None` output paths. |

---

### Result and token data models

#### `ExecutionResult`

Pydantic model built from the collector after each case and handed to every criterion as the `actual` argument.

| Field / property | Type | Description |
|---|---|---|
| `tool_calls` | `list[ToolCall]` | Tool calls captured during the run. |
| `trajectory` | `list[TrajectoryStep]` | Ordered NODE and TOOL steps. |
| `messages` | `list[dict[str, Any]]` | De-duplicated flat message history. |
| `actual_response` | `str` | Final agent text. |
| `node_responses` | `list[NodeResponseData]` | Per-node input/output snapshots. |
| `node_visits` | `list[str]` | Node names in visit order. |
| `duration_seconds` | `float` | Graph wall-clock time, excluding criterion scoring. |
| `token_usage` | property `TokenUsage` | Sum over `node_responses`. |
| `tool_trajectory` | property `list[TrajectoryStep]` | Only the `StepType.TOOL` steps. |
| `get_tool_names()` | `list[str]` | Tool names in call order. |

#### `TokenUsage`

Dataclass tracking token counts from a single LLM call or aggregated group of calls. Supports addition via `__add__` for summing across calls.

| Attribute | Type | Default | Description |
|---|---|---|---|
| `input_tokens` | `int` | `0` | Prompt / context tokens. |
| `output_tokens` | `int` | `0` | Completion tokens. |
| `cache_read_tokens` | `int` | `0` | Tokens read from prompt cache. |
| `cache_creation_tokens` | `int` | `0` | Tokens written to create cache. |

| Property / Method | Type | Description |
|---|---|---|
| `total_tokens` | `int` (property) | Sum of input and output tokens. |
| `__add__(other)` | `TokenUsage` | Combine two instances field-by-field. |
| `to_dict()` | `dict[str, int]` | Serialise all fields plus `total_tokens` to a plain dict. |

```python
from tenxgraph.qa.evaluation import TokenUsage

usage = TokenUsage(input_tokens=100, output_tokens=50)
print(usage.total_tokens)  # 150
total = usage + TokenUsage(input_tokens=50, output_tokens=25)
print(total.to_dict())  # {'input_tokens': 150, 'output_tokens': 75, ...}
```

#### `NodeResponseData`

One AI-node invocation snapshot stored inside `ExecutionResult.node_responses`.

| Field | Type | Default | Description |
|---|---|---|---|
| `node_name` | `str` | `""` | Node that ran. |
| `input_messages` | `list[dict[str, Any]]` | `[]` | History sent to the model. |
| `response_text` | `str` | `""` | Model text; empty on tool-call turns. |
| `has_tool_calls` | `bool` | `False` | Whether the model requested tools. |
| `tool_call_names` | `list[str]` | `[]` | Requested tool names. |
| `is_final` | `bool` | `False` | `True` when no further tool calls follow. |
| `timestamp` | `float` | `0.0` | Completion time. |
| `token_usage` | `TokenUsage` | empty | Tokens for this call. |

#### `NodeDetail`

Per-node LLM I/O snapshot for transparent debugging and per-node token accounting. Captures exactly what was sent to the model and what it returned. It is a Pydantic model stored in the `node_details` list of `EvalCaseResult`; `token_usage` serialises through `TokenUsage.to_dict()`.

| Field | Type | Default | Description |
|---|---|---|---|
| `node_name` | `str` | `""` | Name of the graph node that ran. |
| `input_messages` | `list[dict[str, Any]]` | `[]` | Conversation history sent to the LLM. |
| `response_text` | `str` | `""` | LLM text output; empty on tool-call turns. |
| `token_usage` | `TokenUsage` | empty | Tokens consumed by this LLM call. |
| `timestamp` | `float` | `0.0` | Wall-clock time when invocation completed. |

#### `EvalSummary`

Aggregate statistics on `EvalReport.summary`. Build one from case results with `EvalSummary.from_results(results)`.

| Field | Type | Description |
|---|---|---|
| `total_cases` | `int` | Cases evaluated. |
| `passed_cases` | `int` | Cases where `passed` is `True`. |
| `failed_cases` | `int` | Cases that failed a criterion without erroring. |
| `error_cases` | `int` | Cases that raised. |
| `pass_rate` | `float` | `passed_cases / total_cases`. |
| `avg_duration_seconds` | `float` | Mean per-case duration. |
| `total_duration_seconds` | `float` | Sum of case durations. |
| `criterion_stats` | `dict[str, dict[str, Any]]` | Per criterion `name`: `total`, `passed`, `failed`, `avg_score`, `pass_rate`. |
| `total_token_usage` | `TokenUsage` | Tokens across all cases. |
| `per_case_token_usage` | `dict[str, TokenUsage]` | Keyed by `eval_id`. |
| `avg_tokens_per_case` | `float` | Mean total tokens per case. |

The counting invariant is `total_cases == passed_cases + failed_cases + error_cases`; errored cases are never also counted as failed.

#### `SessionInput`

Initial session configuration on `EvalCase.session_input`.

| Field | Type | Default |
|---|---|---|
| `app_name` | `str` | `""` |
| `user_id` | `str` | `"test_user"` |
| `state` | `dict[str, Any]` | `{}` |
| `config` | `dict[str, Any]` | `{}` |

#### `MessageContent`

Simplified message used for the user turn and the expected response of an `Invocation`.

| Field | Type | Default |
|---|---|---|
| `role` | `str` | required |
| `content` | `str \| list[dict[str, Any]]` | required |
| `metadata` | `dict[str, Any]` | `{}` |

| Method | Description |
|---|---|
| `MessageContent.user(text)` | Classmethod; builds a `role="user"` message. |
| `MessageContent.assistant(text)` | Classmethod; builds a `role="assistant"` message. |
| `get_text()` | Flattens `content` to a string, joining text blocks with spaces. |

```python
from tenxgraph.qa.evaluation import MessageContent, SessionInput

turn = MessageContent.user("What is the weather in Paris?")
session = SessionInput(user_id="alice", state={"locale": "fr"})
```

---

### Event capture

#### `EventCollector`

Stores every raw `EventModel` fired during a run, including events `TrajectoryCollector` ignores. Use it for debugging, not for scoring.

| Member | Kind | Description |
|---|---|---|
| `events` | `list[EventModel]` | Everything captured so far. |
| `on_event(event)` | **async** | Append an event. |
| `on_event_sync(event)` | sync | Append an event. |
| `reset()` | sync | Clear the buffer. |
| `filter_by_event(event)` | `list[EventModel]` | Filter on `Event`. |
| `filter_by_event_type(event_type)` | `list[EventModel]` | Filter on `EventType`. |
| `filter_by_node(node_name)` | `list[EventModel]` | Filter on node name. |
| `len(collector)` | `int` | Event count. |

```python
from tenxgraph.qa.evaluation import EventCollector
from tenxgraph.runtime.publisher.events import Event

collector = EventCollector()
# register collector.on_event as a callback, run the graph, then:
node_events = collector.filter_by_event(Event.NODE_EXECUTION)
```

#### `PublisherCallback`

Adapts any `BasePublisher` (typically a `TrajectoryCollector`) into an `AfterInvokeCallback`. It builds an `EventModel` per invocation and awaits `publisher.publish()` directly, avoiding the background-task race of the standard publish path. `create_eval_app` and `make_trajectory_callback` wire this up for you; use it directly only for custom callback setups.

| Parameter | Type | Default | Description |
|---|---|---|---|
| `publisher` | `BasePublisher` | required | Destination for the built events. |
| `config` | `dict \| None` | `None` | Reads `thread_id` and `run_id`, stamped onto every event. |

Registered for `InvocationType.AI` it emits `Event.NODE_EXECUTION`; for `InvocationType.TOOL` and `InvocationType.MCP` it emits `Event.TOOL_EXECUTION`. Other invocation types produce no event.

```python
from tenxgraph.qa.evaluation import PublisherCallback, TrajectoryCollector
from tenxgraph.utils.callbacks import CallbackManager, InvocationType

collector = TrajectoryCollector()
callback = PublisherCallback(collector, config={"thread_id": "run-1"})

manager = CallbackManager()
manager.register_after_invoke(InvocationType.AI, callback)
manager.register_after_invoke(InvocationType.TOOL, callback)
```

---

### Common errors

| Error / symptom | Cause | Fix |
|---|---|---|
| `pytest.fail: eval_test decorated function must return (graph, collector) tuple` | The decorated function returned something else. | `return create_eval_app(build_graph())`. |
| `pytest.fail: Eval file not found` | No `eval_file` given and none of the probed paths exist. | Pass an explicit path to `eval_test`. |
| `FileNotFoundError` during test collection | `parametrize_eval_cases` reads the file at import time. | Ensure the path is correct relative to the pytest working directory. |
| `AssertionError: Criterion '...' not found in report` | The criterion name is not in `criterion_stats`. | Use the criterion's `name` (`"tool_trajectory_avg_score"`, not `"trajectory"`), and confirm it was enabled. |
| Empty `ExecutionResult.tool_calls` and `node_visits` | The graph was compiled without the collector's callback manager. | Build the pair with `create_eval_app`, or pass `make_trajectory_callback(collector)[1]` to `compile()`. |
| `AttributeError` on `create_eval_app` | An already-compiled graph was passed. | Pass the uncompiled `StateGraph`. |
| No report files written | `config.reporter.enabled` is `False`, or only the console reporter is on. | Enable `json_report` / `html` / `junit_xml` on `ReporterConfig`. |
| `ReporterOutput.has_errors` is `True` | One reporter raised; the others still ran. | Inspect `ReporterOutput.errors` and the `tenxgraph.evaluation.reporters` logger. |
