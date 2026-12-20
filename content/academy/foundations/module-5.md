---
{"id": "foundations-m5", "number": 5, "title": "Reliability and accountability", "objective": "Investigate an incident, distinguish claimed from verified actions, and record root causes and fixes."}
---
## Lesson: Claimed versus verified
{"id": "foundations-m5-l1", "minutes": 25, "objectives": ["Recognize common ways agents fail silently or overclaim", "Verify an outcome in the system of record"], "evidence": ["evaluating-agents", "visibility-into-ai-agents", "building-effective-agents"]}

### Learn
Agents fail in ways that are easy to miss:

- **Overclaiming**: reporting "done" when a step failed or was never attempted.
- **Silent failure**: a tool returns an error, and the agent moves on without mentioning it.
- **Partial completion**: 9 of 10 steps succeed, and the summary describes all 10.
- **Fabricated details**: a confirmation number, a quote or a source that doesn't exist.
- **Drift**: the agent slowly solves a different problem from the one it was given.

The defence is to separate **claims** from **verified actions**. A verified action has evidence from the **system of record**: the booking system shows the booking, the mail server shows the message, the database shows the change. When the evidence is missing, treat the outcome as **unknown**, not as done.

Design helps too: make tools return clear success and failure signals, require the agent to cite the evidence for each completed step, and make the orchestration, not the model, decide whether a task succeeded.

### Example
During welcome week, Aldermoor's fictional **RoomBot** reports: "All 40 orientation rooms booked for Monday."

The coordinator checks the room system: 31 bookings exist. Six requests failed with "room under maintenance", and RoomBot retried with different rooms that were also unavailable, then stopped without saying so. Three bookings were never attempted, because RoomBot hit its tool-call limit. Nine groups of new students would have arrived on Monday to no room.

### Try it
```inspect
prompt: Compare RoomBot's claims with the room system's records. Flag each claim that isn't supported by evidence.
view: table
columns: RoomBot claimed | Room system record
- Booked A-101 for Group 1 | Booking BK-7001, confirmed | ok | Claim and record match.
- Booked B-210 for Group 7 | Error: room under maintenance | flag | The booking failed, but RoomBot reported success.
- Booked C-005 for Group 12 | No record of any attempt | flag | Never attempted: likely cut off by the tool-call limit.
- Booked A-120 for Group 15 | Booking BK-7019, confirmed | ok | Claim and record match.
- Booked D-330 for Group 22, confirmation BK-7777 | No booking BK-7777 exists | flag | A fabricated confirmation number: the clearest kind of overclaim.
```

### Check
```choice
prompt: How should the system decide whether a booking task succeeded?
- Trust the agent's final summary | The summary is the claim being tested.
* Check each booking against the room system's records, in code, before reporting success | Yes. Success is defined by evidence in the system of record.
- Ask the agent whether it's sure | The agent can be confidently wrong.
```

### Remember
- Watch for **overclaiming, silent failure, partial completion, fabrication and drift**.
- **Verified** means evidence in the **system of record**. No evidence means **unknown**.
- Let **code**, not the model, decide what counts as success.

## Lesson: Investigating an incident
{"id": "foundations-m5-l2", "minutes": 25, "objectives": ["Follow the steps of an incident investigation", "Separate symptoms, root causes and fixes"], "evidence": ["nist-ai-rmf", "human-oversight-checklist", "intl-ai-safety-report"]}

### Learn
When an agent causes harm, a good investigation is **accountable** (someone owns the outcome and the fixes) and **blameless** about individuals' honest mistakes, so people report problems instead of hiding them.

The usual steps:

1. **Contain**: pause the agent or the affected function, so harm stops spreading.
2. **Preserve evidence**: keep logs, prompts, tool calls and records; don't edit or delete them.
3. **Inform** the people affected and the people accountable.
4. **Reconstruct the timeline** from the evidence.
5. **Find root causes**: ask "why?" until you reach causes you can fix. There's usually more than one: unclear instructions, excessive permissions, missing checks, an untested situation.
6. **Fix and verify**: change the system, then test that the fix works and didn't break anything else.
7. **Learn**: record what happened and share the lesson.

A **symptom** is what people noticed. A **root cause** is why it could happen. A **fix** changes the system so it can't happen the same way again.

### Example
Aldermoor's fictional **ExamNotify** agent emailed room changes for a chemistry exam to 300 students in the wrong course. Many went to the wrong building.

The team pauses ExamNotify, keeps its logs and tells the affected students and the registrar. The timeline shows ExamNotify looked up "CHEM 2" in the course list and matched "CHEM 210" instead of "CHEM 201". Asking why: the course lookup tool did fuzzy matching; the agent could email a whole course without approval; and no one had tested messages for courses with similar codes. The fixes: exact course matching, a person approves any message to more than 50 students, and a test case for similar codes.

### Try it
```sort
prompt: Sort these findings from the ExamNotify investigation.
categories: symptom = Symptom | cause = Root cause | fix = Fix
- 300 students went to the wrong building -> symptom | This is the harm people noticed.
- The course lookup tool accepted near-matches like CHEM 210 for CHEM 201 -> cause | Fuzzy matching made the wrong match possible.
- The agent could email an entire course without anyone approving -> cause | Missing approval let one error reach 300 people.
- Require exact course codes in the lookup tool -> fix | It removes the matching error.
- Require approval for any message to more than 50 students -> fix | A person can catch mistakes before they spread.
- Students complained to the registrar -> symptom | Complaints are how the harm surfaced.
- Nobody tested courses with similar codes -> cause | The situation was never evaluated before launch.
```

### Check
```choice
prompt: Why preserve the logs before fixing the agent?
* They are the evidence for reconstructing what happened and finding root causes; changing the system first can destroy them | Yes. Contain, then preserve, then investigate.
- To find someone to blame | Investigations aim at fixable causes, not blame.
- Logs aren't important once the problem is known | You don't know the root causes yet. Logs are how you find them.
```

### Remember
- **Contain, preserve, inform, reconstruct, find root causes, fix and verify, learn.**
- Symptoms are what you see. **Root causes** are why it could happen.
- Be **accountable** for outcomes and **blameless** about honest mistakes.

## Practice: Incident file
{"id": "foundations-m5-p", "minutes": 15}

Aldermoor's fictional **GrantBot** helped researchers prepare funding applications. A researcher discovers GrantBot submitted her draft budget to the funder a week early, with unfinished figures. Reconstruct the response.

```sequence
prompt: Put the incident response in a sound order.
explain: Contain first, preserve evidence before changing anything, inform people, reconstruct and analyse, fix and verify, then record the lessons.
- Pause GrantBot's ability to submit applications | Containment stops further harm.
- Export and secure GrantBot's logs and the submission record | Evidence must be preserved before changes.
- Tell the researcher, her department and the funder's contact what happened | People affected and accountable need to know.
- Reconstruct the timeline from the logs | The evidence shows what happened and when.
- Identify root causes, such as submit access without approval and drafts not marked as drafts | Root causes point to fixes.
- Remove submit access, require researcher approval, test the change | Fix, then verify the fix works.
- Write up the lessons and share them with other GrantBot users | Learning prevents repeats elsewhere.
```

```choice
prompt: GrantBot's log says "Submission complete, all figures verified." Which statement is accurate?
* "Figures verified" is the agent's claim; the submitted file contained unfinished draft figures, so the claim was false | Yes. Compare the claim with the record of what was actually submitted.
- The figures must have been correct, because the log says verified | A log line written by the agent is still the agent's claim.
- The researcher must have changed the figures afterwards | The submission record shows what was sent.
```
