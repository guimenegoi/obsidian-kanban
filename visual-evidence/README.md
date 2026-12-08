# Visual evidence

Status: awaiting approved baseline and candidate capture. Missing evidence intentionally fails the publication gate.

Store baseline.json, candidate.json, referenced PNG files, and review.json when screenshots differ, using the pinned Mene UI comparator schema. Capture in real Obsidian with synthetic data. Record source commit, artifact SHA-256, runtime, fixture, stable labels, element geometry, theme, viewport, platform, and screenshot SHA-256. Baseline approval requires independent review. Do not approve a capture automatically or substitute a source inventory for runtime evidence.

Capture a committed source revision first; then commit evidence only. CI checks the capture commit is an ancestor and no other tracked source files changed, and checks actual distribution hashes. Distribution files must be available in checkout. The gate uses MENE_UI_TOKEN for the private pinned comparator. For SoC the separate functional validation remains runnable independently; the visual job must pass before considering visual changes approved.
