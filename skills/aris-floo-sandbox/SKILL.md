---
name: aris-floo-sandbox
description: "Run experiments and code in Floo sandboxes — isolated code execution with no local Docker and no SSH. Use when user says \"floo sandbox\", \"run in a sandbox\", \"floo run\", \"isolated execution\", \"run on floo\", or needs a disposable remote environment for experiments."
argument-hint: "[task-description]"
allowed-tools: Bash(*), Read, Grep, Glob, Edit, Write, Agent
license: MIT
metadata:
  author: wanshuiyin/ARIS
  version: "1.0.0"
---

# Floo Sandboxes — Isolated Experiment Execution

Task: $ARGUMENTS

## Overview

**Floo** runs isolated code-execution sandboxes through its API. Key advantages over local or SSH-based execution:
- **Zero local setup**: no Docker daemon, no SSH keys, no instance management. `pip install floo-sandbox` → set one env var → run code.
- **Isolation by default**: every run gets a fresh sandbox. Untrusted or destructive experiment code never touches the host machine.
- **Modal-shaped SDK**: the `floo-sandbox` Python SDK mirrors the Modal sandbox API (`App`, `Image`, `Sandbox.create`, `exec`), so code written against Modal's sandbox surface ports by changing the import: `import floo_sandbox as modal`.
- **Files without a machine**: a sandbox's files live in Floo storage; a micro-VM exists only while a command runs, so idle sandboxes do not burn compute.

**Best for**: Running experiment, evaluation, or reproduction code that should not run on the user's machine: dependency-heavy setups, untrusted third-party code, parallel benchmark sweeps, and quick one-off scripts that need a clean environment every time.

**Trade-off**: Floo sandboxes are CPU-oriented isolated execution, not a GPU cloud. For GPU training or inference, use `/aris-serverless-modal` or `/aris-vast-gpu` instead.

## Authentication

```bash
pip install floo-sandbox
export FLOO_API_KEY=<your Floo API key>   # the SDK reads FLOO_API_KEY
# Optional, when the key belongs to more than one org:
export FLOO_ORG_ID=<org id>
```

- Get a key: sign up at https://getfloo.com and create an API key for your account.
- Floo offers a 7-day free trial.
- The SDK raises `AuthError` ("No floo API key: set FLOO_API_KEY") when the variable is missing, so check it before the first run: `test -n "$FLOO_API_KEY" && echo set`.

> **SECURITY WARNING**: Treat `FLOO_API_KEY` like a password. Set it in your shell or a secrets manager, never commit it to a repo, and never paste it into experiment code that gets shared.

## Workflow

### Step 1: Analyze Task → Pick Image and Limits

Decide what the run needs before creating the sandbox:
- **Dependencies**: list the pip packages the code needs; they go into the `Image`, not an install step inside the sandbox.
- **Resources**: `cpu` and `memory` on `Sandbox.create` each take a number or a `(request, limit)` pair.
- **Time**: `timeout` is in seconds (default 300). Set it explicitly for anything longer than a quick script.
- **Network**: sandboxes can be locked down with `block_network=True`, or restricted with `outbound_domain_allowlist` / `outbound_cidr_allowlist`. Default to blocked or allowlisted network for untrusted code.

### Step 2: Write the Runner Script

#### Pattern A: One-Shot Command (evaluation, benchmark, reproduction)

The most common pattern for `aris-run-experiment` integration. Runs a command in a fresh sandbox and reads its output:

```python
import floo_sandbox as modal

app = modal.App.lookup("aris-experiments", create_if_missing=True)
image = modal.Image.debian_slim(python_version="3.11").pip_install(
    "numpy", "scikit-learn", "datasets"
)

sb = modal.Sandbox.create(app=app, image=image, timeout=3600)
try:
    process = sb.exec("python", "-c", "import sklearn; print(sklearn.__version__)")
    process.wait()
    print(process.stdout.read())
finally:
    sb.terminate()
```

Run: `python runner.py`

#### Pattern B: Run a Local Script in the Sandbox

Write the experiment script into the sandbox filesystem, then execute it:

```python
import sys

import floo_sandbox as modal

app = modal.App.lookup("aris-experiments", create_if_missing=True)
image = modal.Image.debian_slim(python_version="3.11").pip_install("torch", "transformers")

sb = modal.Sandbox.create(app=app, image=image, timeout=3600 * 2)
try:
    sb.filesystem().copy_from_local("train.py", "/workspace/train.py")
    process = sb.exec("python", "/workspace/train.py", "--epochs", "3")
    process.wait()
    print(process.stdout.read())
    print(process.stderr.read(), file=sys.stderr)
finally:
    sb.terminate()
```

#### Pattern C: Parallel Sweep (map over configs)

One sandbox per config, so runs cannot interfere with each other:

