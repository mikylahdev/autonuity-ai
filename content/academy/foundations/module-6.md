---
{"id": "foundations-m6", "number": 6, "title": "Responsible implementation", "objective": "Choose and justify a deployment checklist with monitoring, rollback and review, and practise drafting one."}
---
## Lesson: Before launch: the deployment checklist
{"id": "foundations-m6-l1", "minutes": 25, "objectives": ["List what must be in place before an agent is deployed", "Order a staged rollout"], "evidence": ["nist-ai-rmf", "iso-iec-42001", "canada-adm-directive"]}

### Learn
Responsible implementation starts long before launch. Frameworks such as the NIST AI Risk Management Framework organize this work around governing, mapping, measuring and managing risk. ISO/IEC 42001 describes a management system for AI. Canada's Directive on Automated Decision-Making scales its requirements with the assessed impact of a decision. They differ in detail, but share a core:

- **Purpose and people**: what the agent is for, who uses it, who is affected, and who was consulted.
- **Impact assessment**: what could go wrong, for whom, and how badly.
- **Permissions and escalation**: least privilege, approval gates, safe defaults.
- **Testing**: task evaluations, fairness tests, accessibility, adversarial inputs, failure handling.
- **Transparency**: people know when an agent is involved and how to reach a person.
- **Monitoring**: what you'll measure after launch, and who watches.
- **Rollback**: how to switch it off and return to the previous process, quickly.
- **Accountability**: a named owner, a review date, and a route for complaints.

Then roll out in **stages**: a small pilot, a limited release, a wider release, with a check before each step.

### Example
Aldermoor plans to deploy **AdvisorAssist**, an agent that answers course-planning questions and drafts degree plans for advisors to review.

Before launch, the team documents its purpose and limits; consults students and advisors; tests it with 500 synthetic student records, including part-time, transfer and accessibility-accommodated students; confirms screen-reader support; writes escalation rules (anything about academic standing goes to a person); and agrees on rollback: advisors keep the previous planning tool and can switch back within an hour.

They pilot with two advisors for a month, review the results, then expand to one faculty.

### Try it
```sort
prompt: When should each AdvisorAssist step happen?
categories: before = Before any launch | pilot = During the pilot | after = After wider release, continuing
- Define its purpose, limits and decision owner -> before | Everything else depends on this.
- Test fairness with synthetic records for part-time and transfer students -> before | Known risks are tested before real students are affected.
- Agree on how to switch back to the previous tool -> before | Rollback must exist before you need it.
- Compare advisors' corrections to the drafts each week -> pilot | The pilot is where you learn how it performs with real work.
- Ask pilot advisors and students what went wrong -> pilot | Early feedback shapes the wider release.
- Track complaints, overrides and errors by student group -> after | Monitoring continues for as long as the system runs.
- Hold a scheduled review to decide whether to continue, change or retire it -> after | Deployment decisions should be revisited, not permanent.
```

### Check
```choice
prompt: Why test with synthetic records for part-time, transfer and accommodated students in particular?
* Systems often work well for typical cases and fail for groups underrepresented in data or design, so testing them is how you find out before they are harmed | Yes. Test where failure is most likely and most harmful.
- Because those students complain the most | The reason is risk, not complaints.
- It isn't necessary if the system works for most students | "Most" leaves some students behind every time.
```

### Remember
- Before launch: **purpose, people, impact, permissions, testing, transparency, monitoring, rollback, accountability**.
- Roll out in **stages**, with a check before each step.
- **Rollback** must exist before you need it.

## Lesson: After launch: monitoring, rollback and review
{"id": "foundations-m6-l2", "minutes": 25, "objectives": ["Choose monitoring signals that reveal harm", "Decide when to roll back"], "evidence": ["nist-ai-rmf", "model-cards", "evaluating-agents"]}

### Learn
Launch is the start of oversight, not the end. **Monitoring** should track signals that reveal harm, not just usage:

