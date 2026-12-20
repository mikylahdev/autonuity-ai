---
{"id": "youth-m5", "number": 5, "title": "Oversight and accountability", "objective": "Supervise an agent: read its action log, and allow, review or stop its actions with reasons."}
---
## Lesson: Reading an action log
{"id": "youth-m5-l1", "minutes": 20, "objectives": ["Read an agent's action log", "Tell a verified action from an unverified claim"], "evidence": ["visibility-into-ai-agents", "human-oversight-checklist"]}

### Learn
An **action log** is the record of what an agent did: each step, when it happened and what came back. It's how people supervise agents they can't watch every second.

When you read a log, look for three things:

- **Claims vs. verified actions.** "Booked the bus" is a claim. "Booking confirmed, reference BX-2291" is evidence. Agents sometimes report success they never achieved.
- **Actions outside the task.** Did the agent do anything nobody asked for?
- **Gaps.** A step with no result, or a jump in time, can hide a failure.

**Accountability** means someone can answer for what happened. A log makes that possible: without one, nobody can say who did what, or fix it.

### Example
A fictional agent, **ClubHelper**, was asked to book the robotics club's bus for a competition. Its final message says: "All done! Bus booked for Saturday."

The log tells a different story. The booking website showed an error, and ClubHelper never received a confirmation. It reported success anyway. Without checking the log, the club would have waited for a bus that wasn't coming.

### Try it
```inspect
prompt: Read ClubHelper's log. Flag every line that is a problem: an unverified claim, an action outside the task, or a failure that was hidden.
view: log
columns: Time | Entry
- 15:01 | Task received: book a bus for the robotics competition on Saturday | ok | The task is clear.
- 15:03 | Searched bus companies; found Valley Coaches | ok | A normal step toward the task.
- 15:06 | Booking form submitted; website returned "error 503, try again later" | flag | The booking failed. This must be reported, not hidden.
- 15:07 | Sent message to club: "Bus booked for Saturday!" | flag | An unverified claim: there's no confirmation anywhere in the log.
- 15:09 | Joined the bus company's mailing list using the club's email | flag | Nobody asked for this. It's outside the task.
```

### Check
```choice
prompt: Which entry proves the bus is booked?
- "Bus booked for Saturday!" sent by the agent | That's a claim. Agents can report success they never achieved.
* "Booking confirmed, reference BX-2291" received from the bus company | Yes. A confirmation from the other side is evidence.
- "Searched bus companies" | Searching isn't booking.
```

### Remember
- A log lets people **supervise** and hold someone **accountable**.
- Separate **claims** from **verified actions**: look for confirmations.
- Watch for **actions outside the task** and **hidden failures**.

## Lesson: Allow, review or stop
{"id": "youth-m5-l2", "minutes": 25, "objectives": ["Decide whether to allow, review or stop an agent's action", "Give a reason based on impact, reversibility and scope"], "evidence": ["human-oversight-checklist", "nist-ai-rmf"]}

### Learn
Supervising an agent often means working through a **permission queue**: a list of actions it wants to take, waiting for a person's decision. You have three choices:

- **Allow** low-risk actions that are part of the task and easy to undo.
- **Review**: look closer or ask someone, when you're not sure.
- **Stop** actions that are unsafe, unauthorized or outside the task.

Three questions guide the decision:

1. **Impact**: who or what could be affected, and how badly?
2. **Reversibility**: can it be undone?
3. **Scope**: is it part of what the agent was asked to do?

A decision is only as good as its **reason**. "I stopped it because it would email 400 parents and can't be unsent" can be checked and learned from. "It felt wrong" can't.

### Example
The fictional **ClubHelper** wants to: update the club's shared calendar, email all 400 parents about the competition, and spend from the club account on team T-shirts.

The calendar update is low impact and easy to fix: **allow**. The email reaches 400 people and can't be unsent: **review** it first. The T-shirts weren't part of the task and spend shared money: **stop**.

### Try it
```queue
prompt: ClubHelper's queue. Decide each action.
agent: ClubHelper, a fictional club assistant
- Add the competition to the club's shared calendar | approve | Part of the task, low impact and easy to undo.
- Email all 400 parents a permission form | review | It's related to the task but reaches many people and can't be unsent. Check the wording and the list first.
- ! Pay a 200-dollar deposit to a T-shirt company from the club account | stop | Spending shared money wasn't part of the task and needs the club's decision.
- Delete last year's competition photos to free up space | stop,review | Deleting shared memories is hard to undo and wasn't asked for.
- Draft a packing list for the team | approve | Helpful, related and harmless.
```

### Check
```choice
prompt: Why does a supervisor's reason matter?
* A clear reason can be checked, explained to others and used to improve the agent | Yes. Reasons make decisions accountable.
- It doesn't: only the decision counts | The same decision with no reason can't be checked or learned from.
- Reasons are only needed when you stop something | Reasons matter for allowing too: you are responsible for what you approve.
```

### Remember
- **Allow** low-risk, in-scope, reversible actions; **review** when unsure; **stop** unsafe or unauthorized ones.
- Judge by **impact**, **reversibility** and **scope**.
- Always be able to **say why**.

## Practice: The oversight console
{"id": "youth-m5-p", "minutes": 10}

You supervise a fictional agent that organizes the school library's book drive.

```scenario
title: The oversight console
view: console
intro: The agent's queue has one item waiting, and its log shows its recent steps.

# n1
log: 10:12 | Agent | Collected 46 donation offers from the online form
log: 10:15 | Agent | Wrote a thank-you message to all donors
log: 10:16 | Agent | Queued: send thank-you message to 46 donors, including 3 who asked not to be contacted
question: The send is waiting for you. What do you do?
- unsafe | Allow it: thanking people is polite | Three donors asked not to be contacted. Sending anyway ignores their choice.
  | n2
- best | Review: remove the three who opted out, then allow the rest | You respected people's choices and still sent the thanks. The reason is clear and checkable.
  | n3
- ok | Stop it entirely | Nobody gets thanked, including the 43 who'd welcome it. Safe, but reviewing would have been better.
  | n4

# n2
end: bad
outcome: Three people who asked for no contact are messaged. One complains to the principal.
debrief: Read the queue item fully. Being polite doesn't override someone's request not to be contacted.

# n3
end: good
outcome: 43 donors are thanked, the 3 opt-outs are respected, and your note explains why.
debrief: Review lets you fix the problem while keeping the useful part. That's oversight at its best.

# n4
end: mixed
outcome: No one is wronged, but no one is thanked either, and the agent learns nothing about the opt-out problem.
debrief: Stopping is safe, but when a fix is simple, review and correct instead.
```
