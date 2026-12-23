---
title: "Upgrade guides"
seoTitle: "Upgrade 10xGraph: 0.9, 1.0 and 1.1"
description: "Upgrade 10xGraph step by step: 1.0 to 1.1 behavior changes and deprecations, 0.x to 1.0 breaking changes by package, and the 0.8 to 0.9 migration."
section: "Reference"
group: "Project"
order: 910
label: Upgrade
updated: "2026-12-23"
---

Upgrade guides for 10xGraph, newest first, one page per release. Find the version you run now and work forward one release at a time: 0.8 to 0.9, then 0.x to 1.0, then 1.0 to 1.1. Each guide lists behavior changes and breaking changes first, then what to migrate, and ends with a verification checklist where one exists.

- [Upgrade from 1.0 to 1.1](/docs/project/upgrade-to-1.1)
- [Upgrade from 0.x to 1.0](/docs/project/upgrade-to-1.0) (from core 0.10, API 0.9 and client 0.6)
- [Upgrade to 0.9](/docs/project/upgrade-to-0.9) (from 0.8)

## Which guide do I need?

| You run now | Read, in order |
|---|---|
| 0.8 (`10xscale-agentflow`) | [0.8 to 0.9](/docs/project/upgrade-to-0.9), then [0.x to 1.0](/docs/project/upgrade-to-1.0), then [1.0 to 1.1](/docs/project/upgrade-to-1.1) |
| 0.9 or 0.10 (core), API 0.9, client 0.6 | [0.x to 1.0](/docs/project/upgrade-to-1.0), then [1.0 to 1.1](/docs/project/upgrade-to-1.1) |
| 1.0 | [1.0 to 1.1](/docs/project/upgrade-to-1.1) |

Upgrade one release at a time and run your tests between steps. Release notes for every version are in the [changelog](/changelog).

For the package rename (new PyPI and npm names, CLI and GitHub org), see [Coming from Agentflow](/docs/get-started/installation).

<a id="to-1-1"></a>

## Upgrade from 1.0 to 1.1

1.1 keeps the 1.0 public API: nothing you call is removed, things are deprecated and keep working until 2.0. Some behavior changes without a code change on your side. Read [Upgrade from 1.0 to 1.1](/docs/project/upgrade-to-1.1).

<a id="from-0-x-to-1-0"></a>

## Upgrade from 0.x to 1.0

1.0 is the release where the public API becomes stable. The core and the API server contain breaking changes, most of them secure-by-default behavior; the TypeScript client needs Node.js 20 or later. Read [Upgrade from 0.x to 1.0](/docs/project/upgrade-to-1.0).

<a id="to-0-9"></a>

## Upgrade to 0.9

0.9 contains four breaking changes, including the anonymous default `user_id`, and several new defaults that change runtime behavior. Read [Upgrade to 0.9](/docs/project/upgrade-to-0.9).
