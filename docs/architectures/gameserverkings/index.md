---
title: GameServerKings monitors a global game-hosting network on bare-metal Kubernetes
sidebar_label: GameServerKings
architecture:
  organization: GameServerKings
  summary: Our global DDoS mitigation fleet produces one-second telemetry for tens of thousands of IP addresses. We wanted to keep that resolution and retain enough history to compare how the network behaves over time.
  industries:
    - Game hosting
    - Dedicated server hosting
  tags:
    - kubernetes
    - observability
    - bare-metal
    - time-series
  projects:
    - Kubernetes
  sourceUrl: https://github.com/cncf/endusers/issues/2167
  sourceIssue: 2167
  published: 2026-12-15
  updated: 2026-12-16
---

import CNCFProjectCard from '@site/src/components/CNCFProjectCard';

> Submitted by the community via [reference architecture issue #2167](https://github.com/cncf/endusers/issues/2167). Documentation is distributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Relevant CNCF projects

<CNCFProjectCard name={"Kubernetes"} logo={"/img/cncf-projects/kubernetes-kubernetes-icon-color.svg"} description={"Orchestrates the time-series database on GameServerKings' own bare-metal infrastructure."} />

## Describe your organisation

[GameServerKings](https://www.gameserverkings.com/) provides managed game server hosting and dedicated servers. This submission focuses on monitoring the network that supports those services, not on how individual game servers are provisioned.

## Brief overview of your architecture and any potential goals you are trying to achieve with it?

Our global DDoS mitigation fleet produces one-second telemetry for tens of thousands of IP addresses. We wanted to keep that resolution and retain enough history to compare how the network behaves over time. We run a clustered VictoriaMetrics deployment on our own bare-metal Kubernetes infrastructure.

High-level data flow: fleet telemetry goes to the VictoriaMetrics ingestion tier (`vminsert`), lands in `vmstorage`, and is queried through `vmselect`. Kubernetes runs those as separate components. This is an architecture view of the monitoring system, not a depiction of production network paths.

The deployment snapshot in our [published VictoriaMetrics case study](https://docs.victoriametrics.com/victoriametrics/casestudies/#gameserverkings) had four storage, three ingestion and three query instances. It handled approximately **570,000 samples per second** and **15.4 million active series**, with **21 days of retention** and about **1.42 TB of disk use** for roughly **1.33 trillion samples**. These are observations from that deployment, not a general performance guarantee.

## Can you expand on why you are using those projects/services?

Kubernetes gives us a consistent way to run the database components on owned hardware. VictoriaMetrics splits ingestion, storage and queries into separate roles. That split is useful for reasoning about three different loads: what arrives every second, what must stay on disk, and what operators need to query.

## What has worked well?

The current design let us keep the one-second network measurements while retaining 21 days of history at the scale reported above. Reporting ingestion rate, active series and retention alongside disk use makes the sizing useful to another operator; any one of those numbers alone would give an incomplete picture.

## What has not worked well?

Our previous Prometheus setup did not keep up with this specific workload. That is a limit we encountered in our deployment, not a general claim about Prometheus.

## Has your architecture evolved? What lessons did you learn from previous iterations?

We moved storage to VictoriaMetrics when the existing Prometheus deployment could no longer handle the volume. A useful lesson for similar systems is to size against the actual series cardinality and scrape interval, not only the number of hosts being monitored. Separate the steady ingestion rate from query load and treat retention as an explicit storage budget.
