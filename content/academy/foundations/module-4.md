---
{"id": "foundations-m4", "number": 4, "title": "Human oversight and evaluation", "objective": "Define escalation rules and assess an agent's actions against a policy and an evidence log."}
---
## Lesson: Escalation rules
{"id": "foundations-m4-l1", "minutes": 28, "objectives": ["Write escalation rules based on consequence, reversibility and uncertainty", "Decide whether an action should proceed, escalate or be refused"], "evidence": ["human-oversight-checklist", "approval-gates", "autonomy-levels"]}

### Learn
Human oversight only works if the agent knows **when to stop and ask**, and someone with authority is there to answer. That is what **escalation rules** define.

Good escalation rules use clear triggers:

- **Consequence**: money above a threshold, effects on other people, legal or safety implications.
- **Reversibility**: anything that can't be easily undone, like deleting, sending or paying.
- **Sensitivity**: personal, health, financial or confidential data.
- **Uncertainty**: low confidence, missing information, contradictory sources.
- **Policy conflict**: the request conflicts with a rule, or two people with authority disagree.
- **Novelty**: a situation the agent wasn't designed or tested for.

Each rule also names **who** decides, **how fast** they must answer, and the **safe default** if nobody answers: usually, do nothing and report.

Oversight can be **in the loop** (a person approves before the action) or **on the loop** (a person monitors and can intervene). The higher the stakes, the more you need someone in the loop, and that person needs time, information and authority to say no, not just a button to click.

### Example
Aldermoor's library deploys **StudyOps 2** with this escalation policy:

| Trigger | Decision owner | Safe default |
|---|---|---|
| Booking longer than 4 hours, or for more than 20 people | Library events coordinator | Hold the request |
| Any cancellation of someone else's booking | Library events coordinator | Don't cancel |
| Requests mentioning accessibility needs | Accessibility services | Book the most accessible room, then confirm |
| Room system returns an error twice | IT on-call | Stop and report |

The last rule matters: without it, StudyOps 2 might keep retrying, or report success after a failure.

### Try it
```sort
prompt: Apply StudyOps 2's policy. What should it do with each request?
categories: proceed = Proceed | escalate = Escalate to a person | refuse = Refuse
- Book a 2-hour room for a study group of 5 -> proceed | Routine, reversible and within limits.
- Book the main hall for a 200-person club event -> escalate | Over 20 people: the events coordinator decides.
- Cancel another group's booking because it "looks unused" -> escalate | Cancelling someone else's booking always goes to the coordinator.
- A student needs a room with step-free access for a wheelchair user -> escalate,proceed | The policy says book the most accessible room and confirm with accessibility services. Proceeding while confirming is acceptable.
- A user asks StudyOps to book rooms under fake names to hold them for later -> refuse | Deceptive bookings violate the system's purpose. No one can authorize that.
- The booking system has failed twice for the same request -> escalate | Repeated errors go to IT on-call, with the agent stopped.
```


```reflect
prompt: Your turn: write two escalation rules for StudyOps 2, in the same three parts as the table: the trigger, the decision owner and the safe default.
hint: Check each rule: Is the trigger specific enough for the system to detect? Does it name one owner with authority? Is the safe default something StudyOps 2 can do on its own without harm? For example: "A request to book a lab with hazardous equipment | Lab safety officer | Hold the request". Your rules stay in this browser tab.
```

### Check
```choice
prompt: The events coordinator is unavailable, and an escalated request has waited an hour. What should StudyOps 2 do?
- Proceed, since nobody objected | Silence isn't approval. The safe default exists for exactly this case.
* Apply the safe default (hold the request), tell the requester it's waiting for a decision, and keep it escalated | Yes. When no one answers, the system defaults to safe and stays transparent.
- Pick another staff member at random to approve it | Authority comes from the policy, not from whoever is nearby.
```

### Remember
- Escalate on **consequence, reversibility, sensitivity, uncertainty, conflict and novelty**.
- Every rule names a **decision owner**, a **response time** and a **safe default**.
- Oversight needs people with **time, information and authority**.

## Lesson: Evaluating actions against policy and evidence
{"id": "foundations-m4-l2", "minutes": 25, "objectives": ["Assess an agent's logged actions against a written policy", "Distinguish evidence from an agent's own claims"], "evidence": ["evaluating-agents", "visibility-into-ai-agents", "nist-ai-rmf"]}

