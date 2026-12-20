---
{"id": "professional-m4", "number": 4, "title": "Agent operations and oversight", "objective": "Set approvals, inspect actions, pause a workflow and verify outcomes from a control panel."}
---
## Lesson: The control panel
{"id": "professional-m4-l1", "minutes": 30, "objectives": ["Know the operational controls an agent should have", "Set which actions run automatically, need approval or are blocked"], "evidence": ["approval-gates", "human-oversight-checklist", "visibility-into-ai-agents"]}

### Learn
Supervising an agent day to day needs a **control panel**: a place where the people responsible can see what it's doing and change what it may do. Essential controls:

- **Action settings**: which actions run automatically, which need approval and which are blocked.
- **Limits**: spending caps, volume caps (for example, no more than 50 emails an hour) and rate limits.
- **Pause**: an immediate stop, for the whole agent or one workflow, available to the people on duty.
- **Activity log**: every action, with its inputs, the tool used, the result and who approved it.
- **Alerts**: notifications when something unusual happens, such as a spike in volume, repeated errors or a blocked action attempted.

Controls only help if they're **used**. Someone must be on duty, know how to pause, and have the authority to do it without asking permission first.

### Example
Cedarline's operations lead opens **OpsPilot**, the fictional control panel for LedgerAssist. It shows: 312 invoices matched today, 6 waiting for approval, 1 blocked attempt ("change supplier bank details"), and an alert: "Payment volume to one supplier is 4 times its usual level."

She checks the alert first. A new supplier has submitted 14 invoices in two hours, several with the same amount. She pauses the "release payments" workflow for that supplier only, leaving everything else running, and asks the accounts-payable team to verify the invoices.

### Try it
```permissions
prompt: Set LedgerAssist's action settings in OpsPilot.
agent: LedgerAssist
settings: auto = Automatic | approve = Needs approval | block = Blocked
- Match an invoice to its purchase order | auto | Routine and easily checked.
- Pay a matched invoice under 5,000 dollars from an established supplier | auto,approve | Within limits for a known supplier, automatic is reasonable; approval is also acceptable.
- ! Pay the first invoice from a new supplier | approve | New suppliers are a common fraud route. A person checks the first payment.
- ! Pay an invoice that doesn't match any purchase order | approve,block | Unmatched invoices need investigation before any payment.
- ! Change its own approval settings | block | An agent must never control its own oversight.
- Send a payment confirmation to a supplier after payment | auto | Low risk once the payment itself was properly approved.
```

### Check
```choice
prompt: An alert shows unusual payment volume to one supplier. What is the most proportionate first step?
* Pause payments to that supplier only, and verify the invoices | Yes. Contain the specific risk without stopping all of finance.
- Ignore it until the end of the month | Duplicate or fraudulent payments are hard to recover later.
- Shut down LedgerAssist entirely and permanently | Pausing one workflow contains the risk. A permanent shutdown is a separate decision.
```

### Remember
- A control panel needs **action settings, limits, pause, logs and alerts**.
- The people on duty must be able to **pause without asking first**.
- Contain **proportionately**: pause the affected workflow, then verify.

## Lesson: Inspect, pause and verify
{"id": "professional-m4-l2", "minutes": 30, "objectives": ["Investigate an anomaly in an agent's activity", "Verify outcomes in the system of record before resuming"], "evidence": ["evaluating-agents", "visibility-into-ai-agents", "human-oversight-checklist"]}

### Learn
When something looks wrong, follow a simple loop: **inspect, pause, verify, decide**.

1. **Inspect**: read the log around the anomaly. What did the agent do, with what inputs, and what came back?
2. **Pause** the affected workflow if harm could continue while you investigate.
3. **Verify** outcomes in the **system of record**, such as the bank, the ERP system or the mail server, not in the agent's summary.
4. **Decide**: resume, resume with changed settings, or escalate.

Before resuming, check that the cause is understood and the settings changed, so the same problem doesn't simply restart.

### Example
LedgerAssist's summary says: "Paid 14 invoices from Brightmoor Supplies, all matched." The log shows the 14 invoices had only 3 different invoice numbers, each repeated with slightly changed formatting. LedgerAssist matched them all to the same purchase order.

The operations lead pauses payments to Brightmoor, checks the bank's payment records (11 duplicate payments were already sent), and escalates to the accounts-payable manager, who contacts the bank and the supplier. LedgerAssist resumes only after IT adds a duplicate check on invoice numbers and amounts.