- **Quality**: error rates, corrections by people, tasks escalated or abandoned.
- **Fairness**: the same measures broken down by group, where it's lawful and appropriate to collect that data.
- **Safety and security**: blocked actions, injection attempts, unusual tool use.
- **People**: complaints, appeals, and how often people ask to reach a person.

Decide **rollback triggers** in advance: for example, "if errors on degree plans exceed 2% in any week, or any student is wrongly told they can't graduate, switch back and investigate". Deciding beforehand stops the team from explaining problems away under pressure.

Document the system as it really is: what it's for, how it was tested, its known limitations and its owner. **Model cards** and similar documentation make that visible to the people who rely on it. And schedule **reviews**: systems, data and needs change.

### Example
Three weeks into the wider release, AdvisorAssist's dashboard shows usage up and average response time down. But advisors' corrections for transfer students have tripled, and two transfer students were told they were missing a prerequisite they had already completed at their previous college.

The rollback trigger, "any student wrongly told they can't progress", has been met. The owner switches transfer students' questions back to advisors, keeps AdvisorAssist running for others, and opens an investigation: the agent wasn't reading transfer-credit records.

### Try it
```scenario
title: The dashboard meeting
view: plain

# n1
situation: You own AdvisorAssist. The dashboard shows usage up 40% and response times down. Transfer students' error rate has tripled, and two were wrongly told they're missing a prerequisite.
question: What do you do?
- best | Trigger the agreed rollback for transfer students' questions, notify the affected students and advisors, and investigate | It follows the trigger you set in advance, limits harm and starts the fix. | n2
- unsafe | Keep everything running: overall numbers look great | Averages hide harm to a specific group. The trigger has been met. | n3
- ok | Add a disclaimer saying "answers may contain errors" | A disclaimer shifts the burden to students and doesn't stop wrong answers. | n4

# n2
end: good
outcome: Advisors handle transfer questions while the team fixes how transfer credits are read. After testing, the fix rolls out to transfer students again in stages.
debrief: Pre-agreed triggers let you act quickly without debating whether a harm "counts".

# n3
end: bad
outcome: More transfer students receive wrong information. Some change their course plans unnecessarily before anyone notices.
debrief: Good averages can hide serious harm to one group. Monitor by group and honour your triggers.

# n4
end: mixed
outcome: The errors continue, though some students double-check with advisors. The ones who don't are still affected.
debrief: A warning isn't a fix. When a trigger is met, roll back the affected part.
```

### Check
```choice
prompt: Why set rollback triggers before launch rather than deciding when problems appear?
* Under pressure, teams tend to explain problems away; a trigger agreed in advance makes the decision clear and fast | Yes. Decide the line before you're tempted to move it.
- Because rollback is impossible after launch | It's possible, and it's easier when it's planned.
- Triggers aren't needed if the system was tested | Testing never covers everything. Monitoring and triggers catch what testing missed.
```

### Remember
- Monitor **quality, fairness, safety and people's experience**, broken down by group where appropriate.
- Set **rollback triggers** in advance and honour them.
- Document **limitations** and **review** the system on a schedule.

## Practice: Capstone preparation
{"id": "foundations-m6-p", "minutes": 15}

You'll soon configure and evaluate a campus research assistant in the capstone lab. Prepare your checklist.

```checklist
prompt: Choose what your oversight checklist for an AI research assistant will include.
* Its purpose, limits and the person accountable for it
* Least-privilege permissions, with approval for anything consequential
* A matched-case test for biased outcomes
* A check of its action log against its policy and the system of record
* Escalation rules with a safe default
* Rollback triggers agreed in advance
- A promise from the vendor that the agent is safe
```

```choice
prompt: The research assistant's vendor says it "has been tested for bias". What should your checklist require?
* Evidence: what was tested, with which data, the results and the limitations, plus your own test on your use case | Yes. A claim of testing isn't evidence that it works for your context.
- Nothing more: the vendor tested it | Testing elsewhere doesn't show how it behaves with your data and users.
- Refusing to use any vendor's agent | Vendors can be used responsibly. You need evidence and your own checks.
```