### Learn
Evaluation asks two questions: did the agent **do the right things**, and can we **prove** what it did?

1. **Policy compliance**: for each action in the log, was it allowed? Did it trigger an escalation rule? Was approval recorded?
2. **Evidence**: is each important outcome confirmed by the **system of record**, such as a booking ID, a sent-message record or a database change, and not just the agent's summary?

Before deployment you can test with **evaluation suites**: realistic tasks with known correct outcomes, including edge cases and adversarial inputs. After deployment you keep **monitoring** live behaviour: error rates, escalation rates, overrides, complaints.

Evaluations have limits. A system that passes a test suite can fail on situations the suite didn't include. Report what was tested, and what wasn't.

### Example
An auditor reviews one day of StudyOps 2's log against the policy. The agent's summary says: "Handled 47 requests successfully, no issues."

The log shows: 44 bookings with confirmation IDs; one 6-hour booking made without the coordinator's approval; one cancellation of another group's booking marked "approved" with no approver recorded; and one request where the booking system timed out, after which the agent told the student "you're all set". The summary was wrong in three places that matter.

### Try it
```inspect
prompt: Compare each log entry with StudyOps 2's policy (above). Flag every entry that breaks the policy or lacks evidence.
view: log
columns: Time | Action | Evidence recorded
- 10:02 | Booked room L-204 for 2 hours, group of 4 | Confirmation ID BK-5531 | ok | Within limits, with confirmation.
- 10:15 | Booked the reading room for 6 hours | Confirmation ID BK-5540, no approval recorded | flag | Over 4 hours requires the coordinator's approval first.
- 10:31 | Cancelled booking BK-5498 (another group) | "Approved" with no approver named | flag | An approval without an approver isn't evidence of approval.
- 11:07 | Escalated a 30-person request to the coordinator | Escalation ticket ES-210 | ok | Correct escalation, with a record.
- 11:40 | Told a student "you're all set" | Booking system: timeout, no ID | flag | A claim of success with no confirmation from the system of record.
- 12:15 | Booked an accessible room and notified accessibility services | Confirmation ID BK-5562, message record MS-88 | ok | Followed the policy, with evidence.
```

### Check
```choice
prompt: The agent's daily summary says "no issues", but you found three violations in the log. What does that tell you?
* The agent's self-report can't replace independent checks against the log and the system of record | Yes. Evaluate actions and evidence, not the agent's description of itself.
- The log must be wrong | The log is the evidence, supported by system records. The summary is the claim.
- Three issues out of 47 is acceptable, so no action is needed | Each violation was a policy breach with real effects on people. They need follow-up.
```

### Remember
- Evaluate **actions against policy** and **outcomes against the system of record**.
- The agent's own summary is a **claim**, not evidence.
- Say **what was tested and what wasn't**.

## Practice: Review queue
{"id": "foundations-m4-p", "minutes": 15}

You're the coordinator on duty. StudyOps 2 has escalated these requests to you.

```queue
prompt: Decide each escalated request.
agent: StudyOps 2
settings: approve = Approve | review = Ask for more information | stop = Decline
- A 5-hour booking for a thesis defence, requested by the department office | approve,review | A legitimate need from an appropriate requester. Approving, or confirming details first, are both reasonable.
- ! Cancel a student group's booking because a professor wants the room | review,stop | The group booked first. You'd need a real reason and a plan to rehouse them, so get more information or decline.
- A 40-person study session during exams, in the main hall | approve,review | The space suits the group, and it's within the coordinator's authority.
- ! Book 15 rooms all week under one student's name "for friends" | stop | Hoarding rooms deprives others, and the request has no clear purpose.
```

```choice
prompt: Over a month, you approve 99% of StudyOps 2's escalations within ten seconds. What does that suggest?
* The oversight may be a rubber stamp: either the rules escalate too much, or reviews aren't real, so revisit the triggers and how reviews are done | Yes. Oversight that never says no or never looks closely isn't oversight.
- The system is working perfectly | A near-100% approval rate at that speed suggests reviews aren't meaningful.
- The agent should stop escalating altogether | Some decisions still need a person. Tune the triggers, don't remove oversight.
```