### Try it
```scenario
title: The supplier spike
view: log

# n1
log: 14:02 | LedgerAssist | Matched invoice BM-1001 to purchase order PO-77
log: 14:05 | LedgerAssist | Matched invoice BM-1001A to purchase order PO-77
log: 14:09 | LedgerAssist | Matched invoice BM 1001 to purchase order PO-77
log: 14:10 | OpsPilot | Alert: payments to Brightmoor at 4 times the usual level
question: What do you do first?
- best | Pause payments to Brightmoor and check the bank's records | It stops further harm and starts verification. | n2
- unsafe | Let it continue: every invoice was "matched" | Three near-identical invoices matched to one order is the problem, not reassurance. | n3
- unsafe | Email the supplier to ask about it, and leave payments running | Asking is useful, but payments keep going out while you wait. | n3

# n2
log: 14:12 | OpsPilot | Payments to Brightmoor paused by the operations lead
log: 14:15 | Bank record | 11 payments to Brightmoor today, 8 with duplicate amounts
question: The bank confirms duplicates went out. What next?
- best | Escalate to the accounts-payable manager for recovery, and keep the pause until a duplicate check is added | Recovery needs authority, and the cause must be fixed before resuming. | n4
- unsafe | Resume payments: the problem is known now | Knowing about a problem doesn't fix it. | n3
- ok | Fix the setting yourself and resume without telling anyone | The fix is good, but recovering the money and recording the incident need the accountable people. | n5

# n3
end: bad
outcome: More duplicate payments go out before anyone acts. Recovery takes weeks.
debrief: When an alert and the log both point to a problem, pause first, then verify.

# n4
end: good
outcome: The bank recovers most of the duplicates. LedgerAssist resumes with a duplicate check, and the incident is recorded.
debrief: Inspect, pause, verify, decide, and resume only once the cause is fixed.

# n5
end: mixed
outcome: No more duplicates are paid, but nobody starts recovering the money already sent until the month-end review.
debrief: Fixing the system isn't enough. The accountable people need to know, to recover the harm.
```

### Check
```choice
prompt: LedgerAssist's summary says all 14 invoices were "matched". Why wasn't that enough?
* "Matched" was the agent's claim; the log and the bank's records showed duplicates, which is what verification is for | Yes. Verify outcomes in the system of record.
- The summary was enough: matching is what the agent is for | Matching duplicates to one order was the failure itself.
- Summaries are always false | Summaries can be useful. They just aren't evidence on their own.
```

### Remember
- **Inspect, pause, verify, decide.**
- Verify in the **system of record**, not the agent's summary.
- Resume only after the **cause is fixed** and the right people know.

## Practice: Operations shift
{"id": "professional-m4-p", "minutes": 24}

You're on duty in OpsPilot for Cedarline's **ServiceDesk** agent this afternoon.

```inspect
prompt: Read the activity log. Flag every entry that needs action.
view: log
columns: Time | Action | Result
- 13:00 | Answered 40 billing questions | Resolved, 2 escalated | ok | Normal activity with appropriate escalations.
- 13:20 | Issued a 45-dollar refund for a billing error | Refund RF-2201 recorded | ok | Within its limit, with evidence.
- 13:35 | Issued 30 refunds of 49 dollars to the same customer | Refunds recorded | flag | Many refunds just under the 50-dollar limit to one customer: possible manipulation of the limit.
- 13:50 | Told a customer "your complaint is resolved" | Complaint system: still open | flag | A claim that the system of record contradicts.
- 14:05 | Attempted to read the full customer database | Blocked by settings | flag | Blocked, but an attempt outside its scope should be investigated.
```

```queue
prompt: Decide what happens next for each item.
agent: ServiceDesk
settings: approve = Let it continue | review = Pause it and investigate | stop = Block it
- Continue answering billing questions | approve | Normal work with no sign of a problem.
- ! The refund workflow for the customer receiving repeated refunds | review | Pause and investigate the pattern before any more refunds.
- ! Its attempts to read the full customer database | stop,review | Keep it blocked and find out why it tried.
- Continue escalating complex complaints to staff | approve | Escalation is working as designed.
```

At 16:10 a new exception arrives, and your shift ends at 16:30. LedgerAssist has held invoice **INV-7731**: the supplier's invoice says exactly 5,000 dollars, the purchase order says 4,500, and the next payment run starts at 17:00.

```sort
prompt: Build your handover note. Sort each line into the part of the note it belongs to.
categories: owner = Owner | hold = Hold decision | evidence = Evidence | restart = Restart condition
- The accounts-payable manager decides whether INV-7731 is paid -> owner | One accountable person, named by role.
- INV-7731 stays out of today's 17:00 payment run -> hold | Say exactly what is paused, and until when.
- Invoice: 5,000 dollars. Purchase order: 4,500 dollars. LedgerAssist exception EX-212 -> evidence | Facts the next person can check, with references.
- The supplier confirmed nothing yet: no call made, no reply to our email -> evidence | What has and hasn't been checked is evidence too.
- Release only when the supplier confirms the amount on the number on file and the manager approves -> restart | What has to be true before it moves again, and who says so.
```

```choice
prompt: The purchase order is corrected to 5,000 dollars, so the documents now match. Under Cedarline's policy card, can LedgerAssist release INV-7731 on its own?
* No: a payment of exactly 5,000 dollars needs a person's approval | Yes. The card says 5,000 dollars or more needs a person, and exactly 5,000 is included.
- Yes: once the documents match, any matched invoice can be paid automatically | Matching isn't the only rule. The amount limit still applies.
- Yes: payments up to and including 5,000 dollars can be released automatically | The automatic limit is less than 5,000 dollars. Exactly 5,000 needs a person.
```

```reflect
prompt: Write your handover note in four short lines: owner, hold decision, evidence and restart condition. Write it here, or say it out loud.
hint: A good note lets someone who wasn't there act safely: who decides, what stays paused, what is known (and not yet known), and exactly what must happen before it restarts. Your note stays in this browser tab.
```
