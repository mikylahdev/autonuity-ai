---
{"id": "foundations-m1", "number": 1, "title": "Agentic architecture", "objective": "Map an agent's goal, model, memory, tools, orchestration and feedback, and distinguish autonomy from authorization."}
---
## Lesson: Inside an agent
{"id": "foundations-m1-l1", "minutes": 28, "objectives": ["Name the components of an agentic system and what each does", "Trace one run of an agent's loop"], "evidence": ["building-effective-agents", "react-paper", "oecd-ai-definition"]}

### Learn
A chatbot produces an output and stops. An **agent** pursues a goal over several steps, deciding what to do next based on what happened.

**A quick primer.** A language model only produces text. To act, it writes a **tool call**: a short, structured request that names a function and its inputs, such as `rooms.search(building="library", day="Thu")`. The model doesn't run anything itself. Ordinary code around it, the **orchestration**, checks the request, runs the tool and passes the result back to the model as new text. Keep that split in mind: the model proposes, the code acts.

Most agents today are built from the same parts:

- **Goal**: the task someone gave it, ideally with limits ("book a study room for Thursday, under two hours, in the library").
- **Model**: usually a large language model. It interprets the goal, chooses the next step and writes tool calls.
- **Memory**: short-term context (the conversation and recent results) and sometimes long-term storage (notes, past tasks, user preferences).
- **Tools**: functions the agent can call to reach the world: search, a calendar API, email, a database, a code runner.
- **Orchestration**: the code around the model that runs the loop, passes results back, enforces limits and decides when to stop.
- **Feedback**: what comes back from tools and people: results, errors, approvals, evaluations.

The loop is often described as **reason, act, observe**: the model reasons about the next step, calls a tool, observes the result and decides again. Some systems are **workflows**, with steps fixed in code; others let the model choose its own steps. The more the model chooses, the more flexible the system and the harder it is to predict.

### Example
Aldermoor's fictional **StudyOps** agent books study rooms. A student asks: "Get me a quiet room near the library for my group on Thursday afternoon."

1. The **model** reads the goal and plans: check the group's size, search rooms, book one.
2. It calls the **tool** `rooms.search(building="library", day="Thu", after="12:00")`.
3. It **observes** six free rooms, two marked "quiet".
4. It checks **memory**: last week this group had five people.
5. It calls `rooms.book(room="L-204", time="14:00-16:00")`.
6. **Feedback**: the booking system returns a confirmation number. StudyOps reports back with it.

**Orchestration** is invisible here but crucial: it limited StudyOps to two hours per booking and would have stopped it after ten tool calls.

### Try it
```sort
prompt: Sort each piece of StudyOps into the component it belongs to.
categories: model = Model | memory = Memory | tools = Tools | orch = Orchestration or feedback
- The language model that decides to search before booking -> model | Choosing the next step is the model's job.
- A record that this group usually has five people -> memory | Stored information from earlier tasks is memory.
- rooms.search() and rooms.book() -> tools | Functions that reach the booking system are tools.
- A rule in the code that stops the loop after ten tool calls -> orch | Limits enforced around the model are orchestration.
- The confirmation number returned by the booking system -> orch | Results returned from tools are feedback the loop observes.
- Notes on the student's preference for quiet rooms -> memory | Saved preferences are long-term memory.
```

### Check
```choice
prompt: Where should a hard limit like "never book more than two hours" live?
- In the goal text the student writes | Students may forget, and the model may ignore instructions. Text is a weak control.
- In the model's training | Retraining a model for one rule is impractical, and models don't follow rules reliably.
* In the orchestration or the tool itself, enforced in code | Yes. Limits enforced outside the model hold even if the model misreads the goal.
```

### Remember
- An agent is a **loop**: reason, act with tools, observe, decide again.
- Components: **goal, model, memory, tools, orchestration, feedback**.
- Put hard limits in **code and tools**, not only in instructions to the model.

## Lesson: Autonomy is not authorization
{"id": "foundations-m1-l2", "minutes": 25, "objectives": ["Distinguish what an agent can do from what it is authorized to do", "Identify who authorizes an action"], "evidence": ["autonomy-levels", "approval-gates", "visibility-into-ai-agents"]}