```python
import floo_sandbox as modal

app = modal.App.lookup("aris-sweep", create_if_missing=True)
image = modal.Image.debian_slim(python_version="3.11").pip_install("numpy")

def run_one(config: dict) -> dict:
    sb = modal.Sandbox.create(app=app, image=image, timeout=1800)
    try:
        p = sb.exec("python", "-c", f"print(evaluate({config!r}))")
        p.wait()
        return {"config": config, "output": p.stdout.read()}
    finally:
        sb.terminate()

results = [run_one(c) for c in configs]  # fan out with threads for real parallelism
```

#### Pattern D: Locked-Down Run for Untrusted Code

```python
sb = modal.Sandbox.create(
    app=app,
    image=image,
    timeout=600,
    block_network=True,          # no network at all, or:
    # outbound_domain_allowlist=["huggingface.co", "*.huggingface.co"],
)
```

#### Pattern E: Serve from a Sandbox (tunnels)

Ports listed in `encrypted_ports` are each served on a public HTTPS name:

```python
sb = modal.Sandbox.create("python", "-m", "http.server", "8000",
                          app=app, image=image, encrypted_ports=[8000])
tunnels = sb.tunnels()
print(tunnels[8000].url)  # public HTTPS URL of the forwarded port
```

### Step 3: Run

```bash
export FLOO_API_KEY=<your Floo API key>
python runner.py
```

### Step 4: Collect Results

- **Stdout/stderr**: `process.stdout.read()` / `process.stderr.read()` after `process.wait()` — the common case for evaluations and benchmarks.
- **Files**: read result files back out of the sandbox before terminating, e.g. `sb.filesystem().read_text("/workspace/results.json")` or `sb.filesystem().copy_to_local("/workspace/results.json", "./results.json")`, or mount a `modal.Volume` at creation time for persistent outputs shared across runs.
- **Snapshots**: `sb.snapshot_filesystem()` returns an `Image` capturing the sandbox filesystem, so a later sandbox can start from the exact state a run produced.

### Step 5: Cleanup

Always terminate in a `finally` block (Patterns A-C do this). A sandbox also ends on its `timeout`, but an explicit `sb.terminate()` frees it immediately and makes leaked sandboxes obvious in the code.

```python
sb.terminate()  # returns the sandbox's exit code, or None while it is still running
```

## API Reference (floo-sandbox)

```python
import floo_sandbox as modal

app = modal.App.lookup("name", create_if_missing=True)
image = modal.Image.debian_slim(python_version="3.11").pip_install("pkg", ...)
sb = modal.Sandbox.create(*args, app=app, image=image, timeout=300,
                          cpu=..., memory=..., env={...}, secrets=[...],
                          block_network=False,
                          outbound_domain_allowlist=[...],
                          encrypted_ports=[...], volumes={...})
p = sb.exec("cmd", *args)   # -> process; p.wait(); p.stdout.read(); p.stderr.read()
fs = sb.filesystem()        # fs.write_text/read_text, fs.copy_from_local/copy_to_local
sb.tunnels()                # {port: Tunnel} for encrypted_ports; Tunnel.url is the HTTPS URL
sb.snapshot_filesystem()    # -> Image of the current filesystem
sb.poll()                   # exit code or None
sb.terminate()              # end the sandbox
```

Environment variables: `FLOO_API_KEY` (required), `FLOO_ORG_ID` (optional, picks the org when a key spans several), `FLOO_API_URL` (optional, overrides the API endpoint).

## Key Tips

- Declare dependencies in the `Image`, never with an in-sandbox `pip install` step: the image is cached and the run stays reproducible.
- One sandbox per run keeps experiments hermetic; reuse a sandbox only when the task is explicitly iterative.
- Set `timeout` on every create call; the 300s default kills long training or evaluation runs mid-flight.
- Pass secrets with `secrets=[modal.Secret.from_name("...")]` or `env={...}` at create time, not by writing them into files inside the sandbox.
- `.aio` forms exist for async callers: `await sb.exec.aio(...)`, `await process.wait.aio()`.

## Composing with Other Skills

```
/aris-run-experiment "eval on dataset X"   <- detects sandbox: floo, calls /aris-floo-sandbox
  -> /aris-floo-sandbox                    <- builds image, creates sandbox, runs, collects output
  -> Results returned via stdout or read back from the sandbox filesystem
  -> Sandbox terminated in a finally block (no leak step needed)

/aris-floo-sandbox                         <- standalone: any isolated code execution
/aris-floo-sandbox "reproduce repo Y"      <- untrusted third-party code, network blocked
```

## CLAUDE.md Example

```markdown
## Floo Sandbox
- sandbox: floo              # tells run-experiment to use Floo sandboxes
- floo_timeout: 3600         # optional: max seconds per run (default: 300)
- floo_block_network: true   # optional: no network for untrusted code (default: false)
```

No Docker daemon, no SSH keys, no instance management needed. Just `pip install floo-sandbox` and set `FLOO_API_KEY`.

## Documentation

- Floo: https://getfloo.com
- MCP and API docs: https://getfloo.com/docs/guides/mcp
- SDK: https://pypi.org/project/floo-sandbox/
