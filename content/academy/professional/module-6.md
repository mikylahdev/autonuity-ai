---
{"id": "professional-m6", "number": 6, "title": "Responsible adoption", "objective": "Judge whether a deployment and evaluation plan has the scope, metrics, training, monitoring and rollback it needs, and practise writing one."}
---
## Lesson: A scoped deployment plan
{"id": "professional-m6-l1", "minutes": 33, "objectives": ["Write the scope of an agent deployment", "Assemble the parts of a deployment and evaluation plan"], "evidence": ["nist-ai-rmf", "iso-iec-42001", "canada-adm-directive"]}

### Learn
Most failed deployments weren't scoped. "Use AI to improve customer service" isn't a plan. A responsible plan states:

- **Scope**: the specific tasks, the users, and what is **out of scope**.
- **Stakeholders**: who is affected, including staff whose work changes, and how they were consulted.
- **Baseline and success measures**: how the process performs today, and what would count as better, including quality and fairness, not only speed.
- **Controls**: permissions, approvals, limits and escalation, from the earlier modules.
- **Training**: what supervisors, operators and affected staff need to know, including how to pause and how to report problems.
- **Monitoring and review**: what is watched, by whom, and when the deployment is formally reviewed.
- **Rollback**: triggers agreed in advance, and how to return to the previous process.
- **Staged rollout**: pilot, limited release, wider release, with a decision point between each.

### Example
Cedarline's customer service director proposes **ServiceDesk 2**. The plan's scope: answer billing questions and process refunds under 50 dollars, for customers who choose chat. **Out of scope**: complaints, hardship requests, account closures and anything involving a vulnerable customer, all of which go to staff.

The team records today's baseline: resolution rate, customer satisfaction, complaint rate and errors. It consults service staff, whose roles will shift toward complex cases, and the customer advocacy team. It trains supervisors on OpsPilot, sets rollback triggers, and plans a four-week pilot with 5% of chat customers.

### Try it
```sort
prompt: Which part of the ServiceDesk 2 plan does each item belong to?
categories: scope = Scope | measures = Baseline and measures | people = Stakeholders and training | safety = Monitoring, review and rollback
- Complaints and hardship requests always go to staff -> scope | Defining what's out of scope is part of the scope.
- Today's complaint rate and error rate, recorded before launch -> measures | Without a baseline, you can't tell whether it improved.
- Supervisors practise pausing ServiceDesk in OpsPilot -> people | Training on the controls makes them usable.
- Service staff are consulted about how their roles will change -> people | Staff whose work changes are stakeholders.
- If complaints about ServiceDesk exceed the baseline by 20% for two weeks, switch back -> safety | A rollback trigger agreed in advance.
- A formal review after the four-week pilot, before any expansion -> safety | A decision point before scaling.
```


```reflect
prompt: Write the scope for an agent you know, or for ServiceDesk 2 in another team: the tasks, the users and what is out of scope, in three short lines.
hint: A clear scope names specific tasks ("billing questions", not "customer service"), says who the users are, and lists what the agent must hand to a person. If someone could argue that a request is both in and out of scope, tighten it. Your scope stays in this browser tab.
```

### Check
```choice
prompt: What's missing from a plan that says "Deploy ServiceDesk 2 to all customers next month to reduce costs"?
* Scope and exclusions, a baseline, quality and fairness measures, training, monitoring, rollback and a staged rollout | Yes. It names a goal, but not how to do it responsibly or how to know if it's working.
- Nothing: cost reduction is a clear goal | A goal isn't a plan, and cost alone ignores quality and harm.
- Only a larger budget | Money doesn't replace scope, measures and controls.
```

### Remember
- Scope includes what's **out of scope**.
- Record a **baseline** and measure **quality and fairness**, not only speed and cost.
- Plan **training, monitoring, rollback** and a **staged rollout**.

## Lesson: Metrics that matter and when to stop
{"id": "professional-m6-l2", "minutes": 30, "objectives": ["Tell meaningful metrics from vanity metrics", "Recognize when a deployment should pause or stop"], "evidence": ["nist-ai-rmf", "evaluating-agents", "human-oversight-checklist"]}

### Learn
What you measure shapes what happens. **Vanity metrics** look good but hide harm: tickets closed, messages sent, hours "saved". **Meaningful metrics** tell you whether people are actually better served:

- **Outcome quality**: problems really solved, errors, rework, reopened cases.
- **Fairness**: the same measures broken down by group, where it's lawful and appropriate.
- **People's experience**: complaints, requests to reach a person, satisfaction, accessibility issues.
- **Oversight health**: escalation rates, override rates, time to approve, blocked actions.
- **Staff impact**: workload, stress and the quality of the work left for people.

Watch for **gaming**: when a number becomes a target, systems and people optimize the number. If ServiceDesk is rewarded for closing tickets, it may close them without solving anything.

Decide in advance what would make you **pause**, **change** or **stop**, and respect it when it happens. Stopping a deployment that isn't working is a responsible outcome, not a failure.

### Example
After four weeks, ServiceDesk 2's dashboard shows tickets closed per hour up 60%. But reopened tickets have doubled, customers using screen readers abandon chats three times as often, and requests to "talk to a person" are up 40%. Staff report spending their time fixing ServiceDesk's mistakes.

The review group pauses the expansion, fixes the accessibility problem, changes ServiceDesk's success measure from "tickets closed" to "tickets resolved without reopening", and extends the pilot.

### Try it
```inspect
prompt: Read the pilot dashboard. Flag every result that should concern the review group.
view: table
columns: Metric | Before | During pilot
- Tickets closed per hour | 10 | 16 | ok | Faster closing on its own isn't a concern, but it isn't evidence of success either.
- Tickets reopened within 7 days | 8% | 17% | flag | Many "closed" tickets weren't actually solved.
- Chats abandoned by screen-reader users | 5% | 15% | flag | An accessibility failure that excludes some customers.
- Requests to talk to a person | 100 a week | 140 a week | flag | Customers are struggling to get help from the agent.
- Refund errors | 2 a week | 2 a week | ok | No change.
```

### Check
```choice
prompt: Why can "tickets closed per hour" be a harmful target for an agent?
* It rewards closing tickets rather than solving problems, so the system can look better while customers are served worse | Yes. Measure outcomes, not activity.
- It's too hard to measure | It's easy to measure, which is part of why it gets misused.
- Closing tickets is never useful | Closing tickets matters when they're actually solved.
```

### Remember
- Prefer **outcomes, fairness, experience, oversight health and staff impact** to vanity metrics.
- Targets get **gamed**: choose them carefully.
- **Pausing or stopping** a deployment that isn't working is responsible.

## Practice: Capstone preparation
{"id": "professional-m6-p", "minutes": 15}

In the applied task you'll review an organization deploying an agent. Prepare.

```checklist
prompt: Choose what your governance plan for an agent deployment will cover.
* A named accountable executive, business owner and system owner
* Scope, including what's out of scope
* Least-privilege permissions, limits and approvals
* Fairness testing on the actual use case, with remedies
* Training for supervisors on pausing and escalating
* Monitoring of meaningful metrics, with rollback triggers
* A staged rollout with a review before each step
- The vendor's assurance that the product is compliant
```

```sequence
prompt: Put the stages of a responsible adoption in order.
explain: Scope and assess, put controls in place, pilot and evaluate, review, then expand in stages with monitoring.
- Define the scope, stakeholders and baseline
- Assess impact and test for fairness and failure
- Configure permissions, limits, approvals and rollback
- Run a small pilot with trained supervisors
- Review the pilot against the measures and decide
- Expand in stages, monitoring and reviewing as you go
```
