# Plug Scheduler

Plug updates this section automatically. Keep local instructions outside the marked section.

## Start here

Work on the target machine as the job account. The worker runs independently of Plug.
Run `scheduler status` and check the account, root, installation, startup mode and worker state before changing anything.
The examples use `scheduler` as shorthand for the installed executable. In PowerShell run
`& "$HOME\.plug-scheduler\bin\scheduler.exe" status`. On Linux use `"$HOME/.plug-scheduler/bin/scheduler" status`.
Use `scheduler help` for commands and `scheduler schema` for the installed JSON schema. Read JSON results and check exit codes.

## Create a paused job

Save this UTF-8 draft as `review.json` outside the watched `jobs/` folder. Replace `cwd` with the absolute
path of a real checkout on this machine, for example `"C:\\Code\\project"` on Windows. Use a unique filename-safe
display name as `id`. The worker stores it in `jobs/<id>.json`.

```json
{
  "version": 1,
  "id": "Morning review",
  "enabled": false,
  "cwd": "/home/dev/project",
  "schedule": {"cron": "0 9 * * 1-5", "zone": "America/Chicago"},
  "missed": "skip",
  "timeoutSeconds": 300,
  "action": {"type": "command", "program": "git", "args": ["status", "--short"]}
}
```

1. Check `scheduler list`, then run `scheduler validate review.json` and `scheduler preview review.json`.
   Verify the resolved command, folder and next times. Preview does not execute the job.
2. Run `scheduler apply review.json --if-absent`. Use `scheduler show "Morning review"` to read `definition.revision`.
3. For an authorized test, use `scheduler run "Morning review" --request-id review-001 --revision HASH`.
   Replace HASH with the current revision. Use a new request ID for each intended run. After a lost reply,
   check history and reuse the same ID for a retry. A manual run leaves the schedule unchanged.
4. To enable scheduling use `scheduler resume "Morning review" --revision HASH`. Check the next run with
   `scheduler show "Morning review"`. Re-read after every change or conflict. Never overwrite an unexpected revision.

## Schedules and actions

Choose exactly one schedule. Use five cron fields and an IANA time zone as above, a future RFC 3339
`{"at":"2030-01-02T09:00:00-06:00"}`, or an anchored interval such as
`{"start":"2030-01-02T15:00:00Z","intervalSeconds":3600}`. Adjust the dates for this machine.
`missed` defaults to `latest` for a single catch-up after downtime. Use `skip` to omit missed runs.

- Commands take literal arguments. Scripts use an interpreter, for example
  `{"type":"script","interpreter":"python","file":"scripts/report.py","args":["--brief"]}`.
  Both default to `background`. Use `"mode":"desktop"` to run in the signed-in desktop session.
  Both track the started process until exit, capture output and support cancellation and timeouts.
  A program that hands work to an existing app can exit before that app finishes. Older workers report
  only `launched`. Check `trackedDesktop` in `scheduler status` before relying on completion.
- For an AI job use `{"type":"harness","program":"codex","mode":"batch","promptFile":"prompts/review.md"}`.
  Use `codex`, `claude`, `pi` or `omp` with exactly one of `prompt` and `promptFile`. Use `batch` (One-shot) for a fresh
  conversation per run or `continuing` to reuse one, including manual follow-ups. History can reopen
  the captured session in its original directory. Check `harnesses` and `harnessCapabilities` in status on the target.
  Codex and Claude Code also support `interactive` for a persistent
  Herdr terminal with a reachable core. Check credentials and executable availability in the worker account.
- Configure unattended AI directly. Set `desktop` to true for a signed-in session, `model` for a model
  override and `manualPromptFile` for separate Run now instructions. Claude Code accepts `maxTurns`
  and an `allowedTools` list of permission rules. Use `env` in JSON for non-secret environment values.
  Update the worker first and check `sessionOptions` in status.
- For a finite sequence set `schedule.dates` to an increasing array of RFC 3339 times. The worker runs
  the first date only on its target-local day. Each scheduled success removes that date or pauses
  the job after the last date. Run now leaves the dates intact. Review missed or failed dates before
  proceeding. For an ordinary single run use `schedule.at`.
- Relative script and prompt files resolve from this Scheduler root. Keep secrets out of prompts, arguments
  and definitions. The Windows boot task lacks network credentials. A sign-in task needs an interactive session.
  Linux boot scheduling needs a systemd user service with lingering.

## Run context

Commands and scripts receive `PLUG_SCHEDULER_TRIGGER` (`manual`, `schedule` or `catch-up`),
`PLUG_SCHEDULER_JOB_ID` (job name) and `PLUG_SCHEDULER_RUN_ID` (history ID) in background and desktop mode.
Only advance schedules and occurrence counters for `schedule` and `catch-up`. A manual run does the work
without consuming a scheduled occurrence. Check the trigger explicitly before changing a schedule.

A wrapper can enable Resume conversation in History. After a supported assistant succeeds in the job
directory, write UTF-8 JSON such as `{"harness":"claude","sessionId":"<UUID>"}` to the path in
`PLUG_SCHEDULER_SESSION_FILE` before exiting. This optional file belongs to this run only. Use the
actual conversation UUID. Keep output on stdout. Older workers omit this variable.

Plug prepends the trigger to built-in batch, continuing and interactive agent prompts. Manual prompts tell the agent
to leave the job, schedule and counters unchanged. These instructions do not restrict tool access.
If a script launches its own agent, pass the context along and guard any changes in the script itself.

## Edit and inspect

Use `scheduler apply review.json --revision HASH` for changes. For a rename, change the draft ID and add
`--from "Morning review"` to retain history. Use `scheduler pause "Morning review" --revision HASH` to stop
future launches. Removing a job with `scheduler remove "Morning review" --revision HASH` preserves history.
Use the CLI instead of editing worker state, locks or shared logs.

- `scheduler history "Morning review" --limit 20` shows recent outcomes. Omit the job for all jobs.
  Read `scheduler logs RUN_ID --offset 0` by run ID. Check for more pages, expired output and truncation.
  To interrupt an active run use `scheduler cancel RUN_ID`, then verify the outcome in history.
- Logs and final replies can contain sensitive data. Review `scheduler status` for `retention.policy` and usage.
  To change limits, edit a copy of the policy and use `scheduler retention limits.json --revision HASH` with
  `retention.revision`. History days must cover output days. Lower limits can delete data immediately.
- Only clear data when requested. Check the target and scope in `retention.usage`. For output only, use
  `scheduler clear-output "Morning review" --revision HASH` with that job's `revision`. To delete finished records
  and their output use `scheduler clear-history "Morning review" --revision HASH` with its `historyRevision`.
  Omitting the job targets all idle jobs and requires the empty key's revision. Active jobs are skipped.
