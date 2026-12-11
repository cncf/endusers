---
title: Rolling updates for a persistent cloud browser
sidebar_label: Cloudbrowser
architecture:
  organization: Cloudbrowser
  summary: Cloudbrowser provides persistent Chrome desktops for AI agents and browser automation. Tools can attach to a running browser over CDP. An authorized person can watch or operate the same browser through Live View.
  industries:
    - Developer tools
    - browser automation
  tags:
    - kubernetes
    - browser automation
    - websocket
    - rolling updates
  projects:
    - Kubernetes
  sourceUrl: https://github.com/cncf/endusers/issues/2145
  sourceIssue: 2145
  published: 2026-12-02
  updated: 2026-12-03
---

import CNCFProjectCard from '@site/src/components/CNCFProjectCard';

> Submitted by the community via [reference architecture issue #2145](https://github.com/cncf/endusers/issues/2145). Documentation is distributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Relevant CNCF projects

<CNCFProjectCard name={"Kubernetes"} description={"Runs the application and browser connection gateways on DigitalOcean Kubernetes. The browser processes run separately in Cloudflare Sandboxes."} />

## Describe your organisation

Cloudbrowser provides persistent Chrome desktops for AI agents and browser automation. Tools can attach to a running browser over CDP. An authorized person can watch or operate the same browser through Live View.

## Brief overview of your architecture and any potential goals you are trying to achieve with it?

How do you roll out the web application when its users hold long-lived browser connections? Cloudbrowser runs two application replicas on Kubernetes and runs each Chrome desktop separately in a Cloudflare Sandbox. The application authenticates requests and routes CDP and desktop connections. PostgreSQL coordinates lifecycle operations across the application replicas, and private R2 backups carry Chrome profiles across browser pauses and image upgrades. The architecture separates three outcomes that can be tested independently: accepting a new connection, reconnecting a transport that was interrupted by an application rollout, and restoring the saved browser profile after a browser pause. [Public CDP connection guide](https://cloudbrowser.tv/docs/connections)

## Can you expand on why you are using those projects/services?

Kubernetes manages application availability during rollout. The Deployment uses readiness checks, two replicas, maxUnavailable=0, and maxSurge=1. A pre-stop delay gives the ingress time to remove the outgoing pod. Chrome lifecycle and profile storage stay outside the pod. This lets the connection clients reattach when an application pod is replaced.

## What has worked well?

One November production rollout returned HTTP 200 on all 90 sampled health requests. A separate synthetic browser test completed two pause/resume cycles, reconnected through the original CDP URL, retained a test cookie, and received desktop pixels. These were bounded checks of specific paths.

## What has not worked well?

Existing WebSocket streams can close when an application pod exits. A separate rollout sample returned 89 successful health responses and one client timeout whose cause was undetermined. Health probes alone cannot measure stream continuity. Browser resume and transport reconnection also need their own checks.

## What sort of "glue" have you had to develop to enable usage of your architecture?

The application serializes lifecycle operations in PostgreSQL and associates each live connection with one browser runtime generation. Clients reconnect through their existing authorized link when the transport drops. The browser runtime waits for Chrome to exit before saving its profile. During an image upgrade the restore path can use the portable R2 backup. [Pause and resume behavior](https://cloudbrowser.tv/blog/pause-resume)

## Has your architecture evolved? What lessons did you learn from previous iterations?

The application originally used one Kubernetes replica with a Recreate deployment strategy. The rollout moved to two application replicas with readiness gating and connection draining. A browser's own lifecycle remains separate from rolling application releases. The main lesson was to verify connection recovery and profile recovery separately.

## What's next for your architecture? What are you looking to do next?

For review, the proposed write-up can include a high-level component diagram and a checklist for testing these three paths using disposable Chrome sessions. The submission comes from the Cloudbrowser product team, with AI assistance in drafting.