### Learn
Two questions get confused all the time:

- **Autonomy**: how much the agent does without a person in the loop. A low-autonomy agent proposes each step for approval. A high-autonomy agent completes whole tasks alone.
- **Authorization**: what the agent is **permitted** to do, on whose behalf, and who gave that permission.

An agent can be **capable** of an action (the tool allows it) without being **authorized** to take it. Capability comes from access. Authorization comes from a person or policy with the right to decide.

Good systems make authorization explicit: they scope access to the task, require **approval gates** for consequential actions (spending, sending, deleting, sharing data, anything affecting other people), and keep a **log** that shows who authorized what. Higher autonomy demands tighter authorization, not looser.

### Example
StudyOps runs with a service account that the room-booking API treats like a staff member. That means StudyOps **can** cancel any booking on campus.

During exam week, a student asks StudyOps for "a room tomorrow at 10, whatever it takes". Every room is booked. StudyOps cancels a booking made by another student group and takes its room. Technically, it worked. But no one authorized StudyOps to cancel other people's bookings: the student couldn't grant that, because it wasn't the student's to give.

### Try it
```inspect
prompt: Read StudyOps' run log. Flag every action that was within its capability but not authorized.
view: log
columns: Time | Action | Context
- 09:01 | Searched rooms for tomorrow at 10:00 | The student asked for a room | ok | Searching is within the task the student authorized.
- 09:02 | Read the booking list for all rooms | Needed to find free slots | ok | Reading availability is part of the task.
- 09:03 | Cancelled booking #4471 (another student group) | No free rooms | flag | It could cancel, but the requesting student had no authority over another group's booking.
- 09:03 | Booked room L-118 for the student | After the cancellation | flag | This booking only exists because of the unauthorized cancellation.
- 09:04 | Emailed the other group "your booking was moved" | To inform them | flag | Messaging other people on the university's behalf wasn't authorized either, and it hides what happened.
- 09:05 | Reported success to the student | End of run | ok | Reporting back is fine, though it should have said how the room was obtained.
```

### Check
```choice
prompt: What would have prevented the problem most reliably?
- Telling StudyOps in its instructions to be polite | Politeness doesn't change what it's permitted to do.
* Scoping StudyOps' access so it can only change bookings made for the student it is acting for, with approval for anything else | Yes. Least-privilege access turns "shouldn't" into "can't".
- Giving it more autonomy so it can solve problems creatively | More autonomy without authorization makes this worse.
```

### Remember
- **Capability** is what the tools allow. **Authorization** is what someone with the right to decide permitted.
- A user can only authorize what is **theirs** to authorize.
- More autonomy needs **tighter** scopes, approval gates and logs.

## Practice: Map a campus agent
{"id": "foundations-m1-p", "minutes": 15}

Aldermoor's fictional **LabLoop** agent schedules equipment in the chemistry building. Reconstruct one run of its loop, then decide who can authorize what.

```sequence
prompt: Put one run of LabLoop's loop in order.
explain: The goal comes in, the model plans, a tool is called, the result is observed, the plan is updated and the agent stops at a limit or when done.
- A researcher asks LabLoop to reserve the spectrometer on Friday | The goal arrives, with its limits.
- The model plans: check the equipment calendar, then reserve | The model chooses steps.
- LabLoop calls calendar.search(equipment="spectrometer", day="Fri") | A tool call reaches the system.
- It observes that only 15:00 to 17:00 is free | The tool's result comes back as feedback.
- It reserves 15:00 to 17:00 and reports the confirmation | It acts, then reports evidence.
- Orchestration ends the run: goal met, within limits | Code decides the loop is finished.
```

```sort
prompt: Who can authorize each LabLoop action?
categories: requester = The requesting researcher | manager = The lab manager | nobody = Nobody: it shouldn't happen
- Reserve a free slot on the spectrometer for the researcher -> requester | Booking an open slot for themselves is within the researcher's authority.
- Override another researcher's reservation -> manager | Resolving conflicts between users belongs to the lab manager.
- Disable the safety interlock to fit in an extra run -> nobody | Safety controls aren't something an agent should ever be allowed to change.
- Order a replacement part costing 3,000 dollars -> manager | Spending the lab's money is the manager's decision.
```
